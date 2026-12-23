'use client';

import { Table, type TableProps } from 'antd';
import type { ReactNode } from 'react';

type Props<T> = Omit<TableProps<T>, 'rowKey'> & {
  rowKey: keyof T | ((row: T) => string | number);
  /** One row as a phone-sized list item. */
  item: (row: T) => ReactNode;
  /** Rows for the list when they differ from the table's. */
  items?: readonly T[];
};

/** A table on wide screens and a list on phones. CSS picks one, so nothing jumps while the page loads. */
export function DataList<T extends object>({ rowKey, item, items, ...table }: Props<T>) {
  const rows = items ?? table.dataSource ?? [];
  const empty = table.locale?.emptyText;
  return (
    <>
      <div className="as-table"><Table<T> rowKey={rowKey} pagination={false} {...table} /></div>
      {rows.length > 0 ? (
        <ul className="as-list rows">{rows.map((r) => <li key={String(typeof rowKey === 'function' ? rowKey(r) : r[rowKey])}>{item(r)}</li>)}</ul>
      ) : (
        <p className="as-list empty">{typeof empty === 'function' ? empty() : empty ?? 'ไม่มีข้อมูล'}</p>
      )}
    </>
  );
}
