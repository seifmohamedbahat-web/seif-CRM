'use client';
import { useState } from 'react';
import { Plus, Upload, X } from 'lucide-react';
import { ActionForm } from './action';
import { Field } from './ui';
import { createLead, importLeadsCsv } from '@/actions/crm';

export function AddLead() {
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState(false);
  return (
    <>
      <button className="btn-primary" onClick={() => { setCsv(false); setOpen(true); }}><Plus className="h-4 w-4" /> Add lead</button>
      <button className="btn-ghost" onClick={() => { setCsv(true); setOpen(true); }}><Upload className="h-4 w-4" /> Import CSV</button>
      <a className="btn-ghost" href="/api/leads/export">Export</a>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-4 sm:items-center" onClick={() => setOpen(false)}>
          <div className="card w-full max-w-lg animate-fadeup p-6" onClick={(e) => e.stopPropagation()}>
            <div className="mb-5 flex items-center justify-between"><h2 className="text-lg font-black tracking-tight">{csv ? 'Import leads from CSV' : 'Add a lead'}</h2><button onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-white/50 hover:bg-white/10" aria-label="Close"><X className="h-4 w-4" /></button></div>
            {csv ? (
              <ActionForm action={importLeadsCsv} onDone={(r) => r.ok && setOpen(false)} className="space-y-4">
                <p className="text-xs leading-relaxed text-muted">Columns (any order, header row required): <span className="font-mono text-white/70">name, industry, city, country, phone, instagram, email, website, contact</span>. Existing leads are enriched, never overwritten or deleted.</p>
                <input type="file" name="file" accept=".csv,text/csv" required className="field file:mr-3 file:rounded-lg file:border-0 file:bg-blue-600 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white" />
                <button className="btn-primary w-full">Import</button>
              </ActionForm>
            ) : (
              <ActionForm action={createLead} onDone={(r) => r.ok && setOpen(false)} className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2"><Field label="Business name *"><input name="name" required className="field" autoFocus /></Field></div>
                <Field label="Industry"><input name="industry" className="field" placeholder="dental clinic" /></Field>
                <Field label="City"><input name="city" className="field" placeholder="Alexandria" /></Field>
                <Field label="Country code"><input name="country" className="field" placeholder="EG" maxLength={2} /></Field>
                <Field label="Phone / WhatsApp"><input name="phone" className="field" dir="ltr" /></Field>
                <Field label="Instagram"><input name="instagram" className="field" placeholder="@handle" dir="ltr" /></Field>
                <Field label="Email"><input name="email" type="email" className="field" dir="ltr" /></Field>
                <div className="sm:col-span-2"><Field label="Contact name"><input name="contact" className="field" /></Field></div>
                <button className="btn-primary sm:col-span-2">Add lead</button>
              </ActionForm>
            )}
          </div>
        </div>
      )}
    </>
  );
}
