import { useCallback } from 'react';
import {
  FilterBar as AppFilterBar,
  FilterConditionsBar as AppFilterConditionsBar,
  SaveViewControls as AppSaveViewControls,
  type ActiveFilterCondition,
  type FilterBarMaskOptionLabelFn,
  type FilterBarProps,
  type FilterBarSaveViewConfig,
  type FilterConditionsBarProps,
  type FilterFieldDef,
  type FilterOperator,
  type FilterOption,
  type SaveViewControlsProps,
} from '@local-bi/app-shell/workbench';
import { useI18n } from '../../i18n/context.tsx';

export type {
  ActiveFilterCondition,
  FilterBarProps,
  FilterBarSaveViewConfig,
  FilterConditionsBarProps,
  FilterFieldDef,
  FilterOperator,
  FilterOption,
  SaveViewControlsProps,
};

function useNovaPulseFilterMask() {
  const { maskName, maskContract, maskProject } = useI18n();
  return useCallback<FilterBarMaskOptionLabelFn>(
    (field, opt, fallback) => {
      const raw = opt?.label ?? fallback;
      const maskKind = field?.mask as string | undefined;
      if (
        maskKind === 'name' ||
        maskKind === 'person' ||
        field?.id === 'owner' ||
        Boolean(opt?.avatar)
      ) {
        return maskName(raw);
      }
      if (maskKind === 'contract') {
        return maskContract(raw);
      }
      if (maskKind === 'project') {
        return maskProject(raw);
      }
      return raw;
    },
    [maskContract, maskName, maskProject],
  );
}

export function SaveViewControls(props: SaveViewControlsProps) {
  const { locale, t } = useI18n();
  return (
    <AppSaveViewControls
      locale={locale}
      labels={t.filterBar}
      {...props}
    />
  );
}

export function FilterConditionsBar(props: FilterConditionsBarProps) {
  const { locale, t, privacyMask, formatCompactCurrency } = useI18n();
  const maskOptionLabel = useNovaPulseFilterMask();
  return (
    <AppFilterConditionsBar
      locale={locale}
      labels={t.filterBar}
      privacyMask={privacyMask}
      maskOptionLabel={maskOptionLabel}
      formatMaskedNumber={formatCompactCurrency}
      {...props}
    />
  );
}

export function FilterBar(props: FilterBarProps) {
  const { locale, t, privacyMask, formatCompactCurrency } = useI18n();
  const maskOptionLabel = useNovaPulseFilterMask();
  return (
    <AppFilterBar
      locale={locale}
      labels={t.filterBar}
      privacyMask={privacyMask}
      maskOptionLabel={maskOptionLabel}
      formatMaskedNumber={formatCompactCurrency}
      {...props}
    />
  );
}
