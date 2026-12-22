// The ear on the audio thread (public/ear.js): when does somebody start and stop talking, and which sound is kept? Made-up sound, no microphone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

type Event = { t: 'start' | 'pause' | 'end'; ms?: number; pcm?: Int16Array };
function ear() {
  let Made: any;
  class Base { port = { onmessage: null as any, out: [] as Event[], postMessage(m: Event) { this.out.push(m); } }; }
  runInNewContext(readFileSync('public/ear.js', 'utf8'), { AudioWorkletProcessor: Base, registerProcessor: (_: string, c: unknown) => { Made = c; }, sampleRate: 16000, Int16Array, Float32Array, Math });
  const e = new Made();
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  /** Plays seconds of sound with a loudness into it, 128 samples at a time as the browser does. */
  const play = (secs: number, loud: number) => { for (let n = Math.round((secs * 16000) / 128); n > 0; n--) e.process([[Float32Array.from({ length: 128 }, () => noise() * loud * 1.73)]]); };
  return { play, out: e.port.out as Event[], tell: (m: unknown) => e.port.onmessage({ data: m }) };
}
const kinds = (l: Event[]) => l.map((x) => x.t).join(' ');

test('a sentence is noticed when it starts, at the first pause and at its end, and all of it is kept', () => {
  const e = ear(); e.play(2, 0.002); assert.equal(kinds(e.out), '');
  e.play(0.9, 0.1); assert.equal(kinds(e.out), 'start');
  e.play(0.6, 0.002); assert.equal(kinds(e.out), 'start pause'); assert.ok(Math.abs(e.out[1].ms! - 900) < 120, `the voice lasted ${e.out[1].ms} ms`);
  e.play(0.8, 0.002); assert.equal(kinds(e.out), 'start pause end');
  const secs = e.out[2].pcm!.length / 16000; assert.ok(secs > 1.2 && secs < 2.1, `${secs} s were kept: the sentence and a little before and after it`);
});
test('a short pause inside a sentence does not cut it', () => {
  const e = ear(); e.play(1, 0.002); e.play(0.8, 0.1); e.play(0.7, 0.002); e.play(1.2, 0.1); e.play(1.5, 0.002);
  assert.equal(e.out.filter((x) => x.t === 'end').length, 1); assert.ok(e.out.at(-1)!.pcm!.length / 16000 > 2.7);
});
test('clicks and a steady fan are not speech', () => {
  const e = ear(); e.play(1, 0.002); for (let i = 0; i < 6; i++) { e.play(0.03, 0.4); e.play(0.6, 0.002); } assert.equal(kinds(e.out), '');
  const fan = ear(); fan.play(12, 0.03); assert.equal(fan.out.filter((x) => x.t === 'start').length <= 1, true); fan.out.length = 0; fan.play(20, 0.03); assert.equal(kinds(fan.out), '', 'the ear got used to the fan');
  fan.play(1, 0.25); fan.play(1.5, 0.03); assert.equal(kinds(fan.out), 'start pause end', 'and still hears somebody over it');
});
test('"fresh" forgets what was heard, so Seifo does not hear itself', () => {
  const e = ear(); e.play(1, 0.002); e.play(0.6, 0.1); e.tell('fresh'); e.play(1.5, 0.002); assert.equal(kinds(e.out), 'start');
  e.play(0.6, 0.1); e.play(1.5, 0.002); assert.equal(kinds(e.out), 'start start pause end'); assert.ok(e.out.at(-1)!.pcm!.length / 16000 < 1.7);
});
test('somebody who never stops is cut after 45 seconds', () => {
  const e = ear(); e.play(1, 0.002); for (let i = 0; i < 100; i++) { e.play(0.4, 0.1); e.play(0.1, 0.002); }
  assert.ok(e.out.filter((x) => x.t === 'end').length >= 1); assert.ok(e.out.find((x) => x.t === 'end')!.pcm!.length <= 16000 * 46);
});
