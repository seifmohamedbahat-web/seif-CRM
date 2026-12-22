// The live conversation, step by step. The test plays Google and the page; no sound, no browser, no internet.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { conversation, opening, type Answer, type Hands, wavOf } from '../src/lib/live-talk';

const later = (ms = 0) => new Promise((r) => setTimeout(r, ms));
/** Waits for it as long as a busy computer needs, instead of a fixed time. */
const until = async (is: () => boolean) => { for (let i = 0; i < 300 && !is(); i++) await later(10); };
let straight: boolean[], sent: any[], log: string[], turns: any[], answers: Record<string, Answer | Promise<Answer>>, waits: boolean;
const hands: Hands = {
  send: (o) => { sent.push(o); }, play: () => { log.push('sound'); }, hush: () => { log.push('hush'); }, show: (o) => { if (o.state) log.push(o.state); },
  run: async (name, _args, now) => { log.push('run ' + name); straight.push(now); return answers[name] ?? { ok: true, result: {} }; },
  waiting: () => (waits ? 'approve_message' : null), yes: async () => { log.push('YES'); waits = false; return 'Send the email: done.'; }, no: () => { log.push('NO'); waits = false; },
  turn: (heard, said, steps) => { turns.push({ heard, said, steps }); if (steps.some((s) => s.confirm)) waits = true; }, bye: () => { log.push('bye'); },
};
const c = () => conversation(hands, 20);
const hears = (text: string) => ({ serverContent: { inputTranscription: { text } } }), says = (text: string) => ({ serverContent: { outputTranscription: { text }, modelTurn: { parts: [{ inlineData: { data: 'AAAA' } }] } } }), over = { serverContent: { turnComplete: true } };
const tool = (name: string, args = {}, id = name) => ({ toolCall: { functionCalls: [{ id, name, args }] } });
const replies = () => sent.filter((o) => o.toolResponse).flatMap((o) => o.toolResponse.functionResponses), notes = () => sent.filter((o) => o.clientContent).map((o) => o.clientContent.turns.at(-1).parts[0].text);
beforeEach(() => { straight = []; sent = []; log = []; turns = []; answers = {}; waits = false; });

test('what was said before goes along, short, with the time and the page', () => {
  const o = opening([...Array.from({ length: 30 }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, content: `old ${i} ` + 'x'.repeat(2000) })), { role: 'assistant', content: 'The demo of Nour Clinic is ready' }], 'Leads', new Date('2026-12-22T20:10:00Z')) as any;
  const text = JSON.stringify(o); assert.match(text, /The demo of Nour Clinic is ready/); assert.ok(!text.includes('old 3 ')); assert.ok(text.length < 9000, `${text.length}`);
  assert.equal(o.clientContent.turnComplete, true); assert.match(o.clientContent.turns.at(-1).parts[0].text, /^\[CRM\].*22:10.*Leads/s); assert.equal(o.clientContent.turns[0].role, 'user');
});
test('the numbers of the moment go along, so a simple question needs no tool', () => {
  const o = opening([], 'Leads', new Date('2026-12-22T20:10:00Z'), 'Meetings tomorrow: 2, at 12:00 and 15:30.') as any, t = o.clientContent.turns.at(-1).parts[0].text;
  assert.match(t, /Meetings tomorrow: 2/); assert.match(t, /without a tool/i); assert.doesNotMatch((opening([], 'Leads') as any).clientContent.turns.at(-1).parts[0].text, /without a tool/i);
});
test('a question, a tool and an answer become one exchange', async () => {
  const t = c(); answers.crm_overview = { ok: true, result: { leads: 90 } };
  t.receive(hears('عندي كام ')); t.receive(hears('ليد؟')); t.receive(tool('crm_overview')); t.receive(over); await later(5);
  assert.deepEqual(replies(), [{ id: 'crm_overview', name: 'crm_overview', response: { ok: true, result: { leads: 90 } } }]); assert.equal(turns.length, 0, 'the end of a tool call is not the end of the answer');
  t.receive(says('عندك ')); t.receive(says('90 ليد.')); t.receive(over);
  assert.deepEqual(turns, [{ heard: 'عندي كام ليد؟', said: 'عندك 90 ليد.', steps: [{ tool: 'crm_overview', args: {}, ok: true, result: { leads: 90 } }] }]); assert.ok(log.includes('thinking') && log.includes('speaking'));
});
test('the page tells the CRM whether something was read since the owner spoke', async () => {
  const t = c(); t.receive(hears('افتح كروم وهات يوتيوب')); t.receive(tool('computer_open_app')); await later(5); t.receive(tool('computer_do')); await later(5); t.receive(tool('list_replies')); await later(5); t.receive(tool('computer_do', {}, 'again')); await later(5);
  assert.deepEqual(straight, [true, true, false, false]); t.receive(says('تمام')); t.receive(over); t.receive(hears('شغل مزيكا')); t.receive(tool('computer_do', {}, 'new')); await later(5); assert.equal(straight.at(-1), true, 'a new wish. What was read before is known to the page');
});
test('a task that stopped before its last button leads to the next question, and the yes presses only that', async () => {
  const t = c(); answers.computer_do = { ok: true, result: { done: false, stopped_before: 'Send' }, next: { tool: 'computer_press', args: {}, confirm: 'Press “Send”' } };
  t.receive(hears('ابعت لأحمد أنا جاي')); t.receive(tool('computer_do')); await later(5); t.receive(says('كتبتها. أبعتها؟')); t.receive(over);
  assert.deepEqual(turns[0].steps.map((s: any) => [s.tool, s.confirm]), [['computer_do', undefined], ['computer_press', 'Press “Send”']]); t.receive(hears('أيوه')); await until(() => log.includes('YES')); assert.ok(log.includes('YES'));
});
test('something that sends waits, and runs only after the page heard a yes', async () => {
  const t = c(); answers.approve_message = { ok: true, result: 'NOT RUN YET', waiting: 'Send the email' };
  t.receive(hears('ابعت الايميل')); t.receive(tool('approve_message', { id: 7 })); t.receive(over); await later(5); t.receive(says('أبعت الإيميل لعيادة النور؟')); t.receive(over);
  assert.equal(turns[0].steps[0].confirm, 'Send the email'); assert.ok(!log.includes('YES'));
  t.receive(hears('أيوه، بس غير السعر')); await later(40); assert.ok(!log.includes('YES'), 'a yes with a new wish is not a yes');
  assert.match(notes().at(-1)!, /^\[CRM\].*nothing was done/i, 'the voice is told, so it cannot claim that it is done');
  t.receive(says('أغيره لكام؟')); t.receive(over);
  waits = true; t.receive(hears('أيوه، ابعته')); t.receive(tool('approve_message', { id: 7, user_confirmed: true })); await later(40);
  assert.equal(log.filter((l) => l === 'YES').length, 1); assert.equal(log.filter((l) => l === 'run approve_message').length, 1, 'the model may not start it a second time'); assert.match(notes().at(-1)!, /^\[CRM\].*Send the email: done\./);
});
test('after a yes Seifo says nothing of its own until the CRM is done, so it never claims something that did not happen', async () => {
  const t = c(); waits = true; let done = (_: string) => {}; const was = hands.yes; hands.yes = () => new Promise((r) => { done = r; });
  t.receive(hears('أيوه، احجزه')); await later(40); log = [];
  t.receive(says('تمام، اتحجز!')); assert.ok(!log.includes('sound')); done('Book this meeting: the calendar did not answer'); await later(5);
  t.receive(says(' واللينك جاهز')); assert.ok(!log.includes('sound'), 'the rest of that sentence is not said either'); t.receive({ serverContent: { interrupted: true } }); assert.equal(turns.length, 0);
  assert.match(notes().at(-1)!, /did not answer/); t.receive(says('الكالندر مردش، أجرب تاني؟')); assert.ok(log.includes('sound')); t.receive(over); assert.equal(turns[0].said, 'الكالندر مردش، أجرب تاني؟');
  hands.yes = async () => 'Done.'; waits = true; t.receive(hears('أيوه')); await later(40); t.receive(says('اتحجز')); assert.ok(log.filter((l) => l === 'sound').length === 2, 'nothing was being said when the outcome came, so the answer is heard'); t.receive(over);
  hands.yes = () => new Promise((r) => { done = r; }); waits = true; log = []; t.receive(hears('أيوه')); await later(40); t.receive(says('تمام')); done('Done.'); await later(5); t.receive(over); t.receive(says('اتبعت')); assert.ok(log.includes('sound'), 'also when that sentence simply ended');
  t.receive(over); waits = true; log = []; t.receive(hears('أيوه')); await later(40); t.receive({ serverContent: { interrupted: true } }); t.receive(says('اتبعت')); assert.ok(!log.includes('sound'), 'talking in between changes nothing: the CRM is not done yet'); hands.yes = was;
});
test('a yes that comes before Seifo asked does not count, and Seifo cannot claim that it is done', async () => {
  const t = c(); answers.create_meeting = { ok: true, result: 'NOT RUN YET', waiting: 'Book this meeting' };
  t.receive(hears('احجز ميتنج مع دكتور أحمد بكرة')); t.receive(tool('create_meeting')); await later(5); // on a slow line the next words are already on their way
  t.receive(hears('أيوه، احجزه.')); log = [];
  t.receive(says('تمام، اتحجز!')); assert.ok(!log.includes('sound'), 'it answered the yes on its own'); assert.match(notes().at(-1)!, /^\[CRM\].*nothing was done/i);
  t.receive({ serverContent: { interrupted: true } }); t.receive(says('هحجز مع دكتور أحمد بكرة الساعة خمسة، أأكد؟')); assert.ok(log.includes('sound')); t.receive(over);
  assert.ok(!log.includes('YES')); assert.equal(turns.length, 1); assert.equal(turns[0].said, 'هحجز مع دكتور أحمد بكرة الساعة خمسة، أأكد؟'); assert.equal(turns[0].steps[0].confirm, 'Book this meeting');
  t.receive(hears('أيوه')); await until(() => log.includes('YES')); await later(5); assert.equal(log.filter((l) => l === 'YES').length, 1, 'now it counts');
});
test('after a yes with a new wish in it, the claim that it is done is not heard either', async () => {
  const t = c(); waits = true; t.receive(hears('أيوه، بس خليها ستة')); t.receive(says('تمام، اتبعت.')); assert.ok(!log.includes('sound')); assert.match(notes().at(-1)!, /nothing was done/i);
  t.receive({ serverContent: { interrupted: true } }); t.receive(says('أغيرها لستة وأبعت؟')); assert.ok(log.includes('sound'));
});
test('a no cancels it', async () => {
  const t = c(); waits = true; t.receive(hears('لأ')); await later(40);
  assert.ok(log.includes('NO') && !log.includes('YES') && !log.includes('bye'));
  waits = true; t.receive(hears('لا خلاص شكراً')); await until(() => log.includes('bye')); assert.equal(log.filter((l) => l === 'NO').length, 2); assert.ok(log.includes('bye'), 'and it was a goodbye too');
});
test('when you talk over Seifo it is quiet at once, and what it had said is kept', () => {
  const t = c(); t.receive(hears('مين الليدز الجداد؟')); t.receive(says('أول واحد هو')); t.receive({ serverContent: { interrupted: true } });
  assert.ok(log.includes('hush')); assert.equal(turns[0].said, 'أول واحد هو');
  t.receive(hears('خلاص قولي العدد بس')); t.receive(says('سبعة')); t.receive(over); assert.deepEqual(turns[1], { heard: 'خلاص قولي العدد بس', said: 'سبعة', steps: [] });
});
test('"it is sent" is not heard while it still waits for a yes, or while it is still being done', async () => {
  const t = c(); answers.approve_outreach = { ok: true, result: 'NOT RUN YET', waiting: 'Send the email' };
  t.receive(hears('ابعت الايميل')); t.receive(tool('approve_outreach')); await later(5); assert.deepEqual(replies()[0].response, { done: false, waiting_for: 'a yes from the owner', result: 'NOT RUN YET' }); log = [];
  t.receive(says('تم إرسال ')); assert.ok(log.includes('hush') && !log.includes('sound')); t.receive(says('الرسالة بنجاح.')); assert.ok(!log.includes('sound')); assert.match(notes().at(-1)!, /^\[CRM\].*nothing was done/i);
  t.receive({ serverContent: { interrupted: true } }); t.receive(says('الإيميل جاهز، أبعته؟')); assert.ok(log.includes('sound')); t.receive(over); assert.deepEqual([turns.length, turns[0].said, turns[0].steps[0].confirm], [1, 'الإيميل جاهز، أبعته؟', 'Send the email']);
  waits = true; t.receive(hears('أيوه')); await until(() => log.includes('YES')); await later(5); log = []; t.receive(says('اتبعت خلاص.')); assert.ok(log.includes('sound'), 'after the yes it is true'); t.receive(over);
  const u = c(); let end = (_: Answer) => {}; answers.computer_do = new Promise((r) => { end = r; }); u.receive(hears('ابعت لأحمد')); u.receive(tool('computer_do', {}, 'd1')); await later(5); log = []; u.receive(says('بعتها.')); assert.ok(!log.includes('sound')); end({ ok: true, result: {} }); await later(5);
});
test('the outcome is told in the language of the conversation, also after a short "ok"', async () => {
  for (const [wish, yes, tongue] of [['Send the email to Mona now', 'Yes.', 'English'], ['ابعت الإيميل لمنى دلوقتي', 'ok', 'Egyptian Arabic']]) {
    const t = c(); t.receive(hears(wish)); t.receive(says('?')); t.receive(over); waits = true; log = []; t.receive(hears(yes)); await until(() => log.includes('YES')); await later(5); assert.match(notes().at(-1)!, new RegExp(`done\\. Answer in ${tongue}\\.$`));
  }
  const n = c(); n.tell('News'); assert.equal(notes().at(-1), '[CRM] News', 'nobody has spoken yet');
});
test('"stop" while he works on the laptop ends the work, not the conversation', async () => {
  for (const stop of ['وقف', 'stop', 'كفاية كده']) {
    log = []; let end = (_: Answer) => {}; const t = c(); answers.computer_do = new Promise((r) => { end = r; }); t.receive(hears('اكتب جواب طويل')); t.receive(tool('computer_do')); await later(5);
    t.receive(hears(stop)); await until(() => log.includes('run computer_stop')); assert.ok(log.includes('run computer_stop'), stop); end({ ok: true, result: { done: false, why: 'The owner said stop.' } }); await later(5); assert.equal(replies().at(-1).response.result.why, 'The owner said stop.');
    t.receive(says('وقفت.')); t.receive(over); await later(100); assert.ok(!log.includes('bye'), stop);
  }
});
test('when Google calls off a task on the laptop that is already running, its outcome is told all the same', async () => {
  const t = c(); let end = (_: Answer) => {}; answers.computer_do = new Promise((r) => { end = r; }); t.receive(hears('ابعت لأحمد')); t.receive(tool('computer_do', {}, 'd1')); t.receive({ toolCallCancellation: { ids: ['d1'] } });
  end({ ok: true, result: { done: false, stopped_before: 'Send' }, next: { tool: 'computer_press', args: {}, confirm: 'Press “Send”' } }); await later(5); assert.equal(replies().length, 0); assert.match(notes().at(-1)!, /^\[CRM\].*Send/);
  t.receive(says('كتبتها. أبعتها؟')); t.receive(over); assert.equal(turns[0].steps.at(-1).confirm, 'Press “Send”');
});
test('the answer of a tool that was called off is not sent', async () => {
  const t = c(); answers.list_clients = later(10).then(() => ({ ok: true, result: [] }));
  t.receive(tool('list_clients', {}, 'a1')); t.receive({ toolCallCancellation: { ids: ['a1'] } }); await later(25); assert.equal(replies().length, 0);
});
test('a goodbye ends it after the last words, and also when nothing is said back', async () => {
  const t = c(); t.receive(hears('شكراً يا سيفو')); await later(30); assert.ok(!log.includes('bye')); t.receive(says('العفو')); t.receive(over); assert.ok(log.includes('bye'));
  log = []; const u = c(); u.receive(hears('باي')); await until(() => log.includes('bye')); assert.ok(log.includes('bye'));
});
test('a tool that breaks is told to the model instead of leaving it waiting', async () => {
  const t = c(); answers.list_clients = Promise.reject(new Error('The CRM did not answer')); t.receive(tool('list_clients')); await later(5);
  assert.deepEqual(replies()[0].response, { ok: false, result: 'The CRM did not answer' });
});
test('what was said while the line did not open is kept as a normal recording', () => {
  const w = Buffer.from(wavOf([new Int16Array([1, -2]), new Int16Array([300])], 8000));
  assert.deepEqual([w.toString('latin1', 0, 4), w.toString('latin1', 8, 16), w.readUInt32LE(4), w.length], ['RIFF', 'WAVEfmt ', w.length - 8, 50]);
  assert.deepEqual([w.readUInt16LE(20), w.readUInt16LE(22), w.readUInt32LE(24), w.readUInt32LE(28), w.readUInt16LE(34)], [1, 1, 8000, 16000, 16], 'plain sound, one channel');
  assert.deepEqual([w.toString('latin1', 36, 40), w.readUInt32LE(40), w.readInt16LE(44), w.readInt16LE(46), w.readInt16LE(48)], ['data', 6, 1, -2, 300]);
});
