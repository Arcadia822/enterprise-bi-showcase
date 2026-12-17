import {
  DisplayMenu as AppDisplayMenu,
  type DisplayColumnItem,
  type DisplayMenuProps,
  type DisplaySelectOption,
  type DisplayToggleOption,
  type DisplayViewType,
  type DisplayViewTypeSettingsConfig,
  type TableDensity,
} from '@local-bi/app-shell/workbench';
import { useI18n } from '../../i18n/context.tsx';

export type {
  DisplayColumnItem,
  DisplayMenuProps,
  DisplaySelectOption,
  DisplayToggleOption,
  DisplayViewType,
  DisplayViewTypeSettingsConfig,
  TableDensity,
};

export function DisplayMenu(props: DisplayMenuProps) {
  const { locale, t } = useI18n();
  return <AppDisplayMenu locale={locale} labels={t.displayMenu} {...props} />;
}
