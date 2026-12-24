'use client';

import { DownloadOutlined, InboxOutlined } from '@ant-design/icons';
import { Alert, Button, Modal, Table, Tag, Upload } from 'antd';
import { useState } from 'react';
import { useAction } from '../../components/useAction.ts';
import type { ImportRow } from '../../lib/employeeImport.ts';
import { maskCitizen, shortDate } from '../../lib/format.ts';
import { importEmployees, previewImport } from '../actions.ts';

const STATUS: Record<ImportRow['status'], { label: string; color: string; order: number }> = {
  error: { label: 'มีปัญหา', color: 'red', order: 0 },
  update: { label: 'แก้ข้อมูลเดิม', color: 'gold', order: 1 },
  new: { label: 'เพิ่มใหม่', color: 'green', order: 2 },
  blank: { label: 'ยังไม่ใส่ชื่อ', color: 'default', order: 3 },
  same: { label: 'เหมือนเดิม', color: 'default', order: 4 },
};

export function ImportEmployees({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { run, pending } = useAction();
  const [picked, setPicked] = useState<{ file: File; rows: ImportRow[] } | null>(null);

  const body = (file: File) => {
    const form = new FormData();
    form.set('file', file);
    return form;
  };
  const close = () => {
    setPicked(null);
    onClose();
  };
  const count = (...s: ImportRow['status'][]) => picked?.rows.filter((r) => s.includes(r.status)).length ?? 0;
  const save = count('new', 'update');
  const skipped = count('error');
  const unseen = picked?.rows.filter((r) => r.status === 'new' && !r.scanned).length ?? 0;

  return (
    <Modal
      title="นำเข้าบุคลากรจาก Excel"
      open={open}
      onCancel={close}
      width={picked ? 1120 : 560}
      destroyOnHidden
      footer={
        picked && [
          <Button key="again" disabled={pending} onClick={() => setPicked(null)}>เลือกไฟล์ใหม่</Button>,
          <Button key="save" type="primary" loading={pending} disabled={!save} onClick={() => run(() => importEmployees(body(picked.file)), `นำเข้า ${save} คนแล้ว`, close)}>{save ? `นำเข้า ${save} คน` : 'ไม่มีรายการให้นำเข้า'}</Button>,
        ]
      }
    >
      {!picked ? (
        <>
          <Upload.Dragger
            accept=".xlsx"
            showUploadList={false}
            disabled={pending}
            beforeUpload={(file) => {
              run(() => previewImport(body(file)), undefined, (rows) => setPicked({ file, rows: [...rows].sort((a, b) => STATUS[a.status].order - STATUS[b.status].order || a.row - b.row) }));
              return false;
            }}
          >
            <p className="ant-upload-drag-icon"><InboxOutlined /></p>
            <p className="ant-upload-text">{pending ? 'กำลังอ่านไฟล์' : 'เลือกไฟล์ .xlsx หรือลากมาวาง'}</p>
            <p className="ant-upload-hint">ต้องมีคอลัมน์ รหัส และ ชื่อ จะมีรหัสบุคลากร เลขบัตรประชาชน หน่วยงาน วันเริ่มงาน วันสิ้นสุดด้วยก็ได้</p>
          </Upload.Dragger>
          <p style={{ margin: '16px 0 8px' }}>ยังไม่มีไฟล์ ใช้ไฟล์ต้นแบบที่ใส่รหัสจากเครื่องสแกนไว้ให้แล้ว</p>
          <Button icon={<DownloadOutlined />} href="/employees/template">ดาวน์โหลดไฟล์ต้นแบบ</Button>
        </>
      ) : (
        <>
          <p>เพิ่มใหม่ {count('new')} คน · แก้ข้อมูลเดิม {count('update')} คน · เหมือนเดิม {count('same')} คน{count('blank') > 0 && ` · ยังไม่ใส่ชื่อ ${count('blank')} รหัส`}</p>
          {skipped > 0 && <Alert type="error" showIcon style={{ marginBottom: 12 }} title={`${skipped} แถวมีปัญหา จะไม่ถูกนำเข้า`} />}
          {unseen > 0 && <Alert type="warning" showIcon style={{ marginBottom: 12 }} title={`${unseen} รหัสไม่เคยสแกน ตรวจว่าเป็นรหัสเดียวกับในเครื่องสแกน`} />}
          <Table<ImportRow>
            rowKey="row"
            size="small"
            dataSource={picked.rows}
            pagination={false}
            scroll={{ x: 1040, y: 380 }}
            columns={[
              { title: 'แถว', dataIndex: 'row', width: 60, className: 'num' },
              { title: 'รหัส', dataIndex: 'code', width: 80, className: 'num' },
              { title: 'ชื่อ', dataIndex: 'name', render: (v, r) => <>{v || '-'}{r.oldName && <div className="muted">เดิม: {r.oldName}</div>}</> },
              { title: 'รหัสบุคลากร', dataIndex: 'staff_code', width: 120, className: 'num', render: (v) => v || '-' },
              { title: 'เลขบัตรประชาชน', dataIndex: 'citizen_last4', width: 165, className: 'num', render: (v) => (v ? maskCitizen(v) : '-') },
              { title: 'หน่วยงาน', dataIndex: 'department', render: (v) => v || '-' },
              { title: 'เริ่มงาน', dataIndex: 'start_date', width: 130, render: (v) => (v ? shortDate(v) : '-') },
              { title: 'สิ้นสุด', dataIndex: 'end_date', width: 130, render: (v) => (v ? shortDate(v) : '-') },
              { title: 'ผล', key: 'status', width: 190, render: (_, r) => <><Tag color={STATUS[r.status].color}>{STATUS[r.status].label}</Tag>{r.status === 'new' && !r.scanned && <Tag color="orange">ไม่เคยสแกน</Tag>}{r.error && <div>{r.error}</div>}</> },
            ]}
          />
        </>
      )}
    </Modal>
  );
}
