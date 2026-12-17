import { useMemo, useRef, useState } from 'react';
import { ListFilter, Plus, Trash2, User } from 'lucide-react';
import {
  DEFAULT_DATA_SOURCE_ACTIONS,
  ORG_TREE_MATCH_MODES,
  type DataSourceAction,
  type DataSourceConditionGroupV3,
  type DataSourcePolicyV3,
  type DataSourceRecordScopeKindV3,
  type DataSourceRecordScopeV3,
  type DataSourceRelatedToMeCombinatorV3,
  type DataSourceRelatedToMeTargetV3,
  type DataSourceRule,
  type DomainPermissionDataSourceFieldMeta,
  type DomainPermissionDataSourceMeta,
  type DomainPermissionsCatalog,
  type OrgDirectorySnapshot,
  type OrgTreeMatchMode,
} from '@local-bi/contracts';
import { Badge } from '@local-bi/ui-kit/arc/badge/badge.tsx';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { Checkbox } from '@local-bi/ui-kit/arc/checkbox/checkbox.tsx';
import { IconButton } from '@local-bi/ui-kit/arc/icon-button';
import {
  MasterDetailItem,
  MasterDetailLayout,
} from '@local-bi/ui-kit/arc/master-detail-layout';
import SegmentedControl from '@local-bi/ui-kit/arc/segmented-control/segmented-control.tsx';
import { Select } from '@local-bi/ui-kit/arc/select/select.tsx';
import { Switch } from '@local-bi/ui-kit/arc/switch/switch.tsx';
import { usePermissionsI18n } from './permissions-i18n.tsx';
import { DataSourceV3ConditionBuilder } from './DataSourceV3ConditionBuilder.tsx';
import {
  FALLBACK_DS_EXPRESSION_FIELDS,
  convertDataSourceRuleToPolicyV3,
  formatDataSourceRecordScopeSummary,
  type UnifiedPermissionMember,
} from './policy-rules-utils.ts';
import {
  createDefaultRelatedToMeTargets,
  createDefaultV3ConditionGroup,
} from './rule-studio-utils.ts';
import styles from './RuleDataSourcesStudioTab.module.css';

export interface RuleDataSourcesStudioTabProps {
  readonly catalog: DomainPermissionsCatalog;
  readonly dataSourcePolicies: Readonly<Record<string, DataSourceRule>>;
  readonly members?: readonly UnifiedPermissionMember[];
  readonly orgSnapshot?: OrgDirectorySnapshot | null;
  readonly foldSameLabelParentChild?: boolean;
  readonly onChange: (
    nextOrUpdater:
      | Record<string, DataSourceRule>
      | ((prev: Record<string, DataSourceRule>) => Record<string, DataSourceRule>),
  ) => void;
}

const SCOPE_ORDER: readonly DataSourceRecordScopeKindV3[] = [
  'all',
  'related_to_me',
  'conditions',
];

function resolveDefaultEnabledActions(
  ds: DomainPermissionDataSourceMeta,
  catalog: DomainPermissionsCatalog,
): DataSourceAction[] {
  if (ds.supportedActions && ds.supportedActions.length > 0) {
    return ds.supportedActions.includes('read') ? ['read'] : [ds.supportedActions[0]!];
  }
  if (catalog.defaultDataSourceActions && catalog.defaultDataSourceActions.length > 0) {
    return [...catalog.defaultDataSourceActions];
  }
  return [...DEFAULT_DATA_SOURCE_ACTIONS];
}

function getRelatedToMeFields(
  ds: DomainPermissionDataSourceMeta,
): readonly DomainPermissionDataSourceFieldMeta[] {
  const fields =
    ds.fields && ds.fields.length > 0 ? ds.fields : FALLBACK_DS_EXPRESSION_FIELDS;
  return fields.filter((f) => f.type === 'user_id' || f.type === 'org_hierarchy');
}

function resolveAllowedOrgTreeModes(
  field: DomainPermissionDataSourceFieldMeta | undefined,
): readonly OrgTreeMatchMode[] {
  if (field?.supportedOrgTreeModes && field.supportedOrgTreeModes.length > 0) {
    return field.supportedOrgTreeModes;
  }
  return ORG_TREE_MATCH_MODES;
}

function buildTargetForField(
  field: DomainPermissionDataSourceFieldMeta,
  preferredOrgTreeMode: OrgTreeMatchMode = 'self_and_descendants',
): DataSourceRelatedToMeTargetV3 {
  if (field.type === 'user_id') {
    return { kind: 'user_field', field: field.key };
  }
  const allowedModes = resolveAllowedOrgTreeModes(field);
  const effectiveMode = allowedModes.includes(preferredOrgTreeMode)
    ? preferredOrgTreeMode
    : allowedModes[0]!;
  return {
    kind: 'org_field',
    field: field.key,
    orgTreeMode: effectiveMode,
  };
}

export function RuleDataSourcesStudioTab({
  catalog,
  dataSourcePolicies,
  members = [],
  orgSnapshot = null,
  foldSameLabelParentChild,
  onChange,
}: RuleDataSourcesStudioTabProps) {
  const { locale, copy } = usePermissionsI18n();
  const isZh = locale === 'zh';
  const td = copy.ruleStudio.dataSources;
  const sim = copy.simulator;
  const eb = copy.dataSources.expressionBuilder;

  const normalizedByKey = useMemo(() => {
    const map = new Map<string, DataSourcePolicyV3>();
    for (const ds of catalog.dataSources) {
      map.set(ds.key, convertDataSourceRuleToPolicyV3(dataSourcePolicies[ds.key], ds, catalog));
    }
    return map;
  }, [catalog, dataSourcePolicies]);

  const defaultFocusedKey = useMemo(() => {
    const firstEnabled = catalog.dataSources.find(
      (ds) => normalizedByKey.get(ds.key)?.enabled,
    );
    return firstEnabled?.key ?? catalog.dataSources[0]?.key ?? '';
  }, [catalog.dataSources, normalizedByKey]);

  const [focusedDsKey, setFocusedDsKey] = useState<string>(defaultFocusedKey);

  const rememberedScopeRef = useRef<
    Record<
      string,
      {
        recordScope?: DataSourceRecordScopeV3;
        relatedTargets?: readonly DataSourceRelatedToMeTargetV3[];
        relatedCombinator?: DataSourceRelatedToMeCombinatorV3;
        conditionGroup?: DataSourceConditionGroupV3;
      }
    >
  >({});

  const focusedDs =
    catalog.dataSources.find((ds) => ds.key === focusedDsKey) ??
    catalog.dataSources[0] ??
    null;

  const enabledCount = useMemo(
    () =>
      catalog.dataSources.filter((ds) => normalizedByKey.get(ds.key)?.enabled).length,
    [catalog.dataSources, normalizedByKey],
  );

  const updatePolicy = (
    ds: DomainPermissionDataSourceMeta,
    updater: (prev: DataSourcePolicyV3) => DataSourcePolicyV3,
  ) => {
    onChange((prevPolicies) => {
      const current = convertDataSourceRuleToPolicyV3(prevPolicies[ds.key], ds, catalog);
      const cache = (rememberedScopeRef.current[ds.key] ??= {});
      if (current.enabled) {
        cache.recordScope = current.recordScope;
        if (current.recordScope.kind === 'related_to_me' && current.recordScope.targets.length > 0) {
          cache.relatedTargets = current.recordScope.targets;
          cache.relatedCombinator =
            current.recordScope.targets.length >= 2 ? current.recordScope.combinator : undefined;
        } else if (current.recordScope.kind === 'conditions') {
          cache.conditionGroup = current.recordScope.conditionGroup;
        }
      }
      const next = updater(current);
      if (next.enabled) {
        cache.recordScope = next.recordScope;
        if (next.recordScope.kind === 'related_to_me' && next.recordScope.targets.length > 0) {
          cache.relatedTargets = next.recordScope.targets;
          cache.relatedCombinator =
            next.recordScope.targets.length >= 2 ? next.recordScope.combinator : undefined;
        } else if (next.recordScope.kind === 'conditions') {
          cache.conditionGroup = next.recordScope.conditionGroup;
        }
      }
      return {
        ...prevPolicies,
        [ds.key]: next,
      };
    });
  };

  const handleToggleAccess = (ds: DomainPermissionDataSourceMeta, nextEnabled: boolean) => {
    updatePolicy(ds, (prev) => {
      if (!nextEnabled) {
        return {
          ...prev,
          enabled: false,
          actions: [],
          recordScope: { kind: 'all' },
        };
      }
      const remembered = rememberedScopeRef.current[ds.key]?.recordScope;
      const preservedScope = remembered ?? prev.recordScope ?? { kind: 'all' };
      const nextActions =
        prev.actions.length > 0 ? [...prev.actions] : resolveDefaultEnabledActions(ds, catalog);
      return {
        ...prev,
        enabled: true,
        actions: nextActions,
        recordScope: preservedScope,
      };
    });
  };

  const handleToggleExtraAction = (
    ds: DomainPermissionDataSourceMeta,
    action: DataSourceAction,
    checked: boolean,
  ) => {
    updatePolicy(ds, (prev) => {
      const supported =
        ds.supportedActions ?? catalog.capabilities?.supportedActions ?? ['read'];
      const nextSet = new Set<DataSourceAction>(
        prev.actions.length > 0 ? prev.actions : resolveDefaultEnabledActions(ds, catalog),
      );
      if (supported.includes('read')) {
        nextSet.add('read');
      }
      if (checked) {
        nextSet.add(action);
      } else {
        nextSet.delete(action);
      }
      return {
        ...prev,
        enabled: true,
        actions: Array.from(nextSet),
      };
    });
  };

  const handleScopeKindChange = (
    ds: DomainPermissionDataSourceMeta,
    nextKind: DataSourceRecordScopeKindV3,
  ) => {
    if (nextKind === 'related_to_me' && getRelatedToMeFields(ds).length === 0) {
      return;
    }
    updatePolicy(ds, (prev) => {
      if (prev.recordScope.kind === nextKind) return prev;
      const cache = rememberedScopeRef.current[ds.key];
      if (nextKind === 'all') {
        return {
          ...prev,
          recordScope: { kind: 'all' },
        };
      }
      if (nextKind === 'related_to_me') {
        const targets =
          cache?.relatedTargets && cache.relatedTargets.length > 0
            ? [...cache.relatedTargets]
            : createDefaultRelatedToMeTargets(ds);
        const combinator = cache?.relatedCombinator;
        return {
          ...prev,
          recordScope: {
            kind: 'related_to_me',
            ...(combinator !== undefined ? { combinator } : {}),
            targets,
          },
        };
      }
      const conditionGroup = cache?.conditionGroup ?? createDefaultV3ConditionGroup(ds);
      return {
        ...prev,
        recordScope: {
          kind: 'conditions',
          conditionGroup,
        },
      };
    });
  };

  const formatExtraActionLabel = (action: DataSourceAction): string => {
    switch (action) {
      case 'create':
        return td.actionCreate;
      case 'update':
        return td.actionUpdate;
      case 'delete':
        return td.actionDelete;
      default:
        return action;
    }
  };

  const focusedPolicy = focusedDs
    ? (normalizedByKey.get(focusedDs.key) ??
      convertDataSourceRuleToPolicyV3(undefined, focusedDs, catalog))
    : null;
  const focusedLabel = focusedDs ? (isZh ? focusedDs.label.zh : focusedDs.label.en) : '';

  const extraActions = useMemo(() => {
    if (!focusedDs) return [];
    const supported =
      focusedDs.supportedActions ?? catalog.capabilities?.supportedActions ?? ['read'];
    return supported.filter((a) => a !== 'read');
  }, [catalog.capabilities?.supportedActions, focusedDs]);

  const showActionsSlot =
    Boolean(focusedDs) && !catalog.capabilities?.readOnly && extraActions.length > 0;

  const relatedFields = useMemo(
    () => (focusedDs ? getRelatedToMeFields(focusedDs) : []),
    [focusedDs],
  );

  const relatedFieldOptions = useMemo(
    () =>
      relatedFields.map((f) => ({
        value: f.key,
        label: isZh ? f.label.zh : f.label.en,
      })),
    [isZh, relatedFields],
  );

  const availableScopeOrder = useMemo(
    () =>
      relatedFields.length > 0
        ? SCOPE_ORDER
        : SCOPE_ORDER.filter((k) => k !== 'related_to_me'),
    [relatedFields.length],
  );

  return (
    <MasterDetailLayout
      variant="flush"
      listWidth="compact"
      className={styles.root}
      testId="rule-datasources-studio"
      listPaneTestId="rule-datasources-list"
      detailTestId="rule-datasource-detail-panel"
      detailViewportClassName={styles.detailViewport}
      listHeader={
        <div className={styles.listHeader}>
          <span className={styles.listHeaderTitle}>
            {copy.ruleStudio.tabs.dataSources}
          </span>
          <span className={styles.listHeaderCount}>
            {`${enabledCount}/${catalog.dataSources.length}`}
          </span>
        </div>
      }
      list={
        <>
          {catalog.dataSources.map((ds) => {
            const policy =
              normalizedByKey.get(ds.key) ??
              convertDataSourceRuleToPolicyV3(undefined, ds, catalog);
            const isFocused = focusedDs?.key === ds.key;
            const dsLabel = isZh ? ds.label.zh : ds.label.en;
            const scopeSummary = policy.enabled
              ? formatDataSourceRecordScopeSummary(policy, ds, catalog, isZh)
              : null;

            return (
              <div
                key={ds.key}
                className={styles.dsListItem}
                data-testid={`ds-list-item-${ds.key}`}
                data-active={isFocused ? 'true' : undefined}
                data-selected={isFocused ? 'true' : undefined}
                data-enabled={policy.enabled ? 'true' : 'false'}
              >
                <MasterDetailItem
                  align="center"
                  selected={isFocused}
                  className={styles.dsFocusItem}
                  data-testid={`ds-focus-${ds.key}`}
                  onClick={() => setFocusedDsKey(ds.key)}
                >
                  <span className={styles.dsFocusCopy}>
                    <span className={styles.dsFocusLabel}>{dsLabel}</span>
                    {scopeSummary && <span className={styles.dsFocusScope}>{scopeSummary}</span>}
                  </span>
                </MasterDetailItem>

                <div
                  className={styles.switchStop}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Switch
                    data-testid={`ds-access-switch-${ds.key}`}
                    aria-label={`${dsLabel} ${td.accessLabel}`}
                    checked={policy.enabled}
                    onCheckedChange={(checked) => handleToggleAccess(ds, checked)}
                  />
                </div>
              </div>
            );
          })}
        </>
      }
      detail={
        focusedDs && focusedPolicy ? (
          <>
            <header className={styles.rightHeader}>
              <div className={styles.rightHeaderIdentity}>
                <h4 className={styles.focusedTitle}>{focusedLabel}</h4>
                <Badge size="sm" tone={focusedPolicy.enabled ? 'success' : 'neutral'}>
                  {focusedPolicy.enabled ? sim.dsAllowedBadge : sim.dsDeniedBadge}
                </Badge>
              </div>

              <Switch
                data-testid={`ds-detail-access-switch-${focusedDs.key}`}
                label={td.accessLabel}
                checked={focusedPolicy.enabled}
                onCheckedChange={(checked) => handleToggleAccess(focusedDs, checked)}
              />
            </header>

            {!focusedPolicy.enabled ? (
              <div
                className={styles.disabledPromptBox}
                data-testid={`ds-disabled-prompt-${focusedDs.key}`}
              >
                <p className={styles.disabledPromptText}>{td.disabledPrompt}</p>
                <Button
                  variant="primary"
                  size="sm"
                  data-testid={`enable-ds-btn-${focusedDs.key}`}
                  onClick={() => handleToggleAccess(focusedDs, true)}
                >
                  {td.enableAccessBtn}
                </Button>
              </div>
            ) : (
              <div
                className={styles.recordPermsCard}
                data-testid={`ds-record-perms-${focusedDs.key}`}
              >
                <div className={styles.recordPermsHeader}>
                  <div className={styles.recordPermsHeaderLeft}>
                    <ListFilter size={15} strokeWidth={1.85} aria-hidden="true" />
                    <span className={styles.recordPermsTitle}>
                      {td.recordPermissionsTitle}
                    </span>
                  </div>
                  <span className={styles.recordPermsSummary}>
                    {formatDataSourceRecordScopeSummary(
                      focusedPolicy,
                      focusedDs,
                      catalog,
                      isZh,
                    )}
                  </span>
                </div>

                <div className={styles.recordPermsBody}>
                  {showActionsSlot && (
                    <div
                      className={styles.sectionBlock}
                      data-testid={`ds-actions-slot-${focusedDs.key}`}
                    >
                      <span className={styles.sectionLabel}>{td.recordActionsTitle}</span>
                      <div className={styles.actionsCheckboxRow}>
                        {extraActions.map((action) => (
                          <Checkbox
                            key={action}
                            data-testid={`ds-action-check-${focusedDs.key}-${action}`}
                            label={formatExtraActionLabel(action)}
                            checked={focusedPolicy.actions.includes(action)}
                            onCheckedChange={(checked) =>
                              handleToggleExtraAction(focusedDs, action, checked === true)
                            }
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  <div className={styles.sectionBlock}>
                    <span className={styles.sectionLabel}>{td.recordScopeTitle}</span>

                    <div
                      className={styles.radioGroup}
                      role="radiogroup"
                      aria-label={td.recordScopeTitle}
                      data-testid={`ds-scope-radiogroup-${focusedDs.key}`}
                      data-value={focusedPolicy.recordScope.kind}
                      onKeyDown={(e) => {
                        const curIdx = availableScopeOrder.indexOf(focusedPolicy.recordScope.kind);
                        const safeIdx = curIdx >= 0 ? curIdx : 0;
                        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                          e.preventDefault();
                          handleScopeKindChange(
                            focusedDs,
                            availableScopeOrder[(safeIdx + 1) % availableScopeOrder.length]!,
                          );
                        } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                          e.preventDefault();
                          handleScopeKindChange(
                            focusedDs,
                            availableScopeOrder[
                              (safeIdx - 1 + availableScopeOrder.length) %
                                availableScopeOrder.length
                            ]!,
                          );
                        }
                      }}
                    >
                      <div className={styles.radioOptionBlock}>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={focusedPolicy.recordScope.kind === 'all'}
                          className={styles.radioBtn}
                          data-testid={`ds-scope-radio-${focusedDs.key}-all`}
                          onClick={() => handleScopeKindChange(focusedDs, 'all')}
                        >
                          <span className={styles.radioRing} aria-hidden="true" />
                          <span>{td.scopeAll}</span>
                        </button>
                      </div>

                      <div className={styles.radioOptionBlock}>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={focusedPolicy.recordScope.kind === 'related_to_me'}
                          disabled={relatedFields.length === 0}
                          aria-disabled={relatedFields.length === 0 ? 'true' : undefined}
                          className={styles.radioBtn}
                          data-testid={`ds-scope-radio-${focusedDs.key}-related_to_me`}
                          onClick={() => handleScopeKindChange(focusedDs, 'related_to_me')}
                        >
                          <span className={styles.radioRing} aria-hidden="true" />
                          <span>{td.scopeRelatedToMe}</span>
                        </button>

                        {focusedPolicy.recordScope.kind === 'related_to_me' && (
                          <div className={styles.scopeSubPanel}>
                            <div
                              className={styles.relatedPanel}
                              data-testid={`ds-related-to-me-panel-${focusedDs.key}`}
                            >
                              {(() => {
                                const relatedScope = focusedPolicy.recordScope;
                                const targets = relatedScope.targets;
                                const activeCombinator: DataSourceRelatedToMeCombinatorV3 =
                                  relatedScope.combinator === 'and' ? 'and' : 'or';
                                const usedFieldKeys = new Set(targets.map((item) => item.field));
                                const remainingFields = relatedFields.filter(
                                  (f) => !usedFieldKeys.has(f.key),
                                );

                                const buildNextRelatedScope = (
                                  nextTargets: readonly DataSourceRelatedToMeTargetV3[],
                                  nextCombinator?: DataSourceRelatedToMeCombinatorV3,
                                ): DataSourceRecordScopeV3 => {
                                  const resolvedCombinator =
                                    nextTargets.length >= 2
                                      ? (nextCombinator ?? relatedScope.combinator ?? 'or')
                                      : undefined;
                                  return {
                                    kind: 'related_to_me',
                                    ...(resolvedCombinator !== undefined
                                      ? { combinator: resolvedCombinator }
                                      : {}),
                                    targets: nextTargets,
                                  };
                                };

                                return (
                                  <>
                                    {targets.length >= 2 && (
                                      <div
                                        className={styles.relatedCombinatorBar}
                                        data-testid={`ds-related-combinator-bar-${focusedDs.key}`}
                                      >
                                        <span className={styles.relatedCombinatorPrefix}>
                                          {td.relatedMatchPrefix}
                                        </span>
                                        <SegmentedControl
                                          label={td.relatedMatchPrefix}
                                          testId={`ds-related-combinator-${focusedDs.key}`}
                                          value={activeCombinator}
                                          onValueChange={(next) => {
                                            const nextCombinator: DataSourceRelatedToMeCombinatorV3 =
                                              next === 'and' ? 'and' : 'or';
                                            updatePolicy(focusedDs, (prev) => ({
                                              ...prev,
                                              recordScope: buildNextRelatedScope(
                                                targets,
                                                nextCombinator,
                                              ),
                                            }));
                                          }}
                                          options={[
                                            {
                                              value: 'or',
                                              label: td.relatedCombinatorOr,
                                              testId: `ds-related-combinator-${focusedDs.key}-or`,
                                            },
                                            {
                                              value: 'and',
                                              label: td.relatedCombinatorAnd,
                                              testId: `ds-related-combinator-${focusedDs.key}-and`,
                                            },
                                          ]}
                                        />
                                      </div>
                                    )}

                                    {targets.map((target, idx) => {
                                      const fieldMeta =
                                        relatedFields.find(
                                          (f) =>
                                            f.key === target.field ||
                                            Boolean(f.legacyKeys?.includes(target.field)),
                                        ) ?? relatedFields[0];
                                      const isUserField =
                                        target.kind === 'user_field' ||
                                        fieldMeta?.type === 'user_id';
                                      const allowedOrgModes = resolveAllowedOrgTreeModes(fieldMeta);
                                      const rowOrgModeOptions = allowedOrgModes.map((m) => ({
                                        value: m,
                                        label: td.orgTreeModes[m],
                                      }));
                                      const rawOrgMode: OrgTreeMatchMode =
                                        target.kind === 'org_field'
                                          ? target.orgTreeMode
                                          : allowedOrgModes[0]!;
                                      const currentOrgMode: OrgTreeMatchMode =
                                        allowedOrgModes.includes(rawOrgMode)
                                          ? rawOrgMode
                                          : allowedOrgModes[0]!;

                                      return (
                                        <div
                                          key={`${focusedDs.key}-rel-${idx}`}
                                          className={styles.relatedTargetRow}
                                          data-testid={`ds-related-target-${focusedDs.key}-${idx}`}
                                        >
                                          <div
                                            className={styles.selectCell}
                                            data-testid={`ds-related-field-${focusedDs.key}-${idx}`}
                                          >
                                            <Select
                                              label={eb.fieldLabel}
                                              value={fieldMeta?.key ?? target.field}
                                              onValueChange={(nextKey) => {
                                                const nextMeta = relatedFields.find(
                                                  (f) => f.key === nextKey,
                                                );
                                                if (!nextMeta) return;
                                                const nextTargets = targets.map((tItem, i) =>
                                                  i === idx
                                                    ? buildTargetForField(
                                                        nextMeta,
                                                        tItem.kind === 'org_field'
                                                          ? tItem.orgTreeMode
                                                          : 'self_and_descendants',
                                                      )
                                                    : tItem,
                                                );
                                                updatePolicy(focusedDs, (prev) => ({
                                                  ...prev,
                                                  recordScope: buildNextRelatedScope(nextTargets),
                                                }));
                                              }}
                                              options={relatedFieldOptions}
                                            />
                                          </div>

                                          {isUserField ? (
                                            <div
                                              className={styles.visitorPill}
                                              data-testid={`ds-related-visitor-pill-${focusedDs.key}-${idx}`}
                                            >
                                              <span
                                                className={styles.visitorPillIcon}
                                                aria-hidden="true"
                                              >
                                                <User size={12} strokeWidth={2} />
                                              </span>
                                              <span className={styles.visitorPillText}>
                                                {td.currentVisitorPill}
                                              </span>
                                            </div>
                                          ) : (
                                            <div className={styles.relatedOrgMatcher}>
                                              <span className={styles.matchPrefix}>
                                                {td.matchVisitorOrg}
                                              </span>
                                              <div
                                                className={styles.relatedOrgModeSelect}
                                                data-testid={`ds-related-org-mode-${focusedDs.key}-${idx}`}
                                              >
                                                <Select
                                                  label={td.matchVisitorOrg}
                                                  value={currentOrgMode}
                                                  onValueChange={(nextModeRaw) => {
                                                    const nextMode =
                                                      nextModeRaw as OrgTreeMatchMode;
                                                    const nextTargets = targets.map((tItem, i) =>
                                                      i === idx
                                                        ? {
                                                            kind: 'org_field' as const,
                                                            field:
                                                              fieldMeta?.key ?? tItem.field,
                                                            orgTreeMode: nextMode,
                                                          }
                                                        : tItem,
                                                    );
                                                    updatePolicy(focusedDs, (prev) => ({
                                                      ...prev,
                                                      recordScope:
                                                        buildNextRelatedScope(nextTargets),
                                                    }));
                                                  }}
                                                  options={rowOrgModeOptions}
                                                />
                                              </div>
                                            </div>
                                          )}

                                          {targets.length > 1 && (
                                            <IconButton
                                              variant="ghost"
                                              size="sm"
                                              className={styles.removeTargetBtn}
                                              aria-label={eb.removeConditionBtn}
                                              data-testid={`ds-related-remove-${focusedDs.key}-${idx}`}
                                              onClick={() => {
                                                const nextTargets = targets.filter(
                                                  (_, i) => i !== idx,
                                                );
                                                updatePolicy(focusedDs, (prev) => ({
                                                  ...prev,
                                                  recordScope: buildNextRelatedScope(nextTargets),
                                                }));
                                              }}
                                            >
                                              <Trash2
                                                size={14}
                                                strokeWidth={1.75}
                                                aria-hidden="true"
                                              />
                                            </IconButton>
                                          )}
                                        </div>
                                      );
                                    })}

                                    {remainingFields.length > 0 && (
                                      <button
                                        type="button"
                                        className={styles.addFieldBtn}
                                        data-testid={`ds-related-add-${focusedDs.key}`}
                                        onClick={() => {
                                          const nextField = remainingFields[0]!;
                                          const nextTargets = [
                                            ...targets,
                                            buildTargetForField(nextField),
                                          ];
                                          updatePolicy(focusedDs, (prev) => ({
                                            ...prev,
                                            recordScope: buildNextRelatedScope(
                                              nextTargets,
                                              targets.length >= 2
                                                ? (relatedScope.combinator ?? 'or')
                                                : 'or',
                                            ),
                                          }));
                                        }}
                                      >
                                        <Plus size={14} strokeWidth={2} aria-hidden="true" />
                                        <span>{td.relatedToMeAddField}</span>
                                      </button>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className={styles.radioOptionBlock}>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={focusedPolicy.recordScope.kind === 'conditions'}
                          className={styles.radioBtn}
                          data-testid={`ds-scope-radio-${focusedDs.key}-conditions`}
                          onClick={() => handleScopeKindChange(focusedDs, 'conditions')}
                        >
                          <span className={styles.radioRing} aria-hidden="true" />
                          <span>{td.scopeConditions}</span>
                        </button>

                        {focusedPolicy.recordScope.kind === 'conditions' && (
                          <div className={styles.scopeSubPanel}>
                            <DataSourceV3ConditionBuilder
                              key={focusedDs.key}
                              dsMeta={focusedDs}
                              catalog={catalog}
                              value={focusedPolicy.recordScope.conditionGroup}
                              members={members}
                              orgSnapshot={orgSnapshot}
                              foldSameLabelParentChild={foldSameLabelParentChild}
                              onChange={(nextGroup) =>
                                updatePolicy(focusedDs, (prev) => ({
                                  ...prev,
                                  recordScope: {
                                    kind: 'conditions',
                                    conditionGroup: nextGroup,
                                  },
                                }))
                              }
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : null
      }
    />
  );
}

export default RuleDataSourcesStudioTab;
