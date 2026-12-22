import nodemailer from 'nodemailer';
import { env, has } from '../env';
import { jfetch } from './http';
import { googleStatus, sendGmail } from './google';
import { access } from './signin';

export type OutMail = { to: string; subject: string; text: string; html?: string; headers?: Record<string, string>; replyTo?: string };

const smtp = () => has('SMTP_HOST', 'SMTP_USER', 'SMTP_PASS');
/** What can write to you. Without your own domain, Resend still delivers to the address of its account. */
export const selfProvider = () => (has('RESEND_API_KEY', 'OUTREACH_FROM') ? 'resend' : smtp() ? 'smtp' : has('RESEND_API_KEY') ? 'resend' : null);
export const RESEND_OWN = 'Seifo CRM <onboarding@resend.dev>';

async function viaSmtp(m: OutMail & { from: string | { name: string; address: string } }): Promise<{ id: string }> {
  const t = nodemailer.createTransport({ host: env('SMTP_HOST'), port: Number(env('SMTP_PORT') || 587), secure: Number(env('SMTP_PORT')) === 465, auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') } });
  const r = await t.sendMail({ from: m.from, to: m.to, subject: m.subject, text: m.text, html: m.html, headers: m.headers, replyTo: m.replyTo });
  return { id: r.messageId };
}

/** Writes to you: notifications and news. For leads there is writeToLead(). */
export async function sendMail(m: OutMail): Promise<{ id: string }> {
  const p = selfProvider();
  if (p === 'smtp') return viaSmtp({ ...m, from: env('OUTREACH_FROM') || env('SMTP_USER') });
  if (!p) throw new Error('Nothing can send email yet. Sign in to Resend or connect Google in Connectors.');
  const a = await access('resend');
  const j = await jfetch<{ id: string }>('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${a.key ?? a.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env('OUTREACH_FROM') || RESEND_OWN, to: [m.to], subject: m.subject, text: m.text, html: m.html, headers: m.headers, reply_to: m.replyTo }),
  });
  return { id: j.id };
}

/** The mailbox that writes to leads: your own mail server if you added one, otherwise your Gmail.
 *  Never Resend: its rules forbid cold email and it closes accounts for it. */
export async function leadSender(): Promise<{ via: 'smtp' | 'gmail'; address: string } | null> {
  const from = env('OUTREACH_FROM') || env('SMTP_USER');
  if (smtp()) return { via: 'smtp', address: from.match(/<(.+)>/)?.[1] ?? from };
  const g = await googleStatus();
  return g.connected && g.email ? { via: 'gmail', address: g.email } : null;
}
/** `unsubscribe` is the address behind the Unsubscribe button that Gmail and others show above the email (RFC 8058). */
export async function writeToLead(m: { to: string; subject: string; text: string; unsubscribe: string; name: string }): Promise<{ id: string }> {
  const s = await leadSender();
  if (!s) throw new Error('No mailbox for leads yet. Connect Google in Connectors.');
  const mail = {
    to: m.to, subject: m.subject, text: m.text, from: { name: m.name, address: s.address },
    headers: { 'List-Unsubscribe': `<${m.unsubscribe}>, <mailto:${s.address}?subject=unsubscribe>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
  // Answers to your own mail server should also land in the Gmail that the CRM reads.
  return s.via === 'gmail' ? sendGmail(mail) : viaSmtp({ ...mail, replyTo: (await googleStatus()).email });
}
