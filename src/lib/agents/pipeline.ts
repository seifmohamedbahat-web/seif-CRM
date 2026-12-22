// The daily machine: research → ingest → demos → drafts → (auto-approve) → send → social sync → brief.
// Triggered by Vercel cron (daily) and/or GitHub Actions (several times a day) through /api/cron/daily?stage=…
import { sql } from '../db';
import { remindSubscriptions, renewSubscriptions } from '../costs';
import { googleStatus } from '../integrations/google';
import { syncCalendar } from '../meetings';
import { getSettings, sendNote } from '../settings';
import { logActivity, SYSTEM, agentActor } from '../activity';
import { startResearch, syncAllRunning } from './leads';
import { createDrafts, sendDueEmails, sentToday } from './outreach';
import { syncSocial } from './analytics';
import { syncPosts } from './social';
import { has } from '../env';
import { errMsg } from '../util';
import { notify } from '../notify';
import { syncWallets } from '../money-in';
import { syncEarnings } from '../income';
import { syncCal } from '../consultations';
import { rates } from '../fx';
import { syncNotes } from '../meeting-notes';

export type Stage = 'research' | 'process' | 'send' | 'brief' | 'all';

export async function dailyBrief() {
  const [m] = await sql`select
    (select count(*)::int from companies where created_at > now() - interval '24 hours') new_leads,
    (select count(*)::int from demos where created_at > now() - interval '24 hours') demos,
    (select count(*)::int from messages where direction = 'out' and status = 'sent' and sent_at > now() - interval '24 hours') sent,
    (select count(*)::int from messages where direction = 'in' and created_at > now() - interval '24 hours') replies,
    (select count(*)::int from meetings where created_at > now() - interval '24 hours') meetings,
    (select count(*)::int from messages where direction = 'out' and status = 'draft') pending,
    (select count(*)::int from followups where done_at is null and due_at < now() + interval '12 hours') followups`;
  const text = `آخر 24 ساعة: ${m.new_leads} ليد جديد، ${m.demos} ديمو، ${m.sent} إيميل اتبعت، ${m.replies} رد، ${m.meetings} ميتنج. وفي ${m.pending} رسالة مستنية موافقتك، و${m.followups} متابعة النهارده.`;
  return { ...m, text };
}

/** Tells the owner that approved emails could not go out, once a day. */
async function emailsStuck(why: string) {
  const title = 'Your approved emails did not go out';
  const [r] = await sql`select exists (select 1 from messages where channel = 'email' and direction = 'out' and status = 'approved' and scheduled_at <= now()) waiting,
    exists (select 1 from notifications where title = ${title} and created_at > now() - interval '20 hours') told`;
  if (r.waiting && !r.told) await notify({ kind: 'agent', title, body: why, href: '/outreach' });
}

export async function runStage(stage: Stage) {
  const s = await getSettings();
  const out: Record<string, unknown> = {};
  const [run] = await sql`insert into agent_runs (agent, status, input, created_by) values ('pipeline', 'running', ${sql.json({ stage } as never)}, 'cron') returning id`;
  const step = async (name: string, fn: () => Promise<unknown>) => { try { out[name] = await fn(); } catch (e) { out[name] = { error: errMsg(e) }; } };

  if (stage === 'research' || stage === 'all') {
    await step('research', async () => {
      if (!s.research.dailyEnabled) return 'disabled (enable in Agents → Daily automation)';
      if (!has('APIFY_TOKEN')) return 'APIFY_TOKEN not set';
      const started = [];
      for (const p of s.research.presets) started.push(await startResearch(p, agentActor('lead-research')));
      return { started: started.length };
    });
  }
  if (stage === 'process' || stage === 'all') {
    await step('ingest', () => syncAllRunning());
    await step('wallets', () => syncWallets(true));
    await step('earnings', () => syncEarnings(true));
    await step('subscriptions', async () => ({ renewed: await renewSubscriptions(), reminded: await remindSubscriptions() }));
    await step('rates', async () => (await rates()).date);
    await step('bookings', () => syncCal(true));
    await step('meeting notes', () => syncNotes(true));
    await step('calendar', async () => ((await googleStatus()).connected ? syncCalendar() : 'Google not connected'));
    await step('drafts', async () => {
      // Every researched lead with a reachable channel gets a demo + a drafted sequence (cap per day to stay sane).
      const cap = 40;
      const leads = await sql`select c.id from companies c where c.status in ('new','researched') and c.unsubscribed = false
        and not exists (select 1 from messages m where m.company_id = c.id and m.direction = 'out')
        and (exists (select 1 from contacts ct where ct.company_id = c.id and ct.email is not null) or c.instagram is not null or c.phone is not null)
        order by c.score desc, c.created_at asc limit ${cap}`;
      let ok = 0, failed = 0;
      for (const l of leads) { try { await createDrafts(l.id, agentActor('outreach')); ok++; } catch { failed++; } }
      return { drafted: ok, failed };
    });
  }
  if (stage === 'send' || stage === 'all') {
    await step('send', async () => {
      const r = await sendDueEmails(agentActor('outreach'));
      if (r.note) await emailsStuck(r.note);
      return r;
    });
    await step('sent_today', () => sentToday());
  }
  if (stage === 'all') await step('social', async () => ({ ...(await syncSocial(agentActor('analytics'))), posts: await syncPosts() }));
  if (stage === 'brief' || stage === 'all') {
    await step('brief', async () => {
      const b = await dailyBrief();
      return b;
    });
  }
  await sql`update agent_runs set status = 'succeeded', output = ${sql.json(out as never)}, finished_at = now() where id = ${run.id}`;
  const drafted = (out.drafts as { drafted?: number } | undefined)?.drafted ?? 0;
  if (drafted) await notify({ kind: 'agent', title: `${drafted} ${drafted === 1 ? 'lead has a demo and messages' : 'leads have demos and messages'} ready for you`, body: sendNote(s), href: '/outreach' });
  await logActivity(SYSTEM, `pipeline stage "${stage}" finished`, 'agent_run', run.id);
  return out;
}
