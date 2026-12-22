import nodemailer from 'nodemailer';
import { env, has } from '../env';
import { jfetch } from './http';
import { access } from './signin';

export type OutMail = { to: string; subject: string; text: string; html?: string; headers?: Record<string, string>; replyTo?: string };

const smtp = () => has('SMTP_HOST', 'SMTP_USER', 'SMTP_PASS');
/** What can write to leads. Resend needs a sender address on your own domain for that. */
export const emailProvider = () => (has('RESEND_API_KEY', 'OUTREACH_FROM') ? 'resend' : smtp() ? 'smtp' : null);
/** What can write to you. Without your own domain, Resend still delivers to the address of its account. */
export const selfProvider = () => emailProvider() ?? (has('RESEND_API_KEY') ? 'resend' : null);
const RESEND_OWN = 'Seifo CRM <onboarding@resend.dev>';

export async function sendMail(m: OutMail): Promise<{ id: string }> {
  const p = selfProvider();
  const from = env('OUTREACH_FROM') || (p === 'resend' ? RESEND_OWN : env('SMTP_USER'));
  if (p === 'resend') {
    const a = await access('resend');
    const j = await jfetch<{ id: string }>('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${a.key ?? a.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [m.to], subject: m.subject, text: m.text, html: m.html, headers: m.headers, reply_to: m.replyTo }),
    });
    return { id: j.id };
  }
  if (p === 'smtp') {
    const t = nodemailer.createTransport({ host: env('SMTP_HOST'), port: Number(env('SMTP_PORT') || 587), secure: Number(env('SMTP_PORT')) === 465, auth: { user: env('SMTP_USER'), pass: env('SMTP_PASS') } });
    const r = await t.sendMail({ from, to: m.to, subject: m.subject, text: m.text, html: m.html, headers: m.headers, replyTo: m.replyTo });
    return { id: r.messageId };
  }
  throw new Error('No email sender configured. Set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS.');
}
