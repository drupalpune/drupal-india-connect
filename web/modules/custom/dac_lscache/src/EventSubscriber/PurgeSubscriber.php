<?php

namespace Drupal\dac_lscache\EventSubscriber;

use Drupal\Core\PageCache\ResponsePolicy\KillSwitch;
use Drupal\dac_lscache\PurgeQueue;
use Drupal\lscache\TagHeaderBuilder;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;
use Symfony\Component\HttpKernel\Event\ResponseEvent;
use Symfony\Component\HttpKernel\KernelEvents;

/**
 * Sends the purges PurgeQueue holds as an X-LiteSpeed-Purge header.
 */
class PurgeSubscriber implements EventSubscriberInterface {

  /**
   * Above this many tags, purge everything instead of sending a huge header.
   */
  const MAX_TAGS = 200;

  public function __construct(
    protected PurgeQueue $queue,
    protected TagHeaderBuilder $tagHeaderBuilder,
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
   * Adds the owed purges to this response.
   */
  public function onResponse(ResponseEvent $event): void {
    if (!$event->isMainRequest()) {
      return;
    }
    ['all' => $all, 'tags' => $tags] = $this->queue->claim();
    if (!$all && !$tags) {
      return;
    }

    if ($all || count($tags) > self::MAX_TAGS) {
      $purge = '*';
    }
    else {
      // Same prefix and comma rule as the X-LiteSpeed-Tag header lscache
      // writes, so the names match.
      $prefix = $this->tagHeaderBuilder->getPrefix();
      $purge = implode(',', array_map(
        static fn(string $tag): string => 'tag=' . $prefix . str_replace(',', '', $tag),
        $tags,
      ));
    }

    $response = $event->getResponse();
    $response->headers->set('X-LiteSpeed-Purge', $purge);
    // Neither cache may keep this response: every replay of it would purge
    // again.
    $response->headers->set('X-LiteSpeed-Cache-Control', 'no-cache');
    $this->pageCacheKillSwitch->trigger();
  }

}
