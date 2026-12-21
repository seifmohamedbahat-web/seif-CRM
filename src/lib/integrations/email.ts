import nodemailer from 'nodemailer';
import { env, has } from '../env';
import { jfetch } from './http';

export type OutMail = { to: string; subject: string; text: string; html?: string; headers?: Record<string, string>; replyTo?: string };

export const emailProvider = () => (has('RESEND_API_KEY') ? 'resend' : has('SMTP_HOST', 'SMTP_USER', 'SMTP_PASS') ? 'smtp' : null);

export async function sendMail(m: OutMail): Promise<{ id: string }> {
  const from = env('OUTREACH_FROM') || env('SMTP_USER');
  if (!from) throw new Error('OUTREACH_FROM is not set');
  const p = emailProvider();
  if (p === 'resend') {
    const j = await jfetch<{ id: string }>('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env('RESEND_API_KEY')}`, 'content-type': 'application/json' },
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
