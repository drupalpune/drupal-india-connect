/**
 * @file
 * Program install: offline support, and the offer to add the site to the
 * home screen.
 *
 * Registers web/sw.js. Browsers that can install on request (Chrome on
 * Android) get a button; on iPhone and iPad, where only the visitor can do
 * it, the same panel says how. "Not now" is remembered in this browser.
 */
(function (Drupal, once) {
  const STORAGE_KEY = 'dac.program.install';

  let prompt = null;
  let offer = () => {};
  const isPhone = window.matchMedia('(pointer: coarse)').matches;
  const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  const dismissed = () => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'dismissed';
    } catch (e) {
      return false;
    }
  };

  // Not in the Canvas editor's preview, which is a frame.
  if (window.self === window.top && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {
        // Blocked by the browser: the site works as it does without it.
      });
    });
  }

  // Can fire before the behavior runs, so it is kept here.
  window.addEventListener('beforeinstallprompt', (event) => {
    if (!isPhone) return;
    event.preventDefault();
    prompt = event;
    offer();
  });

  Drupal.behaviors.dacProgramInstall = {
    attach(context) {
      once('dac-program-install', '[data-program-install]', context).forEach((panel) => {
        const button = panel.querySelector('[data-program-install-add]');
        const steps = panel.querySelector('[data-program-install-steps]');

        offer = () => {
          // navigator.standalone exists only on iPhone and iPad.
          const manual = 'standalone' in window.navigator && isPhone;
          button.hidden = !prompt;
          steps.hidden = !manual;
          panel.hidden = window.self !== window.top || isInstalled() || dismissed() || !(prompt || manual);
        };

        button.addEventListener('click', async () => {
          const asked = prompt;
          // A prompt can be used once.
          prompt = null;
          panel.hidden = true;
          await asked?.prompt();
        });

        panel.querySelector('[data-program-install-dismiss]').addEventListener('click', () => {
          try {
            localStorage.setItem(STORAGE_KEY, 'dismissed');
          } catch (e) {
            // Not remembered; closed for this visit.
          }
          panel.hidden = true;
        });

        window.addEventListener('appinstalled', () => {
          panel.hidden = true;
        });

        offer();
      });
    },
  };
})(Drupal, once);
