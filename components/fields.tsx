'use client';

import { DatePicker, TimePicker } from 'antd';
import th from 'antd/es/date-picker/locale/th_TH';
import dayjs from 'dayjs';

// Buddhist-era years in the calendar. Typing is off because the parser only understands CE years.
const locale = { ...th, lang: { ...th.lang, fieldYearFormat: 'BBBB', cellYearFormat: 'BBBB', yearFormat: 'BBBB' } };

type Props = { id?: string; value?: string | null; onChange?: (value: string | null) => void; allowClear?: boolean; max?: string; label?: string };

export function DateField({ value, onChange, picker = 'date', max, label, ...rest }: Props & { picker?: 'date' | 'month' }) {
  const stored = picker === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD';
  return (
    <DatePicker
      {...rest}
      aria-label={label}
      picker={picker}
      inputReadOnly
      locale={locale}
      format={picker === 'month' ? 'MMMM BBBB' : 'D MMM BBBB'}
      value={value ? dayjs(value) : null}
      maxDate={max ? dayjs(max) : undefined}
      onChange={(d) => onChange?.(d ? d.format(stored) : null)}
      style={{ width: '100%', minWidth: 160 }}
    />
  );
}

export function TimeField({ value, onChange, label, ...rest }: Props) {
  return (
    <TimePicker
      {...rest}
      aria-label={label}
      format="HH:mm"
      needConfirm={false}
      value={value ? dayjs(`2000-01-01T${value}`) : null}
      onChange={(d) => onChange?.(d ? d.format('HH:mm') : null)}
      style={{ width: '100%' }}
    />
  );
}
