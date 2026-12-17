export interface QueryRunOptions {
  /** Independent request lane / channel key. Concurrent runs on different channels never cancel each other. */
  readonly channel?: string;
}

export interface QueryRunResult<TResult> {
  readonly stale: boolean;
  readonly generation: number;
  readonly value: TResult | null;
}

interface CacheEntry<TResult> {
  readonly channelKey: string;
  readonly value: TResult;
}

const DEFAULT_CHANNEL_KEY = 'default';

function normalizeChannelKey(channel?: string): string {
  if (typeof channel === 'string') {
    const trimmed = channel.trim();
    if (trimmed.length > 0) {
      return `ch:${trimmed}`;
    }
  }
  return DEFAULT_CHANNEL_KEY;
}

function buildInternalCacheKey(channelKey: string, cacheKey: string): string {
  return `${channelKey.length}:${channelKey}:${cacheKey}`;
}

export class QueryCoordinator<TResult = unknown> {
  private globalEpoch = 0;
  private readonly maxCacheEntries: number;
  private readonly maxTrackedChannels: number;
  private readonly channelGenerations = new Map<string, number>([[DEFAULT_CHANNEL_KEY, 0]]);
  private readonly channelInFlight = new Map<string, number>();
  private readonly cache = new Map<string, CacheEntry<TResult>>();

  constructor(maxCacheEntries = 64) {
    this.maxCacheEntries = Math.max(1, maxCacheEntries);
    this.maxTrackedChannels = Math.max(256, this.maxCacheEntries * 4);
  }

  currentGeneration(channel?: string): number {
    const channelKey = normalizeChannelKey(channel);
    return this.channelGenerations.get(channelKey) ?? 0;
  }

  invalidate(channel?: string): number {
    if (channel !== undefined) {
      const channelKey = normalizeChannelKey(channel);
      const next = (this.channelGenerations.get(channelKey) ?? 0) + 1;
      this.touchChannelGeneration(channelKey, next);
      for (const [internalKey, entry] of this.cache.entries()) {
        if (entry.channelKey === channelKey) {
          this.cache.delete(internalKey);
        }
      }
      return next;
    }

    this.globalEpoch += 1;
    this.cache.clear();
    let defaultNext = 1;
    for (const [chKey, gen] of Array.from(this.channelGenerations.entries())) {
      const next = gen + 1;
      this.channelGenerations.set(chKey, next);
      if (chKey === DEFAULT_CHANNEL_KEY) {
        defaultNext = next;
      }
    }
    return defaultNext;
  }

  async run(
    cacheKey: string,
    executor: () => Promise<TResult>,
    options?: QueryRunOptions,
  ): Promise<QueryRunResult<TResult>> {
    const channelKey = normalizeChannelKey(options?.channel);
    const epoch = this.globalEpoch;
    const token = (this.channelGenerations.get(channelKey) ?? 0) + 1;
    this.touchChannelGeneration(channelKey, token);

    const internalKey = buildInternalCacheKey(channelKey, cacheKey);
    const cached = this.cache.get(internalKey);
    if (cached !== undefined) {
      this.cache.delete(internalKey);
      this.cache.set(internalKey, cached);
      return { stale: false, generation: token, value: cached.value };
    }

    this.channelInFlight.set(channelKey, (this.channelInFlight.get(channelKey) ?? 0) + 1);
    let value: TResult;
    let isStale = false;
    try {
      value = await executor();
      isStale = epoch !== this.globalEpoch || token !== this.channelGenerations.get(channelKey);
    } finally {
      const remaining = (this.channelInFlight.get(channelKey) ?? 1) - 1;
      if (remaining <= 0) {
        this.channelInFlight.delete(channelKey);
        this.pruneIdleChannelsIfNeeded();
      } else {
        this.channelInFlight.set(channelKey, remaining);
      }
    }

    if (isStale) {
      return { stale: true, generation: token, value: null };
    }

    this.cache.delete(internalKey);
    if (this.cache.size >= this.maxCacheEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(internalKey, { channelKey, value });
    return { stale: false, generation: token, value };
  }

  private touchChannelGeneration(channelKey: string, generation: number): void {
    this.channelGenerations.delete(channelKey);
    this.channelGenerations.set(channelKey, generation);
    this.pruneIdleChannelsIfNeeded();
  }

  private pruneIdleChannelsIfNeeded(): void {
    if (this.channelGenerations.size <= this.maxTrackedChannels) {
      return;
    }
    for (const chKey of this.channelGenerations.keys()) {
      if (this.channelGenerations.size <= this.maxTrackedChannels) {
        break;
      }
      if (chKey === DEFAULT_CHANNEL_KEY) {
        continue;
      }
      if ((this.channelInFlight.get(chKey) ?? 0) > 0) {
        continue;
      }
      this.channelGenerations.delete(chKey);
    }
  }
}
