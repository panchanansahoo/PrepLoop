import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  DEDUP_WINDOW,
  recordUsedProblem,
  getRecentProblems,
  clearRecentProblems,
  analyzeAnswerQuality,
} from '../../services/aiService.js';
import cacheManager, { CacheKeys, CacheTTL } from '../../utils/cacheManager.js';

describe('aiService pure helpers & heuristic scoring', () => {
  beforeEach(() => {
    clearRecentProblems();
  });

  it('tracks recent problems per user and enforces DEDUP_WINDOW', () => {
    const userA = 'user-dedup-a';
    const userB = 'user-dedup-b';

    recordUsedProblem(null, 'p1');
    recordUsedProblem(userA, null);
    expect(getRecentProblems(userA)).toEqual([]);

    for (let i = 1; i <= DEDUP_WINDOW + 5; i++) {
      recordUsedProblem(userA, `p${i}`);
    }
    recordUsedProblem(userB, 'other-1');

    const recentA = getRecentProblems(userA);
    expect(recentA).toHaveLength(DEDUP_WINDOW);
    expect(recentA[0]).toBe('p6');
    expect(recentA[recentA.length - 1]).toBe(`p${DEDUP_WINDOW + 5}`);
    expect(getRecentProblems(userB)).toEqual(['other-1']);

    clearRecentProblems(userA);
    expect(getRecentProblems(userA)).toEqual([]);
    expect(getRecentProblems(userB)).toEqual(['other-1']);

    clearRecentProblems();
    expect(getRecentProblems(userB)).toEqual([]);
  });

  it('returns bounded heuristic evaluation for empty/short answers without LLM', async () => {
    const result = await analyzeAnswerQuality('', 'Explain caching', 'technical');
    expect(result).toBeDefined();
    expect(result.clarityScore).toBeGreaterThanOrEqual(0);
    expect(result.clarityScore).toBeLessThanOrEqual(100);
    expect(result.specificityScore).toBeGreaterThanOrEqual(0);
    expect(result.specificityScore).toBeLessThanOrEqual(100);
    expect(result.confidenceScore).toBeGreaterThanOrEqual(0);
    expect(result.confidenceScore).toBeLessThanOrEqual(100);
    expect(typeof result.needsFollowUp).toBe('boolean');
  });

  it('scores a detailed technical answer higher than a vague filler answer', async () => {
    const vague = await analyzeAnswerQuality('um like maybe just use a cache uh', 'How would you scale reads?', 'system-design');
    const detailed = await analyzeAnswerQuality(
      'I would introduce a Redis read-through cache with a 5 minute TTL, shard keys by tenant ID to prevent hot partitions, monitor cache hit rate via Prometheus, and fall back to a read replica on misses to reduce p99 latency from 400ms to 45ms.',
      'How would you scale reads?',
      'system-design'
    );

    expect(detailed.specificityScore).toBeGreaterThanOrEqual(vague.specificityScore);
    expect(detailed.clarityScore).toBeGreaterThanOrEqual(vague.clarityScore);
  });
});

describe('cacheManager memory L1 behavior & stats', () => {
  beforeEach(async () => {
    cacheManager.isConnected = false;
    cacheManager.client = null;
    await cacheManager.clear();
  });

  it('stores, reads, expires, and deletes memory entries', async () => {
    await cacheManager.set('k1', { ok: true }, 60);
    expect(await cacheManager.get('k1')).toEqual({ ok: true });

    // Force expiration
    cacheManager.memoryCache.set('k-expired', { value: 'old', expiresAt: Date.now() - 1000 });
    expect(await cacheManager.get('k-expired')).toBeNull();
    expect(cacheManager.memoryCache.has('k-expired')).toBe(false);

    await cacheManager.delete('k1');
    expect(await cacheManager.get('k1')).toBeNull();
  });

  it('computes getOrSet only on cache miss', async () => {
    const fetchFn = vi.fn().mockResolvedValue({ computed: 42 });
    expect(await cacheManager.getOrSet('memo:key', fetchFn, 60)).toEqual({ computed: 42 });
    expect(await cacheManager.getOrSet('memo:key', fetchFn, 60)).toEqual({ computed: 42 });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('matches glob patterns safely without regex injection and deletes matching keys', async () => {
    expect(cacheManager.matchPattern('user:1:profile', 'user:*:profile')).toBe(true);
    expect(cacheManager.matchPattern('user.1.profile', 'user:*:profile')).toBe(false);
    expect(cacheManager.matchPattern('a+b', 'a+b')).toBe(true);

    await cacheManager.set('user:1:profile', { id: 1 }, 60);
    await cacheManager.set('user:2:profile', { id: 2 }, 60);
    await cacheManager.set('job:1', { id: 99 }, 60);

    await cacheManager.deletePattern('user:*:profile');
    expect(await cacheManager.get('user:1:profile')).toBeNull();
    expect(await cacheManager.get('user:2:profile')).toBeNull();
    expect(await cacheManager.get('job:1')).toEqual({ id: 99 });
  });

  it('reports configured maxSize in getStats()', async () => {
    await cacheManager.set('stat:a', 1, 60);
    const stats = await cacheManager.getStats();
    expect(stats.memoryCache.size).toBe(1);
    expect(stats.memoryCache.maxSize).toBe(cacheManager.config.maxMemoryCacheSize);
    expect(stats.memoryCache.maxSize).toBeGreaterThan(0);
    expect(stats.redis.connected).toBe(false);
  });

  it('generates consistent CacheKeys and CacheTTL constants', () => {
    expect(CacheKeys.user('u1')).toBe('user:u1');
    expect(CacheKeys.userProfile('u1')).toBe('user:u1:profile');
    expect(CacheKeys.problem('p1')).toBe('problem:p1');
    expect(CacheKeys.llmProblem('dsa', 'hard')).toBe('llm:problem:dsa:hard:generic');
    expect(CacheTTL.SHORT).toBe(300);
    expect(CacheTTL.MEDIUM).toBe(1800);
    expect(CacheTTL.LONG).toBe(3600);
    expect(CacheTTL.VERY_LONG).toBe(86400);
  });
});
