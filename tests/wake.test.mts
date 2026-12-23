// Which sentences wake Seifo, and which spoken words count as a yes. No network, no database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksNews, claimsDone, heardWake, heardWakeUp, isBye, saidNo, saidYes, unclearYes, stuck } from '../src/lib/wake';
import { spokenParts } from '../src/lib/spoken';

test('"Hey Seif" alone wakes, in every way speech recognition writes it', () => {
  for (const t of ['Hey Seif', 'hey safe', 'Hi Saif', 'هي سيف', 'هاي سيف', 'هيه سيف', 'هاى سيف', 'هاي صيف', 'هايسيف', 'هي سيف.', 'ok seif', 'اوكي سيف', 'يا سيفو', 'Hey Seifo', 'سيفو', 'طب بص هاي سيف', /* how Chrome really wrote it down */ 'hi safe', 'high safe', 'Hey Scythe', 'Hey Scif']) assert.equal(heardWake(t), '', t);
});
test('what is said after the name is the command', () => {
  assert.equal(heardWake('هي سيف افتح كروم'), 'افتح كروم'); assert.equal(heardWake('Hey Seif, open Chrome'), 'open Chrome'); assert.equal(heardWake('يا سيفو ابعت العرض'), 'ابعت العرض');
});
test('the owner calls it «يا سيف» too, however it is written down', () => {
  for (const t of ['يا سيف', 'ازيك يا سيف', 'إزيك يا سيف؟', 'ازيك سيف', 'عامل ايه يا سيف', 'صباح الخير يا سيف', 'yo Seif', 'ya Seif', 'ya safe', 'yeah Seif', 'Izzayak ya Seif', 'hey ya Seif']) assert.equal(heardWake(t), '', t);
  assert.equal(heardWake('يا سيف افتح الفواتير'), 'افتح الفواتير');
});
test('people who talk about Seif do not wake it', () => {
  for (const t of ['سيف نزل', 'Seif is here', 'save the file', 'it is safe', 'صيف حار', 'هي سيفها حلو', 'هي راحت', 'hey Steve']) assert.equal(heardWake(t), null, t);
});
test('a listener that writes the name over and over has made it up, so nothing wakes', () => {
  const loop = `Seifo ${'hey Seif '.repeat(32)}`.trim(); // what the ear inside Chrome wrote in a quiet room
  for (const t of [loop, 'hey Seif hey Seif hey Seif', `${loop} wake up`]) { assert.equal(stuck(t), true, t); assert.equal(heardWake(t), null, t); assert.equal(heardWakeUp(t), false, t); }
  assert.notEqual(heardWake('hey Seif, hey Seif'), null, 'called twice is still called'); assert.notEqual(heardWake('hey Seif, is it safe to save the file and close the safe'), null, 'words that only sound like the name do not count');
});
test('"wake up" still reads the news', () => {
  for (const t of ['Hey Seif wake up', 'هي سيف ويك اب', 'اصحى يا سيف']) assert.equal(heardWakeUp(t), true, t);
  assert.equal(heardWakeUp('هي سيف'), false); assert.equal(asksNews('إيه الأخبار؟'), true);
});
test('only a plain yes confirms, and only a plain no cancels', () => {
  for (const t of ['أيوه', 'ايوة.', 'اه', 'آه تمام', 'أيوه اعملها', 'موافق', 'yes', 'Yes, do it.', 'ok', 'تمام', 'ايوه، احجزه.', 'أيوه يا سيفو احجزها بقى', 'تمام انشره', 'اه ابعتها دلوقتي', 'yes, book it', 'yes please send it now', 'يا', 'يا.', 'يس', 'يس يا سيفو']) assert.equal(saidYes(t), true, t); // a short "yes" is often written down as «يا»
  for (const t of ['أيوه بس غير الاسم الأول', 'yes but change the price', 'لا', 'مش عارف', 'ابعتها لأحمد', 'أيوه احجزه الساعة ستة', 'تمام مش هينفع', 'يا سيفو', 'يا سيف', 'يا باشا', '']) assert.equal(saidYes(t), false, t);
  for (const t of ['وقف', 'اقف يا سيفو', 'استنى', 'stop']) assert.equal(saidNo(t), true, t);
  for (const t of ['لا', 'لأ', 'لا شكرا', 'no', 'cancel', 'إلغاء', 'بلاش', 'لا خلاص', 'لا مش عايز', 'لأ ما تبعتهاش', 'not now']) assert.equal(saidNo(t), true, t);
  assert.equal(saidNo('لا ابعتها بكرة'), false);
  for (const t of ['أيوه بس غير الاسم الأول', 'أيوه احجزه الساعة ستة', 'yes but change the price']) assert.equal(unclearYes(t), true, t);
  for (const t of ['أيوه', 'خليها الساعة ستة', 'لا']) assert.equal(unclearYes(t), false, t);
});
test('saying goodbye ends the conversation', () => {
  for (const t of ['خلاص', 'شكرا', 'شكراً يا سيفو', 'خلاص شكرا', 'bye', 'thanks', "that's all", 'مع السلامة', 'لا خلاص، شكرا يا سيفو.', 'تمام شكرا', 'no thanks']) assert.equal(isBye(t), true, t);
  for (const t of ['خلاص ابعت الإيميل', 'thanks, now open Chrome', 'لا', 'تمام', 'يا سيفو']) assert.equal(isBye(t), false, t);
});
test('a spoken answer starts with a short piece, and links and marks are not read out', () => {
  const p = spokenParts('**تمام يا سيف.** عندك 3 متابعات النهارده، أهمهم عيادة النور. ' + 'تفاصيل كتير هنا. '.repeat(40) + 'https://example.test/x');
  assert.equal(p[0], 'تمام يا سيف. عندك 3 متابعات النهارده، أهمهم عيادة النور.'); assert.ok(p.length >= 3); assert.ok(p.every((x) => x.length <= 420)); assert.ok(!p.join(' ').includes('http') && !p.join(' ').includes('*'));
  assert.deepEqual(spokenParts('  '), []); assert.deepEqual(spokenParts('Done.'), ['Done.']); assert.deepEqual(spokenParts('Version 2.5 is ready'), ['Version 2.5 is ready']);
});
test('a sentence that claims that something is sent, booked or deleted is told from one that only talks about it', () => {
  for (const t of ['تم إرسال الرسالة للعميل بنجاح', 'تمام، اتبعتت.', 'اتحجز!', 'خلاص بعتها', 'الميتنج اتحجز بكرة', 'تم الحجز', 'اتمسحت خلاص', 'دوست على الزرار', "Done, it's sent.", "I've sent it", 'Sent.', 'The email has been sent', 'I just booked it', 'It is published now']) assert.equal(claimsDone(t), true, t);
  for (const t of ['تمام، أبعتها؟', 'الرسالة جاهزة للإرسال، أبعتها؟', 'لسه ما اتبعتتش. أبعتها؟', 'هبعت الإيميل لدكتور أحمد، تمام؟', 'كتبت الملاحظة. أدوس إرسال؟', 'ثواني', 'لما تقول آه هتتبعت', 'لو قلت آه اتبعت على طول', "It's ready. Shall I send it?", "It's not sent yet. Shall I?", 'Nothing was sent so far', 'It will be sent after your yes', 'Once it is sent I will tell you']) assert.equal(claimsDone(t), false, t);
});
