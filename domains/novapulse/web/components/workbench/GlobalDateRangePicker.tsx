import { useMemo } from 'react';
import {
  DateRangePicker,
  type DateRangeLabels,
} from '@local-bi/ui-kit/arc/date-range-picker';
import { useWorkbench } from '../../context/workbench-context.tsx';
import { useI18n } from '../../i18n/context.tsx';

export interface GlobalDateRangePickerProps {
  pageDefault: 'today' | 'month' | 'ytd';
  className?: string;
  align?: 'start' | 'center' | 'end';
  'data-testid'?: string;
}

const ZH_LABELS: DateRangeLabels = {
  placeholder: '选择日期范围',
  presetsHeading: '快捷区间',
  customRangeLabel: '自定义日期范围',
  selectingEndHint: '请选择结束日期',
  prevMonthLabel: '上个月',
  nextMonthLabel: '下个月',
  monthFormat: (year, monthIndex0) => `${year}年${monthIndex0 + 1}月`,
  weekdayLabels: ['一', '二', '三', '四', '五', '六', '日'],
  presets: {
    today: '今日',
    last_7_days: '近 7 天',
    last_30_days: '近 30 天',
    this_month: '本月',
    last_month: '上月',
    this_quarter: '本季',
    ytd: '全年',
  },
};

const EN_LABELS: DateRangeLabels = {
  placeholder: 'Select date range',
  presetsHeading: 'Quick ranges',
  customRangeLabel: 'Custom date range',
  selectingEndHint: 'Select end date',
  prevMonthLabel: 'Previous month',
  nextMonthLabel: 'Next month',
  monthFormat: (year, monthIndex0) => `${year}-${String(monthIndex0 + 1).padStart(2, '0')}`,
  weekdayLabels: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'],
  presets: {
    today: 'Today',
    last_7_days: 'Last 7 days',
    last_30_days: 'Last 30 days',
    this_month: 'This month',
    last_month: 'Last month',
    this_quarter: 'This quarter',
    ytd: 'Full year',
  },
};

export function GlobalDateRangePicker({
  pageDefault,
  className,
  align = 'end',
  'data-testid': testId = 'global-date-range-picker',
}: GlobalDateRangePickerProps) {
  const { resolvePageDateRange, setDateRange, datasetDateBounds } = useWorkbench();
  const { locale } = useI18n();
  const isZh = locale === 'zh';

  const { range, preset } = resolvePageDateRange(pageDefault);
  const labels = useMemo(() => (isZh ? ZH_LABELS : EN_LABELS), [isZh]);

  return (
    <DateRangePicker
      value={range}
      onChange={(next, nextPreset) => setDateRange(next, nextPreset)}
      referenceDate={datasetDateBounds.referenceDate || undefined}
      minDate={datasetDateBounds.minDate || undefined}
      maxDate={datasetDateBounds.maxDate || undefined}
      activePreset={preset}
      weekStartsOn={1}
      locale={isZh ? 'zh-CN' : 'en-US'}
      labels={labels}
      align={align}
      size="sm"
      className={className}
      aria-label={isZh ? '全局日期范围选择' : 'Global date range selector'}
      data-testid={testId}
    />
  );
}

export default GlobalDateRangePicker;
