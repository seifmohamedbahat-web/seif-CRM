// The ear on the audio thread (public/ear.js): when does somebody start and stop talking, and which sound goes out? Made-up sound, no microphone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

type Event = { t: 'start' | 'end' | 'sound'; pcm?: Int16Array };
function ear() {
  let Made: any;
  class Base { port = { onmessage: null as any, out: [] as Event[], postMessage(m: Event) { this.out.push(m); } }; }
  runInNewContext(readFileSync('public/ear.js', 'utf8'), { AudioWorkletProcessor: Base, registerProcessor: (_: string, c: unknown) => { Made = c; }, sampleRate: 16000, Int16Array, Float32Array, Math });
  const e = new Made();
  let seed = 7, t = 0;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const feed = (secs: number, f: () => number) => { for (let n = Math.round((secs * 16000) / 128); n > 0; n--) e.process([[Float32Array.from({ length: 128 }, f)]]); };
  return {
    /** Plays seconds of sound with a loudness into it, 128 samples at a time as the browser does. */
    play: (secs: number, loud: number) => feed(secs, () => noise() * loud * 1.73),
    tone: (secs: number, hz: number, loud: number) => feed(secs, () => Math.sin((2 * Math.PI * hz * t++) / 16000) * loud),
    out: e.port.out as Event[], tell: (m: unknown) => e.port.onmessage({ data: m }),
    sound: () => { const all = (e.port.out as Event[]).filter((x) => x.pcm).flatMap((x) => [...x.pcm!]); return all; },
  };
}
const kinds = (l: Event[]) => l.filter((x) => x.t !== 'sound').map((x) => x.t).join(' ');
const loudness = (a: number[]) => Math.sqrt(a.reduce((n, x) => n + (x / 32767) ** 2, 0) / a.length);

test('nothing goes out in a quiet room, and a sentence goes out from just before its first word until a silence after it', () => {
  const e = ear(); e.play(3, 0.002); assert.equal(e.out.length, 0);
  e.play(0.9, 0.1); assert.equal(kinds(e.out), 'start'); assert.ok(e.sound().length / 8000 > 0.8, 'it is sent while it is being said');
  e.play(2, 0.002); assert.equal(kinds(e.out), 'start end');
  const secs = e.sound().length / 8000; assert.ok(secs > 0.9 + 0.3 + 0.6 && secs < 2.1, `${secs} s went out, at 8,000 samples a second`);
  const n = e.out.length; e.play(3, 0.002); assert.equal(e.out.length, n);
});
test('Seifo learns quickly that a sentence is over', () => {
  const e = ear(); e.play(1, 0.002); e.play(1, 0.1); e.play(0.9, 0.002); assert.equal(kinds(e.out), 'start end', 'less than a second after the last word');
});
test('a short pause inside a sentence does not end it', () => {
  const e = ear(); e.play(1, 0.002); e.play(0.8, 0.1); e.play(0.6, 0.002); e.play(1.2, 0.1); e.play(1.5, 0.002);
  assert.equal(kinds(e.out), 'start end'); assert.ok(e.sound().length / 8000 > 2.7);
});
test('clicks and a steady fan are not speech', () => {
  const e = ear(); e.play(1, 0.002); for (let i = 0; i < 6; i++) { e.play(0.03, 0.4); e.play(0.6, 0.002); } assert.equal(e.out.length, 0);
  const fan = ear(); fan.play(12, 0.03); assert.equal(fan.out.filter((x) => x.t === 'start').length <= 1, true); fan.out.length = 0; fan.play(20, 0.03); assert.equal(fan.out.length, 0, 'the ear got used to the fan');
  fan.play(1, 0.25); fan.play(2, 0.03); assert.equal(kinds(fan.out), 'start end', 'and still hears somebody over it');
});
test('while Seifo speaks, what comes back from the speakers is not an answer, but somebody who talks over it is heard', () => {
  const e = ear(); e.play(2, 0.002); e.tell({ speaking: true }); e.play(3, 0.018); assert.equal(e.out.length, 0);
  e.play(1, 0.12); assert.equal(kinds(e.out), 'start'); e.tell({ speaking: false }); e.play(2, 0.002); assert.equal(kinds(e.out), 'start end');
  e.play(1, 0.018); assert.equal(kinds(e.out), 'start end start', 'a soft voice counts again when Seifo is quiet');
});
test('half the data, and the voice is still clean', () => {
  const low = ear(); low.play(1, 0.002); low.tone(1, 1000, 0.3); const l = loudness(low.sound().slice(4000, 8000)); assert.ok(Math.abs(l - 0.212) < 0.02, `1 kHz stays as loud as it was: ${l}`);
  const high = ear(); high.play(1, 0.002); high.tone(1, 6500, 0.3); const h = loudness(high.sound().slice(4000, 8000)); assert.ok(h < 0.02, `what does not fit is taken out instead of turning into noise: ${h}`);
});
