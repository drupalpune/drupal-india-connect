<?php

namespace Drupal\dac_lscache\EventSubscriber;

use Drupal\Core\PageCache\ResponsePolicy\KillSwitch;
use Drupal\Core\State\StateInterface;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpKernel\Event\ResponseEvent;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * Sends "X-LiteSpeed-Purge: *" once after Drupal has cleared all caches.
 *
 * On this host LiteSpeed ignores the purge headers on a PURGE request, so
 * the lscache module's own purge-all does nothing. A purge header on a
 * response PHP serves does work, so the purge rides on the next response.
 * The deploy requests a page right after drush cr to deliver it at once.
 */
class PurgeAllSubscriber implements EventSubscriberInterface {

  /**
   * State key set by dac_lscache_cache_flush() while a purge is owed.
   */
  public const STATE_KEY = 'dac_lscache.purge_all_pending';

  public function __construct(
    protected StateInterface $state,
    protected KillSwitch $pageCacheKillSwitch,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function getSubscribedEvents(): array {
    // After LscacheResponseSubscriber (-999), so its cache-control header
    // is the one replaced below.
    return [KernelEvents::RESPONSE => ['onResponse', -1000]];
  }

  /**
   * Adds the purge to this response if one is owed.
   */
  public function onResponse(ResponseEvent $event): void {
    if (!$event->isMainRequest() || !$this->state->get(self::STATE_KEY)) {
      return;
    }
    $this->state->delete(self::STATE_KEY);

    $response = $event->getResponse();
    $response->headers->set('X-LiteSpeed-Purge', '*');
    // Neither cache may keep this response: every replay of it would empty
    // the LiteSpeed cache again.
    $response->headers->set('X-LiteSpeed-Cache-Control', 'no-cache');
    $this->pageCacheKillSwitch->trigger();
  }

}
