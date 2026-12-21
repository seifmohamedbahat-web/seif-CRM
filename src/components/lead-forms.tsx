'use client';
import { useState } from 'react';
import { ActionForm } from './action';
import { Modal } from './modal';
import { QuickAdd } from './quick-add';
import { importLeadsCsv } from '@/actions/crm';

export function AddLead() {
  const [csv, setCsv] = useState(false);
  return (
    <>
      <button className="btn-ghost btn-sm" onClick={() => setCsv(true)}>Import CSV</button>
      <a className="btn-ghost btn-sm" href="/api/leads/export">Export</a>
      <QuickAdd kinds={['lead']} label="Add lead" />
      {csv && (
        <Modal title="Import leads from CSV" onClose={() => setCsv(false)}>
          <ActionForm action={importLeadsCsv} onDone={(r) => r.ok && setCsv(false)} className="space-y-4">
            <p className="text-xs leading-relaxed text-muted">Columns in any order, with a header row: name, industry, city, country, phone, instagram, email, website, contact. Existing leads are completed, never overwritten or deleted.</p>
            <input type="file" name="file" accept=".csv,text/csv" required className="field file:mr-3 file:rounded-md file:border-0 file:bg-brand file:px-3 file:py-1.5 file:text-xs file:text-white" />
            <button className="btn-primary w-full">Import</button>
          </ActionForm>
        </Modal>
      )}
    </>
  );
}
