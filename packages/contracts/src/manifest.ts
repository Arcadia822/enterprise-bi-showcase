import type { BitableDataSourceMode } from './bitable.ts';
import type { UiPermissionsSummary } from './cerbos.ts';
import type { ObjectStorageDriver } from './control-plane.ts';

export interface SliceManifestItem {
  readonly name: string;
  readonly wave: 1 | 2;
  readonly rowCount: number;
  readonly byteSize: number;
  readonly sha256: string;
  readonly url: string;
  readonly format: 'parquet' | 'json';
  readonly authzLayer?: 'layer1_summary' | 'layer2_row';
  readonly expiresAt?: string;
  readonly warmupTier?: 1 | 2 | 3;
  readonly edgeCacheable?: boolean;
}

export interface TaxonomyManifestRef {
  readonly path: string;
  readonly byteSize: number;
  readonly sha256: string;
}

export interface TaxonomyOptionItem {
  readonly key: string;
  readonly code: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly group?: string;
  readonly count?: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface TaxonomyDepartmentItem {
  readonly key: string;
  readonly code: string;
  readonly canonicalId?: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly canonicalLabelZh?: string;
  readonly kind: string;
  readonly level?: number;
  readonly parentDeptKey?: string | null;
  readonly parentDeptId?: string | null;
  readonly l1DeptId?: string | null;
  readonly l1DeptName?: string | null;
  readonly parentOrgZh?: string;
  readonly parentOrgEn?: string;
  readonly aliases?: readonly string[];
  readonly recordCount?: number;
}

export interface TaxonomySliceAlternate {
  readonly path: string;
  readonly byteSize: number;
  readonly sha256: string;
}

export interface TaxonomySliceDescriptor {
  readonly name: string;
  readonly path: string;
  readonly format: 'parquet' | 'json';
  readonly rowCount: number;
  readonly byteSize: number;
  readonly sha256: string;
  readonly alternates?: Readonly<Record<string, TaxonomySliceAlternate>>;
}

export interface DatasetTaxonomyTemporalRange {
  readonly availableMonths: readonly string[];
  readonly availableDates: readonly string[];
  readonly earliestMonth: string | null;
  readonly latestMonth: string | null;
  readonly earliestBizDate: string | null;
  readonly latestBizDate: string | null;
}

export interface DatasetTaxonomyManifest {
  readonly schemaVersion: 1;
  readonly domainId: string;
  readonly dataVersion: string;
  readonly generatedAt: string;
  readonly isDemoData: boolean;
  readonly sourceMode?: BitableDataSourceMode;
  readonly storageBackend?: ObjectStorageDriver;
  readonly departments: readonly TaxonomyDepartmentItem[];
  readonly enums: Readonly<Record<string, readonly TaxonomyOptionItem[]>>;
  readonly accounts?: readonly TaxonomyOptionItem[];
  readonly temporal: DatasetTaxonomyTemporalRange;
  readonly slices: readonly TaxonomySliceDescriptor[];
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface DatasetManifestResponse {
  readonly domainId: string;
  readonly dataVersion: string;
  readonly permHash: string;
  readonly generatedAt: string;
  readonly slices: readonly SliceManifestItem[];
  readonly uiPermissions?: UiPermissionsSummary;
  readonly securityEpoch?: number;
  readonly policyRevision?: number;
  readonly storageBackend?: ObjectStorageDriver;
  readonly isDemoData?: boolean;
  readonly sourceMode?: BitableDataSourceMode;
  readonly taxonomyUrl?: string;
  readonly taxonomySha256?: string;
}
