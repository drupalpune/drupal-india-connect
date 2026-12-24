/**
 * @file
 * Assigns anchor ids to Canvas sections (the homepage, Travel & Stay,
 * AI Summit).
 *
 * The design's header nav is a set of same-page anchors (#about, #cfp,
 * #tickets, ...). Those ids cannot be authored as content: Canvas runs
 * every SDC rich-text prop through a filter that strips `id` attributes
 * (and drops <span>/<div>/<h2> outright), and event_horizon's `section`
 * component renders a bare `<section class="...">` with no attributes
 * object to hang an id on.
 *
 * So the ids are applied here instead, matched off each band's heading
 * text. The two views blocks (sponsors, news) already carry stable ids
 * of their own, so they are matched by their block class instead.
 *
 * Remove this once event_horizon's `section` exposes an id/anchor prop —
 * that is the correct home for this.
 */
((Drupal, once) => {
  // Heading text (lowercased, trimmed) => anchor id.
  const BY_HEADING = {
    'one drupal community, one continent': 'about',
    // The homepage keynote band (Featured Speakers view, keynote display),
    // singular or plural with the number of keynotes.
    'keynote speaker': 'keynote',
    'keynote speakers': 'keynote',
    'why attend': 'why-attend',
    'the programme is yours to write': 'cfp',
    'ticket tiers': 'tickets',
    // The tickets band's current heading. The main menu's Tickets link and
    // the AI Summit page's ticket buttons point at /#tickets.
    'choose your experience': 'tickets',
    // Tickets & Registration page: the hero's "Compare tickets" button and
    // the experience cards point at #tickets.
    'choose your ticket': 'tickets',
    // Its DrupalEasy training band, linked as
    // /ticket-rates-and-details#drupaleasy-discounts.
    'save on drupaleasy training': 'drupaleasy-discounts',
    // Its Academia passes and the ticket terms band (the "Ticket eligibility
    // & registration terms" Canvas pattern), linked as
    // /ticket-rates-and-details#academia and #ticket-terms.
    academia: 'academia',
    'ticket eligibility & registration terms': 'ticket-terms',
    'iit bombay, mumbai': 'venue',
    'founding sponsors': 'sponsors',
    questions: 'faq',
    'be first to know': 'notify',
    news: 'news',
    // Travel & Stay page (/travel-and-stay). The hero's two buttons point
    // at #reach and #stay.
    'iit bombay, powai': 'venue',
    'nearest airport & transfers': 'reach',
    'hotels near iit bombay': 'stay',
    'before you fly': 'plan',
    'quick answers': 'faq',
    // AI Summit page (/ai-summit). The hero's "Explore the programme" button
    // points at #programme.
    'beyond the tools. into the real world.': 'why-attend',
    'ai across domains': 'domains',
    'voices of the frontier': 'speakers',
    'how the day takes shape': 'programme',
    // Panel discussion pages. Their "On this page" jump links point at these.
    // /ai-summit/building-intelligent-public-infrastructure
    'from digital rails to real access': 'conversation',
    'three layers. one public purpose.': 'layers',
    'what should public access feel like?': 'journey',
    'questions worth asking': 'questions',
    'a cross-disciplinary panel': 'panel',
    // /conference/whats-next-for-drupal
    'where is drupal heading next?': 'conversation',
    'four perspectives. one ecosystem.': 'perspectives',
    'picture the next drupal project.': 'project',
    'not just what’s coming. what’s changing?': 'questions',
    'meet the conversation': 'panel',
    // Donation pages (/donate, /sponsor-a-student). Their hero buttons and
    // "On this page" links point at these; the FAQ band is shared below.
    'what your support enables': 'impact',
    'open the door to open source': 'impact',
    'how many students would you like to support?': 'amount',
    'choose how to contribute': 'contribute',
    'donation acknowledgement and 80g': 'acknowledgement',
    // /sponsored-student-pass
    'who can apply?': 'eligibility',
    'three days of learning': 'experience',
    'what does it cost?': 'cost',
    'how to apply': 'apply',
    // FAQ band on all three pages above.
    'frequently asked questions': 'faq',
    // /acquia-certification. Built like /sponsored-student-pass, so its
    // "Who can apply?", "How to apply" and FAQ bands use the entries above.
    'make your drupal experience count': 'opportunity',
    'choose the certification that fits your experience': 'certifications',
    'prepare for your exam': 'prepare',
    // /contribution-innovation-day (Day 3 page)
    'real problems, solved as drupal tools': 'theme',
    'get ahead on the api drupal is moving to': 'why',
    'from kickoff to demo in one day': 'day',
    'there’s more than one way to contribute': 'who',
    'the contribution sprint': 'sprint',
    // /hackathon (Day 3 hackathon page). Its jump links point at these.
    'from ticket to demo, in six steps': 'process',
    'building from the first hour': 'kit',
    'three ways to pick what you build': 'choose',
    'how the time is split': 'day',
    'what a finished entry looks like': 'done',
    'your checklist for the day': 'bring',
    // FAQ band on both Day 3 detail pages.
    'before you ask': 'faq',
    // /contribution-sprint (Day 3 sprint page).
    'start where you are': 'tracks',
    'from your first comment to credit': 'process',
    'there’s more than one way to help': 'ways',
    'before you come': 'ready',
    'how the day runs': 'day',
    // /keynote (the keynote page). Its jump links point at these.
    'from how people decide to what teams build': 'speaker',
    'what it’s about': 'keynote',
    'four parts, one story': 'unfolds',
    'anyone who decides what gets built': 'who',
    // /mascot-contest (the mascot contest page). Its hero button points at
    // how-to-enter; its FAQ uses 'before you ask' above.
    'any photo with the mascot in it': 'what-counts',
    'from photo to winner in four steps': 'how-to-enter',
    'round 2, start to finish': 'key-dates',
  };

  // Views block class => anchor id. Only used as a fallback: landing on the
  // whole band is better than landing on the listing, because the band's
  // heading tells you where you are.
  const BY_BLOCK_CLASS = {
    'block-views-blockevent-sponsors-block-3': 'sponsors',
    'block-views-blocknews-block-2': 'news',
  };

  /**
   * Publishes the sticky header's height so anchors can clear it.
   *
   * The header is sticky, so a link that scrolls its target to viewport top
   * puts the target's heading behind the bar. CSS needs the height to offset
   * against, and it changes with viewport (the nav wraps) — so measure it
   * rather than hard-coding a value that is only right at one width.
   *
   * Also publishes --dac-mobile-nav-offset: the mobile drawer
   * (event_horizon's .menu--main) reserves a static 7.5rem of top padding
   * to clear the header, but this theme adds an announcement bar above the
   * header and makes the header itself taller/sticky, so 7.5rem often isn't
   * enough — the drawer's first row (and its has-children toggle) then
   * renders underneath the still-visible header, which sits above the
   * drawer in stacking order and swallows the tap. getBoundingClientRect()
   * .bottom (not .height) is what's needed here: at the top of the page it
   * already includes the announcement bar's height, because the header
   * follows it in normal flow; once scrolled past, the bar is gone and the
   * header is pinned at top:0, so .bottom collapses to just its own height.
   * Recomputed on scroll too, since that value changes continuously while
   * the header settles into its stuck position.
   */
  const trackHeaderHeight = () => {
    const header = document.querySelector('.site-header');
    if (!header) {
      return;
    }
    const publish = () => {
      const rect = header.getBoundingClientRect();
      document.documentElement.style.setProperty(
        '--dac-header-height',
        `${Math.round(rect.height)}px`,
      );
      document.documentElement.style.setProperty(
        '--dac-mobile-nav-offset',
        `${Math.round(rect.bottom)}px`,
      );
    };
    publish();
    window.addEventListener('scroll', publish, { passive: true });
    if (window.ResizeObserver) {
      new ResizeObserver(publish).observe(header);
    } else {
      window.addEventListener('resize', publish);
    }
  };

  /**
   * Publishes the real scrollbar width as --scrollbar-width.
   *
   * event_horizon hard-codes it to 1rem and sizes full-width bands (and this
   * theme's closing-cta and countdown strip) as `100vw - --scrollbar-width`.
   * Overlay scrollbars (macOS, phones) take no space, so those bands stopped
   * 8px short of each edge, which shows as white slivers beside a coloured
   * band. Watching <html> catches the scrollbar appearing or disappearing.
   */
  const trackScrollbarWidth = () => {
    const root = document.documentElement;
    const publish = () => {
      root.style.setProperty(
        '--scrollbar-width',
        `${Math.max(0, window.innerWidth - root.clientWidth)}px`,
      );
    };
    publish();
    if (window.ResizeObserver) {
      new ResizeObserver(publish).observe(root);
    } else {
      window.addEventListener('resize', publish);
    }
  };

  Drupal.behaviors.dacSectionAnchors = {
    attach(context) {
      once('dac-section-anchors', 'body', context).forEach(() => {
        trackHeaderHeight();
        trackScrollbarWidth();

        // Marks an element as something a nav link scrolls to, so the CSS
        // can give it room to clear the sticky header.
        const anchor = (element, id) => {
          element.id = id;
          element.classList.add('dac-anchor-target');
        };

        document.querySelectorAll('.eh-section').forEach((section) => {
          if (section.id) {
            return;
          }
          const heading = section.querySelector('h1, h2, h3');
          if (!heading) {
            return;
          }
          const id = BY_HEADING[heading.textContent.trim().toLowerCase()];
          if (id && !document.getElementById(id)) {
            anchor(section, id);
          }
        });

        Object.entries(BY_BLOCK_CLASS).forEach(([className, id]) => {
          const block = document.querySelector(`.${className}`);
          if (block && !document.getElementById(id)) {
            anchor(block, id);
          }
        });

        // The browser resolves the URL fragment before this runs, so a deep
        // link like /#tickets lands at the top of the page. Re-resolve it
        // now that the targets exist.
        //
        // This has to wait for the load event: running it earlier starts a
        // scroll that the browser's own end-of-load scroll handling cancels,
        // leaving you at the top.
        //
        // 'instant', not 'auto' — 'auto' defers to the CSS scroll-behavior,
        // which base.css sets to smooth, so the jump would animate all the
        // way down the page and be cancellable. Arriving on a deep link
        // should just put you there.
        const hash = window.location.hash.slice(1);
        if (!hash) {
          return;
        }
        // Not requestAnimationFrame: frames are paused while the tab is in
        // the background, so a link opened in a new tab would never resolve.
        const resolve = () => {
          const target = document.getElementById(hash);
          if (target) {
            target.scrollIntoView({ behavior: 'instant' });
          }
        };
        if (document.readyState === 'complete') {
          resolve();
        } else {
          window.addEventListener('load', resolve, { once: true });
        }
      });
    },
  };
})(Drupal, once);
