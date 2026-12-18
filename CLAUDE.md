# Working in this repo

Drupal 11 event site on DDEV. See `README.md` for the stack and layout.
This file is the things that have already cost time here.

## Commands

```bash
ddev start && ddev composer install   # bring the environment up
ddev drush cr                          # cache rebuild, after config/theme changes
ddev drush cim / cex                   # import/export config (see Config below, never bare cex)
ddev launch                            # open the local site
```

There is no automated test suite and no theme build step (no
`package.json`, no PHPUnit tests outside core/contrib) — verify changes by
loading the site (see **Verifying** below), not by looking for a `npm test`
or `phpunit` to run.

## Ground rules

- Run everything through DDEV: `ddev drush …`, `ddev composer …`.
- **`ddev export-db` before any script that writes entities.** Several
  changes in this project have been recovered from those dumps.
- Do not push unless asked. Merging to `main` deploys nothing by itself —
  see **Deployment is tag-based** below for what actually ships.
- `main` has GitHub branch protection: force-push and branch deletion are
  rejected at the remote. Undo a bad push with a revert commit, not
  `push --force` (which would just fail).

## Reuse before you build

Applies to every change: code, config, theme components, CSS, Canvas
content. **Before adding anything new, find what already does the job and
use it, extend it, or copy its pattern.** Most "new" things here already
exist once, and the copies drift (the session page carries the same panel
CSS three times, and a fourth was proposed).

Where to look first:

| Adding… | Check first |
| --- | --- |
| A theme component or markup | `web/themes/custom/drupal_india_connect/components/` and `web/themes/contrib/event_horizon/components/` (Canvas lists them as `canvas.component.sdc.*` in `config/sync`). Then how an existing page uses them: homepage (`canvas_page` 1) and `scripts/build-travel-page.php` (to see component usage; content no longer ships as scripts). |
| CSS | Tokens only (`--color--*`, `--sp*`, `--focus-ring-color`); grep `css/` and `components/` for the same declarations (border + top accent, eyebrow type, pill) and share the existing class instead of copying it. Confirm a `var(--x)` is actually defined: `info-card` used `--text-body`, which nothing defines, and broke on dark bands. |
| A field | A sibling field with the same job on that bundle (`field_is_invited` mirrors `field_is_training`: type, form widget, field permissions). |
| A View | A display on the existing view before a new view; copy filters from neighbouring handlers. |
| ECA behaviour | A condition or action on the existing model before a new model; grep `config/sync/eca.eca.*` for how a plugin is already configured. |
| PHP | The custom module's existing hooks (one `hook_views_data_alter()` per module, not two) and helpers in the `.theme` file. |
| A contrib fix | Whether the module already supports it, then `patches/`. |

If nothing fits, **extend the reusable thing with optional props or
options**, not a page-specific variant, and keep existing output unchanged
(diff the rendered markup before/after). Say what you checked and reused in
the PR description.

## Security check on every change

Before calling any change done (code, config, `web/.htaccess`, headers,
permissions, content edits on live), check that it is secure as well as
correct, and add a short **Security check** to the PR description and the
issue plan. Ask what the change could expose or break:

- **Access:** permissions, field permissions, route access, Views access,
  unpublished content, anything new an anonymous visitor can now reach.
- **Input and output:** user input rendered without escaping (`|raw`,
  `#markup`, rich-text props), forms without validation or CAPTCHA.
- **Secrets:** no keys, passwords, hosts or `.claude/*.local.env` values in
  the diff, logs or PR text.
- **Staging Basic Auth** in `web/.htaccess`: still in place after the change
  and after a deploy (see **Deployment is tag-based**).
- **Files:** new files readable by the webserver (`644`/`755`, see
  **Front-end gotchas**), nothing sensitive served from `web/`.
- **Rollback:** how to undo it, and how long it lasts once undone (cached
  pages, browser caches, HSTS max-age).

Verify, don't assume, and name what was not verified (for example, live-only
behaviour behind LiteSpeed). A security hole is a blocker, not a follow-up.

## Deployment is tag-based

`.github/workflows/deploy.yml` only fires on a semver tag push (`1.2.3` or
`v1.2.3`, no pre-release suffix) or a manual run with an existing tag as
input — pushing/merging to `main` ships nothing on its own. Cutting a
release is `git tag 1.2.3 && git push origin 1.2.3`; the same manual-run
path with an older tag is how you roll back (code only — the database does
not roll back with it, see the workflow's own comments).

The deploy script stashes any server-only tracked-file edits (the staging
Basic Auth block in `web/.htaccess`) before pulling and restores them
straight after — **this has already gone wrong once and left the site
public**, when something failed between the stash and the pop. If a deploy
fails partway, check `git stash list` on the server and `web/.htaccess`
before assuming the site is still behind auth.

The server's PHP 8.4 CLI has **`proc_open` disabled** (account-level PHP
selector ini). Composer's scaffold step and most drush commands (`sql:dump`,
`updb`, which runs its batch in a child drush) need it and fail with "The
Process class relies on proc_open". The deploy wraps every composer/drush
call as `php -d disable_functions= …`; do the same for anything you run
there by hand. Test such changes locally by putting
`disable_functions=proc_open` in an ini on `PHP_INI_SCAN_DIR`, so child
processes are restricted as on the server.

**Before tagging, check live for config that exists only there**
(`config:status` on the server, or after a `db-sync-from-live`). Editors
create Canvas patterns and edit settings like `system.maintenance` on live,
and the deploy's `cim` deletes or reverts anything not in `config/sync`.

## Content changes never ship as scripts

PRs carry **code and config only**: modules, theme, components, CSS/JS,
`config/sync`, `patches/`, docs. Content (page text, nodes, Canvas trees,
menus, media, sponsor/speaker entities) is changed **on the live site**,
by an editor or by the issue agent after a human adds `agent:deploy`. Do not
add new `scripts/*.php` that build or edit content; the existing
`scripts/build-*.php` are history, useful only to see how components are
used.

## Issue labels (`agent:*`)

Issues are worked by a Claude Code agent on a maintainer's machine (not in
this repo). **A label is its notification**: it does nothing until a human
adds one, and picks it up within about 5 minutes.

| Label | Set by | Meaning |
| --- | --- | --- |
| `agent:start` | **human** | Work on this: check every claim, reuse what exists, open a PR for code/config, post a short plan |
| `agent:review` | agent | Plan (and PR) ready for a human to review |
| `agent:deploy` | **human** | PR merged and plan good: the agent releases, deploys and makes the planned live content changes |
| `agent:done` | agent | Finished and live. A human checks and closes the issue |

To ask for changes, comment on the issue or the PR and add `agent:start`
again. The plan's visible lines are for humans; the collapsed Details hold
what the agent needs to deploy it. The agent changes content through the
Drupal UI only, never with scripts. Key dates it uses for deadlines are in
`.github/triage/key-dates.md`.

## GitHub Actions

No workflow runs Claude any more. `issue-triage.yml` (replaced by the
agent) and the **Daily changelog** (`changelog.yml`, so `CHANGELOG.md` is no
longer updated) were disabled on 2026-11-22, and `claude.yml` was removed.
Re-enable one with `gh workflow enable <file>` only if the team asks. If one
comes back, `claude-code-action` skips itself on branch runs when the
workflow differs from `main`, and revokes its token when its step ends.

## Design work

The brand system is at `design-system/`, fronted by the
`drupalasia-connect-design` skill. Read `design-system/readme.md` before
designing anything, and never paste a brand hex — the primary and secondary
ramps are derived from hue/saturation/lightness triples in
`design-system/tokens/colors.css`.

`design-system/reference/` holds the approved homepage prototype. Diff
against it before rebuilding a section from description; working
section-by-section from screenshots has repeatedly produced invented copy
here, when the prototype already had the real words.

**The built theme is the source of truth where the two disagree.** The
divergences are listed at the end of `design-system/readme.md` — the hero's
sentence case and column-relative sizing are deliberate, not drift.

## The homepage is data, not code

The homepage is `canvas_page` entity **1**, a flat list of ~114 rows in the
`components` field, each `{uuid, parent_uuid, slot, component_id,
component_version, inputs (JSON), label}`, forming a tree via `parent_uuid`.

Canvas's drag-and-drop editor is unreliable here, so content is edited by
script against that field. When you do:

- **Guard every save.** Compare `array_column($rows, 'uuid')` before and
  after and report anything lost. A save that silently drops rows takes
  whole sections with it.
- **Never address rows by array index across saves.** Array order is not
  render order and does not survive edits. Match on `component_id` or on
  content, then resolve descendants through `parent_uuid`.
- **Indented debug output lies.** Printing rows in array order with
  computed depth makes unrelated rows look like children. Resolve
  parentage explicitly before deleting a subtree.
- `parent_uuid` and `slot` must be `null` for top-level rows, never `''`.
  An empty string causes `TypeError` in `ComponentTreeItemList::getHydratedValue()`.
- `label` must be non-blank on every row — Canvas validates it `NotBlank`
  and shows it as the layer name. Blank labels produce one validation
  error per row and the page will not save from the editor.
- Validate after saving: `$entity->validate()` should return 0 violations.
- Rich-text props are stored either as a plain string or as
  `{value, format}` depending on the row. Handle both shapes.
- `block.webform_block` requires a `lazy` key in `inputs` or `preSave()`
  throws `LogicException`. `views_block` does not have that key at all.

### Canvas autosave can overwrite your work

Open editor sessions keep a draft in the `canvas.auto_save` key-value
collection (`canvas_page:1:en`). A stale tab will happily write its old
tree back over the page — this has already cost 41 components once. If the
page loses content and no script wrote it, suspect an open editor tab.

```bash
ddev drush php:eval '\Drupal::keyValue("canvas.auto_save")->delete("canvas_page:1:en");'
```

## Homepage anchors are assigned by JavaScript

Canvas strips `id` attributes from rich-text props, and `event_horizon`'s
`section` renders no attributes object, so the nav anchors (`#about`,
`#tickets`, …) are applied in `js/section-anchors.js`, **matched on each
band's heading text**.

**Change a section heading and you must update `BY_HEADING` in that file**,
or the header nav and footer links to that band go dead.

The same file measures the sticky header and publishes
`--dac-header-height`, which `global.css` uses for `scroll-margin-top` on
`.dac-anchor-target`. Without it, anchors land with the heading behind the
header.

## AI Summit pages are styled by URL

Any page at `/ai-summit` or `/ai-summit/…` gets the summit look: teal in
place of orange, Space Grotesk headings, and a summit announcement bar
(`drupal_india_connect_preprocess_html()`/`_page()`, `css/ai-summit.css`).
**Giving a page an `/ai-summit/` alias opts it in; moving it out drops
the look.** The Canvas editor preview does not show it, only the rendered
page does.

## Config

`config/sync` had drifted 35 files from the database at one point, so a
deploy would have reverted most of the work. Check with
`ddev drush config:status` before pushing.

**Do not run a bare `drush cex`.** It has previously staged ~50 unrelated
files and resurrected `event_platform_scheduler.settings`, an orphan whose
presence breaks the production `drush cim`. Export to a scratch directory
and diff first:

```bash
ddev drush config:export --destination=/var/www/html/cex-full -y
# diff cex-full/*.yml against config/sync/, copy only what you intend
```

Known noisy config: `canvas.component.*` entities carry an `active_version`
hash that churns, and `canvas.page_region.drupal_india_connect.header` must
stay `status: false` — enabling it 500s `ApiLayoutController::get()` and
breaks the live site header.

## Vendor patches

Contrib module/theme fixes are tracked via `cweagans/composer-patches`
(`patches/*.patch`, referenced from `composer.json`'s `extra.patches`).

`ddev composer install`/`update` re-downloads the patched package from
scratch and re-applies every patch in `extra.patches` — editing files
directly under `web/themes/contrib/` or `web/modules/contrib/` is fine
while you're working out a fix, but the next `composer install` silently
discards those edits and replaces them with whatever's actually in the
`.patch` file. Regenerate the patch from your edit before you're done:

```bash
# with your vendor edits still in place, diff against a pristine copy
diff -ruN a/<component-dir> b/<component-dir> > patches/<name>.patch
# then revert the vendor files and let composer re-apply the patch cleanly
ddev composer install
```

A patch that changes an SDC component's schema/render only affects
new or re-edited content going forward. Existing `canvas_page` rows
already using the old prop shape are content, not config — and per
**Deployment is tag-based**, deploys are code-only, so any accompanying
data-migration script does not travel with the patch. It has to be
re-run by hand against each environment's own database after the tag
ships.

## Front-end gotchas

- **New component/asset directories need permissions.** Files created by
  scripts land as `600`/`700` and the webserver cannot read them:
  `chmod 755` directories, `644` files. This has silently broken CSS and JS
  more than once.
- **Browser page cache, not Drupal, is usually why CSS "isn't applying".**
  Verify with a unique query string (`/?v=<random>`), not a plain reload.
  For sustained front-end work, turn off aggregation instead of fighting
  this repeatedly — add to the gitignored `web/sites/default/settings.local.php`:
  `$config['system.performance']['css']['preprocess'] = FALSE;` and the
  same for `js`.
- `html { overflow-x: clip }` in `base.css` — **not `hidden`**. `hidden`
  makes `<html>` a scroll container and silently kills `position: sticky`.
- `scrollIntoView({behavior: 'auto'})` defers to the CSS `scroll-behavior`,
  which is `smooth` here. Use `'instant'` for a jump.
- Avoid `requestAnimationFrame` for anything that must run on load —
  frames are paused in background tabs, so it never fires.
- Colours come from the derived `--color--primary-*` / `--color--secondary-*`
  ramps, never raw hexes. Section backgrounds are
  `eh-section--bg-{primary|secondary|accent|muted|black}`; dark bands key
  off `--neutral-dark`.

## Verifying

The admin toolbar and the Canvas edit bar pollute measurements, and admins
see unpublished content. To check what a visitor actually gets:

```bash
curl -sk "https://drupal-india-connect.ddev.site/?v=$RANDOM"
```

For rendered/layout checks, fetch the page with `credentials: 'omit'` and
write it into an iframe — an iframe also gives a real narrow viewport for
mobile work, which a desktop browser window cannot go below ~500px to
reach.

## Live pages come from LiteSpeed's cache

The host allows 20 new DB connections a second for the whole account
(shared with another site), and every request PHP serves opens one, page
cache hits included. So anonymous pages are cached by LiteSpeed in front of
PHP: `drupal/lscache` tags each page with all its Drupal cache tags
(`tag_filter: false`), `dac_lscache` purges by those tags, and
`web/.htaccess` turns the cache on and skips it for anyone with a Drupal
session cookie. `x-litespeed-cache: hit|miss` shows what a request got;
`?v=$RANDOM` still bypasses it.

- **On this host only a response header purges.** PURGE requests (by URL,
  tag or `*`, through any host) return 200 and evict nothing for Drupal
  pages, so `lscache_purger` and `drupal/purge` are not used. An
  `X-LiteSpeed-Purge` header on a response PHP serves does evict.
- **`dac_lscache` turns Drupal's tag invalidations into that header.** It
  is a `cache_tags_invalidator`: invalidated tags go to key-value and the
  next PHP response sends them, usually the editor's own save. Tags
  invalidated by drush or cron wait for the next request PHP serves (any
  cache miss, logged-in page or `?v=` request).
- **A full cache clear owes a purge-all** (`hook_cache_flush()`, sent as
  `X-LiteSpeed-Purge: *`). The deploy requests a unique URL right after
  `drush cr` to deliver it. After a `drush cr` by hand on the server, do the
  same: `curl -s -o /dev/null "https://drupalasia.org/?lscache-purge=$RANDOM"`.

## Offline copies: `web/sw.js`

A service worker, registered from `/program`, keeps the pages listed in its
`PAGES` readable offline. If one of those aliases changes, change it there.

**Rolling back a release does not remove it from visitors' browsers**, and
neither does deleting the file. To switch it off, deploy
`docs/program/sw-off.js` as `web/sw.js` and leave it there.

Debugging a page that looks stale in your own browser: DevTools >
Application > Service workers > Bypass for network.

## Syncing the database from production

Use the `db-sync-from-live` skill (`.claude/skills/db-sync-from-live/`)
rather than running ssh/scp/drush by hand — it backs up local first, dumps
remote into a throwaway temp dir, cleans that up, then imports and checks
`config:status`. It also already knows the one thing that isn't obvious
from the server itself:

- **Production's default `php` on PATH is 8.3; this Drupal's Composer
  dependencies need 8.4.** Running `vendor/bin/drush` there with the
  default PHP prints a Composer platform-requirement warning and exits
  with no further output — it looks like drush hung or failed silently,
  not like a version mismatch. The fix is a CloudLinux/cPanel-style
  alternate PHP build (`/opt/alt/php84/usr/bin/php` on this host): put it
  first on `PATH` before invoking `vendor/bin/drush`, or set
  `REMOTE_PHP_BIN` in `.claude/db-sync.local.env`.
- SSH host/port/user and the remote app path live only in
  `.claude/db-sync.local.env` (gitignored, one per machine) — never in this
  file or in the skill's own scripts, since both are committed.

## Claude permissions and guard hook

`.claude/settings.json` lets Claude work with few prompts and blocks the
few actions that are actually dangerous:

- `permissions.allow` covers read-only local commands (drush config
  reads, `watchdog:show`, `ddev describe`, `curl` against the local site,
  Chrome page reads) plus `drush cr` and `ddev export-db`. Keep it
  read-only: no wildcards over `php:eval`, `php:script`, `ssh`, interpreters
  or `curl` to drupalasia.org.
- `.claude/hooks/guard-bash.sh` (PreToolUse, Bash) **denies** tag pushes,
  `gh workflow run deploy`, `gh release create`, force-pushes to `main` and
  bare `drush cex`, and **asks** before a plain push to `main`, in every
  permission mode. The issue agent's `agent:deploy` step starts its session
  with `DAC_ALLOW_DEPLOY=1` to lift the deploy block. Change the guard with
  its tests: `.claude/hooks/test-guard-bash.sh`. It needs `jq`.
- **Auto mode** reads classifier rules only from user settings, never from
  a repo. Each person who runs Claude in auto mode here applies
  `.claude/hooks/automode-rules.json` once, after reading it, so the
  classifier knows local DDEV work and the db sync are safe and production
  writes are not:

  ```bash
  cp ~/.claude/settings.json ~/.claude/settings.json.bak && \
  jq --slurpfile a .claude/hooks/automode-rules.json \
    '.autoMode.environment = ((.autoMode.environment // ["$defaults"]) + $a[0].environment)
     | .autoMode.allow = ((.autoMode.allow // ["$defaults"]) + $a[0].allow)
     | .autoMode.soft_deny = ((.autoMode.soft_deny // ["$defaults"]) + $a[0].soft_deny)' \
    ~/.claude/settings.json.bak > ~/.claude/settings.json
  ```

## Environment notes

- **Environment variables do not cross into the DDEV container.**
  `FLAG=1 ddev drush php:script x.php` will not see `FLAG` — a dry-run
  guard written that way silently runs for real.
- **`drush php:script` only sees files inside the project**, not
  `/tmp`. Write scripts to the project root and delete them after.
