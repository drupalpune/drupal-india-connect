/**
 * @file
 * Program live: now and next, saved sessions, and schedule changes.
 *
 * Reads everything from the timeline rows below the day tabs, so the Program
 * page stays the only place the schedule is kept:
 * - On the event days, lists what is on now and next, and marks the rows.
 * - Adds a Save button to each session. The list is kept in this browser
 *   (localStorage); nothing is sent to the site.
 * - On the event days, fetches the page again about once a minute and swaps
 *   in the rows that changed. The request carries no cookies and revalidates
 *   by ETag, so LiteSpeed answers it from its cache without PHP.
 */
(function (Drupal, once) {
  // The program's times are venue times, whatever the visitor's clock says.
  const TIMEZONE = 'Asia/Kolkata';
  const UTC_OFFSET = '+05:30';
  const STORAGE_KEY = 'dac.program.saved';
  const TICK = 15 * 1000;
  const REFRESH = 60 * 1000;
  const DAY = 24 * 60 * 60 * 1000;

  const squash = (text) => (text || '').replace(/\s+/g, ' ').trim();

  const clock = (time) =>
    new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(time);

  const weekday = (time) => new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'long' }).format(time);

  const sameDay = (a, b) => {
    const format = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, dateStyle: 'short' });
    return format.format(a) === format.format(b);
  };

  const parseTime = (node) => {
    const match = /^(\d{4}-\d{2}-\d{2})T(\d{1,2}):(\d{2})$/.exec(node?.getAttribute('datetime') || '');
    return match ? Date.parse(`${match[1]}T${match[2].padStart(2, '0')}:${match[3]}:00${UTC_OFFSET}`) : NaN;
  };

  /**
   * The visitor's saved sessions, as a set of keys.
   *
   * A session has up to two keys, its page and its title, and is saved when
   * either is in the set: so it stays saved when its title is reworded, or
   * when it gets a page later.
   */
  const saved = {
    read() {
      try {
        const keys = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return new Set(Array.isArray(keys) ? keys : []);
      } catch (e) {
        return new Set();
      }
    },
    // False when the browser refuses (storage full or blocked).
    write(keys) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify([...keys]));
        return true;
      } catch (e) {
        return false;
      }
    },
  };

  /** What a timeline row says: times, title, room, and its keys. */
  const readRow = (row) => {
    const [start, end] = row.querySelectorAll('.program-timeline-item__time time');
    const card = row.querySelector('.session-overview-card');
    const heading = card?.querySelector('.session-overview-card__title');
    const link = heading?.querySelector('a');
    const unconfirmed = heading?.classList.contains('session-overview-card__title--tbc');
    const breakLabel = row.querySelector('.program-timeline-item__break')?.firstChild;
    const title = squash((link || heading?.firstChild || breakLabel)?.textContent);
    const pin = card?.querySelector('.session-overview-card__meta li:not(:has(time))');
    const keys = [];
    if (link) keys.push(link.pathname);
    if (card && title && !unconfirmed) keys.push(`title:${title.toLowerCase()}`);
    return {
      row,
      card,
      title,
      keys,
      start: parseTime(start),
      end: parseTime(end),
      room: squash(pin?.lastChild.textContent),
      cancelled: !!card?.classList.contains('session-overview-card--cancelled'),
      status: squash(card?.querySelector('.session-overview-card__status-label')?.textContent),
    };
  };

  /** Text, links and photos of an element: equal when it has not changed. */
  const fingerprint = (element) =>
    [
      element.className,
      squash(element.textContent),
      ...[...element.querySelectorAll('[class*="--"]')].map((node) => node.getAttribute('class')),
      ...[...element.querySelectorAll('time')].map((node) => node.getAttribute('datetime')),
      ...[...element.querySelectorAll('a[href], img[src]')].map((node) => node.getAttribute('href') || node.getAttribute('src')),
    ].join('|');

  const rowsOf = (day) => [...day.querySelectorAll('.program-timeline-item')];

  /** A day without its rows: the heading, and anything beside the timeline. */
  const shellOf = (day) => {
    const copy = day.cloneNode(true);
    copy.querySelectorAll('.program-timeline-item').forEach((row) => row.remove());
    return squash(copy.textContent);
  };

  Drupal.behaviors.dacProgramLive = {
    attach(context) {
      once('dac-program-live', '[data-program-days]', context).forEach((root) => {
        const live = root.querySelector('[data-program-live]');
        const days = [...root.querySelectorAll('.program-days__day')];
        if (!live || !days.some((day) => rowsOf(day).length)) return;

        const find = (name) => live.querySelector(`[data-program-live-${name}]`);
        const panel = find('panel');
        const mineButton = find('mine');
        const jumpButton = find('jump');
        const message = find('message');
        const updated = find('updated');
        const saveTemplate = find('save');

        let entries = [];
        let keys = saved.read();
        let mine = false;
        let panelState = null;
        let checkedAt = 0;
        let lastSuccess = 0;
        let refreshing = false;

        // Taken before this script adds anything to the rows.
        const prints = new Map();
        const shells = new Map();
        const remember = (day) => {
          shells.set(day, shellOf(day));
          rowsOf(day).forEach((row) => prints.set(row, fingerprint(row)));
        };
        days.forEach(remember);

        const isSaved = (entry) => entry.keys.some((key) => keys.has(key));
        const timed = () => entries.filter((entry) => entry.start < entry.end);
        const eventStart = () => Math.min(...timed().map((entry) => entry.start));
        const eventEnd = () => Math.max(...timed().map((entry) => entry.end));
        // From a day before the first session until the last one ends.
        const isLive = (now) => now >= eventStart() - DAY && now < eventEnd();

        /* ---------- Saved sessions ---------- */

        const paintSaved = () => {
          entries.forEach((entry) => {
            const button = entry.card?.querySelector('.program-live__save');
            if (!button) return;
            const on = isSaved(entry);
            button.classList.toggle('program-live__save--saved', on);
            button.querySelector('[data-program-live-save-label]').textContent = on ? Drupal.t('Saved') : Drupal.t('Save');
            button.querySelector('[data-program-live-save-hint]').textContent = on
              ? `. ${Drupal.t('Remove from my sessions')}: ${entry.title}`
              : ` ${Drupal.t('to my sessions')}: ${entry.title}`;
          });
          find('count').textContent = String(entries.filter(isSaved).length);
        };

        const paintFilter = () => {
          mineButton.setAttribute('aria-pressed', mine ? 'true' : 'false');
          entries.forEach((entry) => {
            entry.row.hidden = mine && !isSaved(entry);
          });
          days.forEach((day) => {
            day.querySelector('.program-live__empty')?.remove();
            if (mine && rowsOf(day).every((row) => row.hidden)) {
              const empty = document.createElement('p');
              empty.className = 'program-live__empty';
              empty.textContent = Drupal.t('No saved sessions on this day. Turn off My sessions to see the full program.');
              day.querySelector('.program-days__header').after(empty);
            }
          });
        };

        const addSaveButtons = () => {
          entries.forEach((entry) => {
            const head = entry.card?.querySelector('.session-overview-card__head');
            if (!head || !entry.keys.length || head.querySelector('.program-live__save')) return;
            head.append(saveTemplate.content.cloneNode(true));
            head.querySelector('.program-live__save').addEventListener('click', () => {
              // Read again first: another tab may have changed the list.
              keys = saved.read();
              const on = isSaved(entry);
              entry.keys.forEach((key) => (on ? keys.delete(key) : keys.add(key)));
              message.textContent = saved.write(keys)
                ? ''
                : Drupal.t('This browser does not let the site keep your list, so it will be lost when you close the page.');
              const hadFocus = entry.row.contains(document.activeElement);
              render();
              // The row just left the filtered list, taking the focus with it.
              if (hadFocus && entry.row.hidden) mineButton.focus();
            });
          });
        };

        /* ---------- Now and next ---------- */

        const goTo = (entry) => {
          if (entry.row.hidden) {
            mine = false;
            paintFilter();
          }
          root.dispatchEvent(new CustomEvent('program-days:select', { detail: entry.row.closest('.program-days__day').id }));
          entry.row.tabIndex = -1;
          entry.row.focus({ preventScroll: true });
          entry.row.scrollIntoView({ behavior: 'instant', block: 'start' });
        };

        const upcoming = (now, list) => {
          const next = Math.min(...list.filter((entry) => entry.start > now).map((entry) => entry.start));
          return list.filter((entry) => entry.start === next);
        };

        const current = (now) => timed().filter((entry) => entry.start <= now && now < entry.end);

        const buildGroup = (heading, list) => {
          const group = document.createElement('section');
          const title = document.createElement('h2');
          title.className = 'program-live__heading';
          title.textContent = heading;
          const items = document.createElement('ul');
          items.className = 'program-live__list';
          list.forEach((entry) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = `program-live__entry${entry.cancelled ? ' program-live__entry--cancelled' : ''}`;
            const name = document.createElement('span');
            name.className = 'program-live__title';
            name.textContent = entry.title;
            const where = document.createElement('span');
            where.className = 'program-live__where';
            where.textContent = [
              entry.status,
              `${clock(entry.start)}–${clock(entry.end)}`,
              entry.room,
              isSaved(entry) ? Drupal.t('Saved') : '',
            ]
              .filter(Boolean)
              .join(' · ');
            button.append(name, where);
            button.addEventListener('click', () => goTo(entry));
            const item = document.createElement('li');
            item.append(button);
            items.append(item);
          });
          group.append(title, items);
          return group;
        };

        const paintNow = () => {
          const now = Date.now();
          const on = isLive(now);
          const nowEntries = on ? current(now) : [];
          const next = on ? upcoming(now, timed()) : [];
          const yours = on ? upcoming(now, timed().filter((entry) => isSaved(entry) && !entry.cancelled)) : [];

          entries.forEach((entry) => {
            const active = nowEntries.includes(entry) && !entry.cancelled;
            entry.row.classList.toggle('program-timeline-item--now', active);
            const tag = entry.row.querySelector('.program-live__now');
            if (active && !tag) {
              const label = document.createElement('span');
              label.className = 'program-live__now';
              label.textContent = Drupal.t('Now');
              entry.row.querySelector('.program-timeline-item__time').append(label);
            } else if (!active) {
              tag?.remove();
            }
          });

          const groups = [
            [Drupal.t('Your next session'), yours],
            [Drupal.t('On now'), nowEntries],
            [Drupal.t('Up next'), next],
          ]
            .filter(([, list]) => list.length)
            .map(([heading, list]) => {
              const day = list[0].start > now && !sameDay(list[0].start, now) ? ` · ${weekday(list[0].start)}` : '';
              return [heading + day, list];
            });

          // Redraw only on a change, so a focused entry keeps its focus.
          const state = JSON.stringify(
            groups.map(([heading, list]) => [heading, list.map((e) => [e.title, e.start, e.end, e.room, e.status, isSaved(e)])]),
          );
          if (state !== panelState) {
            panelState = state;
            panel.replaceChildren(...groups.map(([heading, list]) => buildGroup(heading, list)));
          }
          panel.hidden = !groups.length;
          jumpButton.hidden = !groups.length;
        };

        function render() {
          paintSaved();
          paintFilter();
          paintNow();
        }

        const collect = () => {
          entries = days.flatMap(rowsOf).map(readRow);
          addSaveButtons();
          render();
        };

        /* ---------- Schedule changes ---------- */

        /** Swaps in what changed; returns whether anything did. */
        const merge = (freshRoot) => {
          const freshDays = [...freshRoot.querySelectorAll('.program-days__day')];
          // Not the program as we know it: keep what is on screen.
          if (freshDays.length !== days.length || !freshDays.some((day) => rowsOf(day).length)) return false;

          let changed = false;
          const swap = (old, fresh) => {
            const node = document.importNode(fresh, true);
            if (old.querySelector('details[open]')) node.querySelector('details')?.setAttribute('open', '');
            const hadFocus = old.contains(document.activeElement);
            Drupal.detachBehaviors(old);
            old.replaceWith(node);
            prints.delete(old);
            prints.set(node, fingerprint(fresh));
            Drupal.attachBehaviors(node);
            if (hadFocus) {
              node.tabIndex = -1;
              node.focus({ preventScroll: true });
            }
            changed = true;
          };

          days.forEach((day, i) => {
            const oldRows = rowsOf(day);
            const freshRows = rowsOf(freshDays[i]);
            if (oldRows.length === freshRows.length && shells.get(day) === shellOf(freshDays[i])) {
              oldRows.forEach((row, n) => {
                if (prints.get(row) !== fingerprint(freshRows[n])) swap(row, freshRows[n]);
              });
              return;
            }
            // Rows added or removed: take the whole day.
            oldRows.forEach((row) => prints.delete(row));
            Drupal.detachBehaviors(day);
            day.replaceChildren(...[...freshDays[i].childNodes].map((node) => document.importNode(node, true)));
            remember(day);
            Drupal.attachBehaviors(day);
            changed = true;
          });
          return changed;
        };

        /** The program as published now, or null when it cannot be had. */
        const fetchProgram = async () => {
          try {
            const response = await fetch(window.location.pathname, {
              credentials: 'omit',
              cache: 'no-cache',
              signal: AbortSignal.timeout(20000),
            });
            if (!response.ok) return null;
            const page = new DOMParser().parseFromString(await response.text(), 'text/html');
            return page.querySelector('[data-program-days]');
          } catch (e) {
            // Offline, or too slow: the next check tries again.
            return null;
          }
        };

        const refresh = async () => {
          // Not in the Canvas editor's preview, which is a frame.
          if (refreshing || window.self !== window.top) return;
          refreshing = true;
          checkedAt = Date.now();
          try {
            const freshRoot = await fetchProgram();
            if (!freshRoot) {
              updated.textContent = lastSuccess
                ? Drupal.t('Could not check for changes. Last checked at @time.', { '@time': clock(lastSuccess) })
                : Drupal.t('Could not check for changes.');
              return;
            }
            if (merge(freshRoot)) {
              // The panel's entries point at rows that may be gone.
              panelState = null;
              collect();
              message.textContent = Drupal.t('The program changed at @time.', { '@time': clock(Date.now()) });
            }
            lastSuccess = Date.now();
            // Opened from the copy sw.js keeps, and now up to date.
            document.querySelector('.dac-offline')?.remove();
            updated.textContent = Drupal.t('Checked at @time', { '@time': clock(lastSuccess) });
          } finally {
            refreshing = false;
          }
        };

        // Spread out, so a room full of phones does not ask at once.
        const spread = Math.random() * 20 * 1000;
        const tick = () => {
          if (document.hidden) return;
          paintNow();
          if (isLive(Date.now()) && Date.now() - checkedAt >= REFRESH + spread) refresh();
        };

        /* ---------- Start ---------- */

        mineButton.addEventListener('click', () => {
          mine = !mine;
          paintFilter();
        });

        jumpButton.addEventListener('click', () => {
          const now = Date.now();
          const target = current(now).find((entry) => !entry.cancelled) || upcoming(now, timed())[0];
          if (target) goTo(target);
        });

        window.addEventListener('storage', (event) => {
          if (event.key !== STORAGE_KEY && event.key !== null) return;
          keys = saved.read();
          render();
        });

        document.addEventListener('visibilitychange', tick);

        collect();
        live.hidden = false;

        // Open on today, unless the link names a day.
        const today = timed().find((entry) => sameDay(entry.start, Date.now()));
        if (today && !/^#day-\d$/.test(window.location.hash)) {
          root.dispatchEvent(new CustomEvent('program-days:select', { detail: today.row.closest('.program-days__day').id }));
        }

        tick();
        setInterval(tick, TICK);
      });
    },
  };
})(Drupal, once);
