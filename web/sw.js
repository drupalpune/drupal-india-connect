/**
 * @file
 * Service worker: keeps the event pages readable without a connection.
 *
 * Registered from /program only (program-install.js), then covers the site.
 * - Online it changes nothing: pages come from the network.
 * - It keeps its own copy of PAGES and what they need to display, fetched
 *   without cookies, so a copy is always the public page.
 * - When the site cannot be reached, or is too slow, or answers with a server
 *   error, a page in PAGES is shown from its copy with a notice on top, and
 *   any other page gets a short offline page.
 *
 * Rolling back the site does NOT remove this from visitors' browsers. To
 * switch it off, deploy docs/program/sw-off.js as web/sw.js.
 */
const CACHE = 'dac-offline-v1';
const PAGES = {
  '/program': 'Full program',
  '/program-at-a-glance': 'Program at a glance',
  '/travel-and-stay': 'Travel & Stay',
  '/visa-information': 'Visa information',
};
// Editing screens and accounts: never touched.
const BYPASS = /^\/(admin|canvas|user|node|batch|system)(\/|$)/;
// How long to wait for a page before showing the copy.
const PATIENCE = 8 * 1000;
// How long one file may take when saving, so a stuck one cannot block the rest.
const SAVE_LIMIT = 30 * 1000;
// The other pages' copies are renewed when older than this.
const MAX_AGE = 60 * 60 * 1000;
// One photo size is kept, and stands in for the others offline.
const PHOTO = /\/styles\/canvas_parametrized_width--\d+\//;
const PHOTO_KEPT = '/styles/canvas_parametrized_width--256/';
// File names that change with their content, so a copy is never out of date.
const HASHED = /^\/sites\/default\/files\/(css|js)\//;

const pageOf = (url) => {
  const path = url.pathname.replace(/\/$/, '');
  return Object.hasOwn(PAGES, path) ? path : null;
};

// When a page's copy was last known to be current, kept beside the copy.
const stampOf = (path) => `${path}?dac-saved-at`;

const savedAt = async (cache, path) => Number(await (await cache.match(stampOf(path)))?.text()) || 0;

const decode = (text) => text.replace(/&amp;/g, '&');

/** The same-origin files a page needs to display. */
const filesOf = (html) => {
  const found = new Set();
  const add = (value) => {
    const url = new URL(decode(value), self.location.origin);
    if (url.origin === self.location.origin) found.add(url.pathname + url.search);
  };
  for (const [, value] of html.matchAll(/<(?:link|script)\b[^>]*?\s(?:href|src)="([^"]+\.(?:css|js|woff2)(?:\?[^"]*)?)"/g)) add(value);
  for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) {
    const kept = /\ssrcset="([^"]+)"/.exec(tag)?.[1].split(/,\s+/).find((size) => size.includes(PHOTO_KEPT));
    const src = /\ssrc="([^"]+)"/.exec(tag)?.[1];
    if (kept) add(kept.trim().split(/\s+/)[0]);
    else if (src && !src.startsWith('data:')) add(src);
  }
  return found;
};

/** Saves one file, and the icons a stylesheet points at. */
const saveFile = async (cache, file) => {
  let response = await cache.match(file);
  // Files without a hash in their name can change, so ask again.
  if (!response || !HASHED.test(file)) {
    const fresh = await fetch(file, { credentials: 'omit', signal: AbortSignal.timeout(SAVE_LIMIT) }).catch(() => null);
    if (fresh?.ok) {
      await cache.put(file, fresh.clone());
      response = fresh;
    }
  }
  if (!response || !/\.css(\?|$)/.test(file)) return [file];
  const css = await response.clone().text();
  const icons = new Set();
  for (const [, value] of css.matchAll(/url\(["']?([^"')]+\.svg)["']?\)/g)) {
    const url = new URL(value, new URL(file, self.location.origin));
    if (url.origin === self.location.origin) icons.add(url.pathname);
  }
  await Promise.all([...icons].map(async (icon) => (await cache.match(icon)) || cache.add(icon).catch(() => {})));
  return [file, ...icons];
};

/** Keeps a copy of a page: its files first, so a copy is never half there. */
const savePage = async (path, response) => {
  if (!response.ok || response.redirected || !/text\/html/.test(response.headers.get('content-type') || '')) return;
  const cache = await caches.open(CACHE);
  const old = await cache.match(path);
  const etag = response.headers.get('etag');
  if (!old || !etag || old.headers.get('etag') !== etag) {
    const html = await response.clone().text();
    await Promise.all([...filesOf(html)].map((file) => saveFile(cache, file)));
    await cache.put(path, new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', etag: etag || '' } }));
  }
  await cache.put(stampOf(path), new Response(String(Date.now())));
};

const fetchAndSave = async (path) => {
  const response = await fetch(path, { credentials: 'omit', cache: 'no-cache', signal: AbortSignal.timeout(SAVE_LIMIT) }).catch(() => null);
  if (response) await savePage(path, response);
};

/** Removes files no saved page uses any more. */
const prune = async () => {
  const cache = await caches.open(CACHE);
  const keep = new Set();
  for (const path of Object.keys(PAGES)) {
    const page = await cache.match(path);
    if (!page) continue;
    keep.add(path).add(stampOf(path));
    for (const file of filesOf(await page.text())) (await listFile(cache, file)).forEach((name) => keep.add(name));
  }
  for (const request of await cache.keys()) {
    const url = new URL(request.url);
    if (!keep.has(url.pathname + url.search)) await cache.delete(request);
  }
};

/** A saved file and the icons it points at, without fetching anything. */
const listFile = async (cache, file) => {
  if (!/\.css(\?|$)/.test(file)) return [file];
  const css = (await (await cache.match(file))?.text()) || '';
  return [file, ...[...css.matchAll(/url\(["']?([^"')]+\.svg)["']?\)/g)].map(([, value]) => new URL(value, new URL(file, self.location.origin)).pathname)];
};

// One round at a time, however many tabs ask.
let saving = null;
const savePages = (visited) => {
  saving ??= (async () => {
    const cache = await caches.open(CACHE);
    for (const path of Object.keys(PAGES)) {
      if (path === visited || Date.now() - (await savedAt(cache, path)) > MAX_AGE) await fetchAndSave(path);
    }
    await prune();
  })().finally(() => {
    saving = null;
  });
  return saving;
};

const NOTICE = 'margin:0;padding:.75rem 1rem;background:#0c2152;color:#fff;font:600 1rem/1.4 sans-serif;text-align:center';

const when = (time) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(time);

/** The saved copy of a page, with a notice saying how old it is. */
const savedPage = async (path) => {
  const cache = await caches.open(CACHE);
  const copy = path && (await cache.match(path));
  if (!copy) return null;
  const time = when(await savedAt(cache, path));
  const notice = `<p class="dac-offline" role="status" style="${NOTICE}">You are offline, or the site is not answering. This page was saved ${time} (India time). <a href="${path}" style="color:#fff">Try again</a></p>`;
  const html = (await copy.text()).replace(/<body\b[^>]*>/, (body) => body + notice);
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
};

const offlinePage = async () => {
  const cache = await caches.open(CACHE);
  const links = [];
  for (const [path, title] of Object.entries(PAGES)) {
    if (await cache.match(path)) links.push(`<li style="margin:.75rem 0"><a href="${path}" style="color:#0454ad">${title.replace('&', '&amp;')}</a></li>`);
  }
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Offline | DrupalAsia Connect</title></head>
<body style="max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#0c2152;font:1.125rem/1.5 sans-serif"><h1>You are offline</h1>
<p>This page needs a connection.${links.length ? ' These are saved on your phone:' : ''}</p><ul>${links.join('')}</ul></body></html>`;
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } });
};

const navigate = async (event, path) => {
  // The site lets browsers reuse a page for 15 minutes without asking. For
  // the saved pages, always ask: otherwise an old program shows with no
  // notice. Unchanged pages cost a 304.
  const giveUp = new AbortController();
  const network = fetch(path ? new Request(event.request, { cache: 'no-cache', signal: giveUp.signal }) : event.request);
  // Waits only when there is a copy to show instead.
  const copy = () => savedPage(path).catch(() => null);
  let answered = false;
  const slow = new Promise((resolve) => {
    if (!path) return;
    setTimeout(async () => {
      if (answered) return;
      const page = await copy();
      if (!page) return;
      resolve(page);
      // A request left hanging would hold up the next one for this page.
      if (!answered) giveUp.abort();
    }, PATIENCE);
  });
  try {
    const response = await Promise.race([network, slow]);
    answered = true;
    if (response.status < 500) return response;
    return (await copy()) || response;
  } catch (e) {
    return (await copy()) || offlinePage();
  }
};

const file = async (request, url) => {
  const cache = await caches.open(CACHE);
  const name = url.pathname + url.search;
  if (HASHED.test(name)) {
    const copy = await cache.match(name);
    if (copy) return copy;
  }
  try {
    return await fetch(request);
  } catch (e) {
    const copy = (await cache.match(name)) || (await cache.match(name.replace(PHOTO, PHOTO_KEPT)));
    if (copy) return copy;
    throw e;
  }
};

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('dac-offline-') && name !== CACHE) await caches.delete(name);
      }
      await self.clients.claim();
      await savePages('/program');
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || BYPASS.test(url.pathname)) return;

  if (request.mode === 'navigate') {
    const path = pageOf(url);
    event.respondWith(navigate(event, path));
    if (path) event.waitUntil(savePages(path));
    return;
  }

  // program-live.js checking for changes: always the network's own answer,
  // never a copy, or an old program would look freshly checked. A good
  // answer also renews the copy.
  const path = pageOf(url);
  if (path) {
    if (request.credentials !== 'omit') return;
    const network = fetch(request);
    event.respondWith(network);
    event.waitUntil(network.then((response) => savePage(path, response.clone())).catch(() => {}));
    return;
  }

  if (['style', 'script', 'font', 'image'].includes(request.destination)) event.respondWith(file(request, url));
});
