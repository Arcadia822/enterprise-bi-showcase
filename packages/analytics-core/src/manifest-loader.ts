import type { DatasetManifestResponse, SliceManifestItem } from '@local-bi/contracts';

export interface PlannedSliceWaves {
  readonly dataVersion: string;
  readonly permHash: string;
  readonly wave1: readonly SliceManifestItem[];
  readonly wave2: readonly SliceManifestItem[];
}

export interface PlanSliceLoadWavesOptions {
  readonly prioritySliceNames?: readonly string[];
}

export function planSliceLoadWaves(
  manifest: DatasetManifestResponse,
  options?: PlanSliceLoadWavesOptions,
): PlannedSliceWaves {
  const priorityNames = options?.prioritySliceNames;
  if (priorityNames && priorityNames.length > 0) {
    const byName = new Map<string, SliceManifestItem>();
    for (const slice of manifest.slices) {
      if (!byName.has(slice.name)) {
        byName.set(slice.name, slice);
      }
    }

    const wave1: SliceManifestItem[] = [];
    const promoted = new Set<string>();
    for (const name of priorityNames) {
      if (promoted.has(name)) {
        continue;
      }
      const match = byName.get(name);
      if (match) {
        promoted.add(name);
        wave1.push(match);
      }
    }

    if (wave1.length > 0) {
      const wave2Core: SliceManifestItem[] = [];
      const wave2Detail: SliceManifestItem[] = [];
      for (const slice of manifest.slices) {
        if (promoted.has(slice.name)) {
          continue;
        }
        if (slice.wave === 1) {
          wave2Core.push(slice);
        } else {
          wave2Detail.push(slice);
        }
      }
      return {
        dataVersion: manifest.dataVersion,
        permHash: manifest.permHash,
        wave1,
        wave2: [...wave2Core, ...wave2Detail],
      };
    }
  }

  const wave1: SliceManifestItem[] = [];
  const wave2: SliceManifestItem[] = [];

  for (const slice of manifest.slices) {
    if (slice.wave === 1) {
      wave1.push(slice);
    } else {
      wave2.push(slice);
    }
  }

  return {
    dataVersion: manifest.dataVersion,
    permHash: manifest.permHash,
    wave1,
    wave2,
  };
}
