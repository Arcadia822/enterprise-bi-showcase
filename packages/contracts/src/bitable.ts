export const SUPPORTED_BITABLE_FIELD_TYPES = [1, 2, 3, 4, 5, 7, 11, 17, 18, 19, 20] as const;

export type BitableFieldType = (typeof SUPPORTED_BITABLE_FIELD_TYPES)[number];

export type EtlFieldContractLevel = 'CRITICAL' | 'OPTIONAL';

export type BitableDataSourceMode = 'local-demo' | 'feishu-bitable';

export interface FieldBindingContract {
  readonly tableId: string;
  readonly tableSlug?: string;
  readonly appToken?: string;
  readonly fieldId: string;
  readonly fieldName: string;
  readonly fieldType: BitableFieldType;
  readonly etlContract: EtlFieldContractLevel;
  readonly canonicalColumn: string;
  readonly compatibleFieldTypes?: readonly BitableFieldType[];
}

export interface LiveBitableFieldMeta {
  readonly field_id?: string;
  readonly id?: string;
  readonly field_name?: string;
  readonly name?: string;
  readonly type?: number;
  readonly field_type?: number;
}

export type BindingWarningCode =
  | 'field_name_changed'
  | 'optional_field_missing'
  | 'field_type_compatible_drift'
  | 'optional_field_type_drift'
  | 'field_type_missing_in_metadata';

export type BindingViolationCode =
  | 'invalid_registry_config'
  | 'table_metadata_missing'
  | 'critical_field_missing'
  | 'critical_field_type_missing'
  | 'critical_field_type_mismatch';

export interface BindingWarning {
  readonly code: BindingWarningCode;
  readonly tableId: string;
  readonly fieldId: string;
  readonly canonicalColumn: string;
  readonly detail: string;
}

export interface BindingViolation {
  readonly code: BindingViolationCode;
  readonly tableId: string;
  readonly fieldId: string;
  readonly canonicalColumn: string;
  readonly detail: string;
}

export interface BindingValidationReport {
  readonly tableId: string;
  readonly passed: boolean;
  readonly warnings: readonly BindingWarning[];
  readonly violations: readonly BindingViolation[];
  readonly resolvedColumns: Readonly<Record<string, string>>;
  readonly liveFieldNames: Readonly<Record<string, string>>;
  readonly liveFieldTypes: Readonly<Record<string, number>>;
  readonly projectedAliases: Readonly<Record<string, string>>;
}

export interface SchemaValidationSummary {
  readonly passed: boolean;
  readonly tableReports: Readonly<Record<string, BindingValidationReport>>;
  readonly warnings: readonly BindingWarning[];
  readonly violations: readonly BindingViolation[];
  readonly checkedTables: number;
  readonly checkedBindings: number;
}

export interface DomainBitableTableDescriptor {
  readonly tableSlug: string;
  readonly tableName: string;
  readonly tableId: string;
  readonly syncMode: string;
}

export interface DomainBitableBindingsManifest {
  readonly domainId: string;
  readonly defaultAppToken: string;
  readonly tables: readonly DomainBitableTableDescriptor[];
  readonly bindings: readonly FieldBindingContract[];
}
