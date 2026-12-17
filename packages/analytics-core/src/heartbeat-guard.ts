import type { HeartbeatResponse } from '@local-bi/contracts';

export interface PurgeHandler {
  (): void | Promise<void>;
}

export interface HeartbeatGuardInitialSeed {
  readonly securityEpoch?: number | null;
  readonly permHash?: string | null;
}

export class HeartbeatGuard {
  private lastEpoch: number | null;
  private lastPermHash: string | null;
  private readonly onPurge: PurgeHandler;

  constructor(onPurge: PurgeHandler, initial?: HeartbeatGuardInitialSeed) {
    this.onPurge = onPurge;
    this.lastEpoch =
      typeof initial?.securityEpoch === 'number' && Number.isFinite(initial.securityEpoch)
        ? initial.securityEpoch
        : null;
    this.lastPermHash = initial?.permHash ?? null;
  }

  async evaluate(response: HeartbeatResponse): Promise<'ok' | 'purged'> {
    const mustPurge =
      !response.ok ||
      response.status !== 'active' ||
      response.action === 'PURGE_LOCAL_CACHE' ||
      (this.lastEpoch !== null && response.securityEpoch !== this.lastEpoch) ||
      (this.lastPermHash !== null && response.permHash !== this.lastPermHash);

    if (mustPurge) {
      await this.onPurge();
      this.lastEpoch = response.securityEpoch;
      this.lastPermHash = response.permHash;
      return 'purged';
    }

    this.lastEpoch = response.securityEpoch;
    this.lastPermHash = response.permHash;
    return 'ok';
  }

  syncPolicyRevision(permHash: string): void {
    this.lastPermHash = permHash;
  }
}
