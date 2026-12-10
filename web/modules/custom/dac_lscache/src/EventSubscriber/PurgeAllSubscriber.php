<?php

namespace Drupal\dac_lscache\EventSubscriber;

use Drupal\Core\KeyValueStore\KeyValueFactoryInterface;
use Drupal\Core\KeyValueStore\KeyValueStoreInterface;
use Drupal\Core\PageCache\ResponsePolicy\KillSwitch;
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
   * Key-value collection and key set by dac_lscache_cache_flush().
   *
   * Not State: State is cached, and a request still finishing while drush cr
   * runs can write its stale copy back over the flag.
   */
  public const COLLECTION = 'dac_lscache';
  public const KEY = 'purge_all_pending';

  /**
   * The store holding the purge-owed flag.
   */
  protected KeyValueStoreInterface $store;

  public function __construct(
    KeyValueFactoryInterface $keyValue,
    protected KillSwitch $pageCacheKillSwitch,
  ) {
    $this->store = $keyValue->get(self::COLLECTION);
  }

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
    if (!$event->isMainRequest() || !$this->store->get(self::KEY)) {
      return;
    }
    $this->store->delete(self::KEY);

    $response = $event->getResponse();
    $response->headers->set('X-LiteSpeed-Purge', '*');
    // Neither cache may keep this response: every replay of it would empty
    // the LiteSpeed cache again.
    $response->headers->set('X-LiteSpeed-Cache-Control', 'no-cache');
    $this->pageCacheKillSwitch->trigger();
  }

}
