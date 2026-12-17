import { useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import type {
  DomainPermissionsCatalog,
  OrgDirectorySnapshot,
  PermissionRoleDefinition,
  PermissionRuleV2,
  PermissionRuleV2Input,
  UserRoleAssignmentsMap,
} from '@local-bi/contracts';
import { Button } from '@local-bi/ui-kit/arc/button/button.tsx';
import { Input } from '@local-bi/ui-kit/arc/input/input.tsx';
import { Switch } from '@local-bi/ui-kit/arc/switch/switch.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@local-bi/ui-kit/arc/tabs/tabs.tsx';
import { usePermissionsI18n } from './permissions-i18n.tsx';
import {
  isDataSourceRuleEnabled,
  type UnifiedPermissionMember,
} from './policy-rules-utils.ts';
import { RuleDataSourcesStudioTab } from './RuleDataSourcesStudioTab.tsx';
import { RulePagesStudioTab } from './RulePagesStudioTab.tsx';
import { RuleScopeBuilder } from './RuleScopeBuilder.tsx';
import {
  buildRuleInputFromDraft,
  cloneRuleToDraft,
  countScopeConditions,
  createEmptyRuleDraft,
  getConfigurableSidebarPages,
  validateRuleDraft,
  type RuleStudioDraft,
  type RuleStudioTabId,
} from './rule-studio-utils.ts';
import styles from './RuleStudioEditor.module.css';

export interface RuleStudioEditorProps {
  readonly mode: 'create' | 'edit';
  readonly initialRule?: PermissionRuleV2;
  readonly catalog: DomainPermissionsCatalog;
  readonly roles: readonly PermissionRoleDefinition[];
  readonly userRoleAssignments: UserRoleAssignmentsMap;
  readonly members: readonly UnifiedPermissionMember[];
  readonly allMembers?: readonly UnifiedPermissionMember[];
  readonly authorizedMembers: readonly UnifiedPermissionMember[];
  readonly orgSnapshot: OrgDirectorySnapshot | null;
  readonly foldSameLabelParentChild?: boolean;
  readonly onCancel: () => void;
  readonly onSave: (
    input: PermissionRuleV2Input,
    ruleId?: string,
  ) => Promise<{ readonly ok: boolean; readonly error?: string }>;
}

export function RuleStudioEditor({
  mode,
  initialRule,
  catalog,
  roles,
  userRoleAssignments,
  members,
  allMembers,
  authorizedMembers,
  orgSnapshot,
  foldSameLabelParentChild,
  onCancel,
  onSave,
}: RuleStudioEditorProps) {
  const { copy } = usePermissionsI18n();
  const ts = copy.ruleStudio;

  const [draft, setDraft] = useState<RuleStudioDraft>(() =>
    mode === 'edit' && initialRule
      ? cloneRuleToDraft(initialRule, catalog)
      : createEmptyRuleDraft(catalog),
  );
  const [activeTab, setActiveTab] = useState<RuleStudioTabId>('scope');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const configurablePagesCount = useMemo(
    () => getConfigurableSidebarPages(catalog).length,
    [catalog],
  );
  const grantedPagesCount = useMemo(
    () => Object.keys(draft.pageConfigs).length,
    [draft.pageConfigs],
  );
  const activeDataSourcesCount = useMemo(
    () =>
      catalog.dataSources.filter((ds) => {
        const rule = draft.dataSourcePolicies[ds.key];
        return isDataSourceRuleEnabled(rule);
      }).length,
    [catalog.dataSources, draft.dataSourcePolicies],
  );
  const scopeConditionCount = useMemo(
    () => countScopeConditions(draft.scope),
    [draft.scope],
  );

  const handleSave = async () => {
    if (savingRef.current) return;
    setErrorMessage(null);

    const validation = validateRuleDraft(draft, catalog);
    if (!validation.valid) {
      setActiveTab(validation.tab);
      const msgByCode: Record<typeof validation.code, string> = {
        name_required: ts.validation.nameRequired,
        scope_required: ts.validation.scopeRequired,
        manual_var_required: ts.validation.manualVarRequired,
        ds_manual_required: ts.validation.dsManualRequired,
        ds_expression_invalid: ts.validation.dsExpressionInvalid,
      };
      setErrorMessage(msgByCode[validation.code]);
      return;
    }

    const payload = buildRuleInputFromDraft(draft, catalog);
    savingRef.current = true;
    setSaving(true);
    try {
      const result = await onSave(payload, mode === 'edit' ? initialRule?.id : undefined);
      if (!result.ok) {
        setErrorMessage(result.error || copy.saveFailedToast);
      }
    } catch {
      setErrorMessage(copy.saveFailedToast);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const tabs: {
    readonly id: RuleStudioTabId;
    readonly testId: string;
    readonly label: string;
    readonly countText: string;
  }[] = [
    {
      id: 'scope',
      testId: 'rule-studio-tab-scope',
      label: ts.tabs.scope,
      countText: String(scopeConditionCount),
    },
    {
      id: 'pages',
      testId: 'rule-studio-tab-pages',
      label: ts.tabs.pages,
      countText: `${grantedPagesCount}/${configurablePagesCount}`,
    },
    {
      id: 'dataSources',
      testId: 'rule-studio-tab-datasources',
      label: ts.tabs.dataSources,
      countText: `${activeDataSourcesCount}/${catalog.dataSources.length}`,
    },
  ];

  return (
    <div className={styles.root} data-testid="rule-studio-editor">
      <header className={styles.topBar}>
        <div className={styles.topBarLeft}>
          <Button
            variant="ghost"
            size="sm"
            data-testid="rule-studio-back-btn"
            disabled={saving}
            onClick={onCancel}
          >
            <ArrowLeft size={14} strokeWidth={1.85} aria-hidden="true" />
            <span>{ts.backToList}</span>
          </Button>
          <span className={styles.topBarDivider} aria-hidden="true" />
          <h3 className={styles.editorTitle}>
            {mode === 'edit' ? ts.editTitle : ts.createTitle}
          </h3>
        </div>

        <div className={styles.topBarRight}>
          <Switch
            data-testid="rule-studio-enabled-switch"
            label={ts.enabledLabel}
            checked={draft.enabled}
            disabled={saving}
            onCheckedChange={(checked) =>
              setDraft((prev) => ({ ...prev, enabled: checked }))
            }
          />
          <Button
            variant="secondary"
            size="sm"
            data-testid="rule-studio-cancel-btn"
            disabled={saving}
            onClick={onCancel}
          >
            {ts.cancelBtn}
          </Button>
          <Button
            variant="primary"
            size="sm"
            data-testid="rule-studio-save-btn"
            loading={saving}
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? ts.savingBtn : ts.saveBtn}
          </Button>
        </div>
      </header>

      <div className={styles.metaFields}>
        <Input
          data-testid="rule-studio-name-input"
          label={ts.nameLabel}
          placeholder={ts.namePlaceholder}
          value={draft.name}
          disabled={saving}
          onChange={(e) => {
            const val = e.target.value;
            setErrorMessage(null);
            setDraft((prev) => ({ ...prev, name: val }));
          }}
        />
      </div>

      {errorMessage && (
        <div
          className={styles.errorBanner}
          role="alert"
          data-testid="rule-studio-error"
        >
          <AlertCircle size={15} strokeWidth={1.85} aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <Tabs
        value={activeTab}
        onValueChange={(next) => setActiveTab(next as RuleStudioTabId)}
        className={styles.studioTabsRoot}
      >
        <TabsList className={styles.studioTabsList} aria-label={ts.createTitle}>
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                data-testid={tab.testId}
                data-active={selected ? 'true' : undefined}
                onClick={() => setActiveTab(tab.id)}
              >
                <span>{tab.label}</span>
                <span className={styles.studioTabCount}>{tab.countText}</span>
              </TabsTrigger>
            );
          })}
        </TabsList>

        <TabsContent value="scope" className={styles.tabPanel}>
          <RuleScopeBuilder
            scope={draft.scope}
            roles={roles}
            userRoleAssignments={userRoleAssignments}
            members={members}
            allMembers={allMembers}
            authorizedMembers={authorizedMembers}
            catalog={catalog}
            orgSnapshot={orgSnapshot}
            foldSameLabelParentChild={foldSameLabelParentChild}
            onChange={(updater) => {
              setErrorMessage(null);
              setDraft((prev) => ({
                ...prev,
                scope: typeof updater === 'function' ? updater(prev.scope) : updater,
              }));
            }}
          />
        </TabsContent>

        <TabsContent value="pages" className={styles.tabPanel}>
          <RulePagesStudioTab
            catalog={catalog}
            globalVariants={draft.globalVariants}
            pageConfigs={draft.pageConfigs}
            members={members}
            orgSnapshot={orgSnapshot}
            foldSameLabelParentChild={foldSameLabelParentChild}
            onChangeGlobalVariants={(updater) => {
              setErrorMessage(null);
              setDraft((prev) => ({
                ...prev,
                globalVariants:
                  typeof updater === 'function' ? updater(prev.globalVariants) : updater,
              }));
            }}
            onChange={(updater) => {
              setErrorMessage(null);
              setDraft((prev) => ({
                ...prev,
                pageConfigs:
                  typeof updater === 'function' ? updater(prev.pageConfigs) : updater,
              }));
            }}
          />
        </TabsContent>

        <TabsContent value="dataSources" className={styles.tabPanel}>
          <RuleDataSourcesStudioTab
            catalog={catalog}
            dataSourcePolicies={draft.dataSourcePolicies}
            members={members}
            orgSnapshot={orgSnapshot}
            foldSameLabelParentChild={foldSameLabelParentChild}
            onChange={(updater) => {
              setErrorMessage(null);
              setDraft((prev) => ({
                ...prev,
                dataSourcePolicies:
                  typeof updater === 'function'
                    ? updater(prev.dataSourcePolicies)
                    : updater,
              }));
            }}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default RuleStudioEditor;
