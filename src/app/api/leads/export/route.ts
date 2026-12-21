import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { sql } from '@/lib/db';

const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export async function GET() {
  const u = await getUser();
  if (!u || !can(u.role, 'leads', 'view') || u.role === 'client_builder') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const rows = await sql`select c.name, c.industry, c.country, c.city, c.status, c.channel_pref, c.phone, c.instagram, c.source, c.score, c.created_at,
    (select email from contacts where company_id = c.id and email is not null limit 1) email from companies c order by c.created_at desc`;
  const cols = ['name', 'industry', 'country', 'city', 'status', 'channel_pref', 'phone', 'instagram', 'email', 'source', 'score', 'created_at'];
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => esc((r as Record<string, unknown>)[c])).join(','))].join('\n');
  return new NextResponse('﻿' + csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="seifo-leads.csv"' } });
}
