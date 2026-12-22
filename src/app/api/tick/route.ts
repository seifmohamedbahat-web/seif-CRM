import { handleSchedule } from '@vercel/schedules';
import { inboxTurn } from '@/lib/inbox';
import { tick } from '@/lib/phone-calls';
import { loadStoredKeys } from '@/lib/stored-keys';

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

/** Every quarter of an hour: reports, calls and new emails. Vercel keeps it private, so it has no address and needs no secret. It may run twice: the database decides what is still to do. */
export const POST = handleSchedule(async () => {
  await loadStoredKeys();
  console.log('tick', JSON.stringify({ ...(await tick()), mails: await inboxTurn() }));
});
