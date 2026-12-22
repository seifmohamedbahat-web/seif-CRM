// Which sentences wake Seifo, and which spoken words count as a yes. No network, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksNews, heardWake, heardWakeUp, isBye, saidNo, saidYes } from '../src/lib/wake';
import { spokenParts } from '../src/lib/spoken';

test('"Hey Seif" alone wakes, in every way speech recognition writes it', () => {
  for (const t of ['Hey Seif', 'hey safe', 'Hi Saif', 'هي سيف', 'هاي سيف', 'هيه سيف', 'هاى سيف', 'هاي صيف', 'هايسيف', 'هي سيف.', 'ok seif', 'اوكي سيف', 'يا سيفو', 'Hey Seifo', 'سيفو', 'طب بص هاي سيف', /* how Chrome really wrote it down */ 'hi safe', 'high safe', 'Hey Scythe', 'Hey Scif']) assert.equal(heardWake(t), '', t);
});
test('what is said after the name is the command', () => {
  assert.equal(heardWake('هي سيف افتح كروم'), 'افتح كروم'); assert.equal(heardWake('Hey Seif, open Chrome'), 'open Chrome'); assert.equal(heardWake('يا سيفو ابعت العرض'), 'ابعت العرض');
});
test('people who call Seif, or talk about him, do not wake it', () => {
  for (const t of ['يا سيف تعالى', 'سيف نزل', 'Seif is here', 'save the file', 'it is safe', 'صيف حار', 'هي سيفها حلو', 'هي راحت', 'hey Steve']) assert.equal(heardWake(t), null, t);
});
test('"wake up" still reads the news', () => {
  for (const t of ['Hey Seif wake up', 'هي سيف ويك اب', 'اصحى يا سيف']) assert.equal(heardWakeUp(t), true, t);
  assert.equal(heardWakeUp('هي سيف'), false); assert.equal(asksNews('إيه الأخبار؟'), true);
});
test('only a plain yes confirms, and only a plain no cancels', () => {
  for (const t of ['أيوه', 'ايوة.', 'اه', 'آه تمام', 'أيوه اعملها', 'موافق', 'yes', 'Yes, do it.', 'ok', 'تمام']) assert.equal(saidYes(t), true, t);
  for (const t of ['أيوه بس غير الاسم الأول', 'yes but change the price', 'لا', 'مش عارف', 'ابعتها لأحمد', '']) assert.equal(saidYes(t), false, t);
  for (const t of ['لا', 'لأ', 'لا شكرا', 'no', 'cancel', 'إلغاء', 'بلاش']) assert.equal(saidNo(t), true, t);
  assert.equal(saidNo('لا ابعتها بكرة'), false);
});
test('saying goodbye ends the conversation', () => {
  for (const t of ['خلاص', 'شكرا', 'شكراً يا سيفو', 'خلاص شكرا', 'bye', 'thanks', "that's all", 'مع السلامة']) assert.equal(isBye(t), true, t);
  for (const t of ['خلاص ابعت الإيميل', 'thanks, now open Chrome']) assert.equal(isBye(t), false, t);
});
test('a spoken answer starts with a short piece, and links and marks are not read out', () => {
  const p = spokenParts('**تمام يا سيف.** عندك 3 متابعات النهارده، أهمهم عيادة النور. ' + 'تفاصيل كتير هنا. '.repeat(40) + 'https://example.test/x');
  assert.equal(p[0], 'تمام يا سيف. عندك 3 متابعات النهارده، أهمهم عيادة النور.'); assert.ok(p.length >= 3); assert.ok(p.every((x) => x.length <= 420)); assert.ok(!p.join(' ').includes('http') && !p.join(' ').includes('*'));
  assert.deepEqual(spokenParts('  '), []); assert.deepEqual(spokenParts('Done.'), ['Done.']); assert.deepEqual(spokenParts('Version 2.5 is ready'), ['Version 2.5 is ready']);
});
