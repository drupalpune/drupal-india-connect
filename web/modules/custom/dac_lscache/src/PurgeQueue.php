<?php

namespace Drupal\dac_lscache;

use Drupal\Core\Cache\CacheTagsInvalidatorInterface;
use Drupal\Core\KeyValueStore\KeyValueFactoryInterface;
use Drupal\Core\KeyValueStore\KeyValueStoreInterface;

/**
 * Records what LiteSpeed has to purge until a response can carry it.
 *
 * On this host LiteSpeed ignores PURGE requests for Drupal pages; only an
 * X-LiteSpeed-Purge header on a response PHP serves evicts. So every cache
 * tag Drupal invalidates is written here, and PurgeAllSubscriber sends the
 * lot on the next response: usually the editor's own save, or the next
 * request after a drush or cron run.
 *
 * Key-value, not State: State is cached, and a request still finishing can
 * write its stale copy back over a newer value.
 */
class PurgeQueue implements CacheTagsInvalidatorInterface {

  /**
   * One key per invalidated tag, so concurrent writers never lose a tag.
   */
  protected KeyValueStoreInterface $tags;

  /**
   * Holds the purge-everything flag.
   */
  protected KeyValueStoreInterface $flags;

  public function __construct(KeyValueFactoryInterface $keyValue) {
    $this->tags = $keyValue->get('dac_lscache.tags');
    $this->flags = $keyValue->get('dac_lscache');
  }

  /**
   * {@inheritdoc}
   */
  public function invalidateTags(array $tags): void {
    if ($tags) {
      $this->tags->setMultiple(array_fill_keys($tags, TRUE));
    }
  }

  /**
   * Asks for everything to be purged (after a full Drupal cache clear).
   */
  public function purgeAll(): void {
    $this->flags->set('purge_all_pending', TRUE);
  }

  /**
   * Takes what is owed, removing exactly what was read.
   *
   * @return array{all: bool, tags: string[]}
   *   Whether everything is owed, and the tags owed.
   */
  public function claim(): array {
    $all = (bool) $this->flags->get('purge_all_pending');
    if ($all) {
      $this->flags->delete('purge_all_pending');
    }
    $tags = array_keys($this->tags->getAll());
    if ($tags) {
      $this->tags->deleteMultiple($tags);
    }
    return ['all' => $all, 'tags' => $tags];
  }

}
