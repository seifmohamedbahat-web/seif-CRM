'use client';
import { useState } from 'react';
import { ActionButton, ActionForm } from './action';
import { Modal } from './modal';
import { AmountFields, MethodField } from './money-ui';
import { Field } from './ui';
import { addConsultationAction, cancelMeetingAction, guestToClientAction, payConsultationAction, setConsultationAction, syncCalAction } from '@/actions/work';
import { meetingOutcomeAction } from '@/actions/crm';

export const SyncCal = () => <ActionButton run={syncCalAction}>Read Cal.com now</ActionButton>;
const later = () => new Date(Date.now() + 864e5).toLocaleDateString('sv-SE', { timeZone: 'Africa/Cairo' }) + 'T12:00';

export function AddConsultation({ google, types, label = 'Add consultation', className = 'btn-primary btn-sm' }: { google: boolean; /** Earlier kinds with their price, newest first. */ types: { name: string; price: number | null; currency: string | null }[]; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [type, setType] = useState(types[0]);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{label}</button>
      {open && (
        <Modal title="Add a consultation" onClose={() => setOpen(false)}>
          <ActionForm action={addConsultationAction} onDone={(r) => r.ok && setOpen(false)} className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2"><Field label="What kind"><input name="type" className="field" dir="auto" list="consultation-types" autoComplete="off" required defaultValue={type?.name ?? 'Consultation'} onChange={(e) => { const t = types.find((x) => x.name === e.target.value); if (t) setType(t); }} /></Field><datalist id="consultation-types">{types.map((t) => <option key={t.name} value={t.name} />)}</datalist></div>
            <Field label="Who"><input name="guest_name" className="field" dir="auto" required /></Field>
            <Field label="Email"><input name="guest_email" type="email" className="field" dir="ltr" /></Field>
            <Field label="Phone or WhatsApp"><input name="guest_phone" className="field" dir="ltr" inputMode="tel" /></Field>
            <Field label="Length"><select name="minutes" className="field" defaultValue="30">{[15, 30, 45, 60, 90].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></Field>
            <div className="sm:col-span-2"><Field label="When (Cairo time)"><input type="datetime-local" name="starts_at" className="field" required defaultValue={later()} /></Field></div>
            <AmountFields key={type?.name} name="price" label="Price" required={false} amount={type?.price} currency={type?.currency} />
            {google ? <label className="flex items-center gap-2.5 text-sm sm:col-span-2"><input type="checkbox" name="meet" defaultChecked />Add to Google Calendar with a Google Meet link</label> : <div className="sm:col-span-2"><Field label="Meeting link"><input name="link" className="field" dir="ltr" placeholder="https://" /></Field></div>}
            <button className="btn-primary sm:col-span-2">Save</button>
          </ActionForm>
        </Modal>
      )}
    </>
  );
}

function Pay({ id, price, currency }: { id: string; price: number | null; currency: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-primary btn-sm" onClick={() => setOpen(true)}>Paid</button>
      {open && <Modal title="Record the payment" onClose={() => setOpen(false)}><ActionForm action={(fd) => payConsultationAction(id, fd)} onDone={(r) => r.ok && setOpen(false)} className="grid gap-4 sm:grid-cols-2"><AmountFields amount={price} currency={currency} /><div className="sm:col-span-2"><MethodField /></div><button className="btn-primary sm:col-span-2">Save</button></ActionForm></Modal>}
    </>
  );
}
export type Call = { id: string; attended: boolean | null; cancelled: boolean; coming: boolean; paid: boolean; price: number | null; currency: string | null; client: boolean };
/** The next useful step for this call is a button, the rest is under More. */
export function CallButtons({ c, edit, money, leads }: { c: Call; /** May say who came, and cancel. */ edit: boolean; /** May record payments. */ money: boolean; /** May add clients. */ leads: boolean }) {
  const [more, setMore] = useState(false);
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {!c.paid && !c.cancelled && c.attended !== false && money && <Pay id={c.id} price={c.price} currency={c.currency} />}
      {edit && !c.coming && !c.cancelled && c.attended === null && <><ActionButton run={() => meetingOutcomeAction(c.id, { attended: true })}>They came</ActionButton><ActionButton run={() => meetingOutcomeAction(c.id, { attended: false })}>No-show</ActionButton></>}
      {!c.client && !c.cancelled && c.attended !== false && !c.coming && leads && <ActionButton run={() => guestToClientAction(c.id)}>Make client</ActionButton>}
      {!edit ? null : more ? <>
        {c.attended !== null && !c.cancelled && <ActionButton run={() => meetingOutcomeAction(c.id, { attended: !c.attended })}>{c.attended ? 'No-show after all' : 'They came after all'}</ActionButton>}
        {c.coming && !c.cancelled && <ActionButton confirm="Cancel this call here? If it is on Google Calendar the guest is told. A booking on Cal.com is cancelled there." run={() => cancelMeetingAction(c.id)}>Cancel</ActionButton>}
        <ActionButton run={() => setConsultationAction(c.id, false)}>Not a consultation</ActionButton>
      </> : <button type="button" className="btn-ghost btn-sm" onClick={() => setMore(true)}>More</button>}
    </div>
  );
}
