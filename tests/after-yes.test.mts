// What Seifo says after a yes, and when a task on the laptop may begin without one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterYes, nothingRead } from '../src/lib/after-yes';

const did = (data: object) => ({ ok: true, data }), DO = 'Do this on your computer with the mouse and the keyboard';
test('he says what came out of it, not only "done"', () => {
  assert.deepEqual(afterYes('computer_do', DO, did({ done: true, said: 'الملاحظة اتحفظت' }), true), { ok: true, told: true, text: 'الملاحظة اتحفظت' });
  assert.equal(afterYes('send_email', 'Send the email to Mona', did({ sent: true }), false).text, 'Send the email to Mona: done.');
  const no = afterYes('send_email', 'Send the email to Mona', { ok: false, error: 'Gmail refused it' }, false); assert.deepEqual([no.ok, no.text], [false, 'Send the email to Mona: Gmail refused it']);
});
test('a task that stopped before its last button is not "done": that press is the next question', () => {
  const r = afterYes('computer_do', DO, did({ done: false, why: 'x', stopped_before: 'Send', in: 'Ahmed - WhatsApp' }), true);
  assert.deepEqual([r.ok, r.next], [true, { tool: 'computer_press', args: {}, confirm: 'Press “Send” in “Ahmed - WhatsApp”' }]); assert.match(r.text, /Send.*؟$/); assert.ok(!/تم|done/i.test(r.text));
  assert.match(afterYes('computer_do', DO, did({ done: false, stopped_before: 'Send', in: 'x' }), false).text, /ready.*Send.*\?$/); assert.equal(afterYes('computer_press', 'Press', did({ pressed: 'Send', in: 'x' }), false).text, 'Pressed “Send”.');
});
test('when he stopped for another reason he says it, in the language of the conversation', () => {
  const why = 'The owner moved the mouse, so the work stopped.', ar = afterYes('computer_do', DO, did({ done: false, why }), true), en = afterYes('computer_do', DO, did({ done: false, why }), false);
  assert.deepEqual([ar.ok, en.ok, ar.next], [false, false, undefined]); assert.match(ar.text, /الماوس/); assert.match(en.text, /moved the mouse/);
  assert.match(afterYes('computer_do', DO, did({ done: false, why: 'مش لاقي البرنامج' }), true).text, /مش لاقي البرنامج/); assert.match(afterYes('computer_do', DO, did({ done: false, why: 'The owner said stop.' }), true).text, /^وقفت زي ما قلت\.$/);
});
test('a task may begin at once only while nothing was read that other people wrote', () => {
  const s = (...t: string[]) => t.map((tool) => ({ tool }));
  assert.equal(nothingRead([], []), true); assert.equal(nothingRead(s('computer_open_app', 'computer_control'), s('computer_do', 'computer_press')), true);
  for (const t of ['list_replies', 'read_google_file', 'computer_look', 'computer_file', 'computer_window', 'computer_clipboard', 'search_leads']) { assert.equal(nothingRead(s(t), []), false, t); assert.equal(nothingRead([], s(t)), false, t); }
  assert.equal(nothingRead(s('computer_do'), []), false, 'one task does not start the next one by itself');
});
