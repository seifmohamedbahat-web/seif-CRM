// The ear of Seifo. It runs on the browser's audio thread, so it also hears while the window is behind other windows.
// It keeps the sound of the sentence being said, and tells the page when somebody starts, pauses and stops. Nothing leaves the page from here.
const RATE = 16000, MOST = 45 * RATE, KEEP = 50 * RATE, BEFORE = 0.4 * RATE, AFTER = 0.25 * RATE; // the page opens it at 16,000 samples a second
const PAUSE = 0.45 * RATE, END = 1.05 * RATE, LONG_ENOUGH = 0.13 * RATE;

class Ear extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ring = new Int16Array(KEEP); this.now = 0; this.floor = 0.003; this.recent = 0;
    this.quiet();
    this.port.onmessage = (e) => { if (e.data === 'fresh') { this.quiet(); this.from = this.now; } };
    this.from = 0;
  }
  quiet() { this.talking = false; this.paused = false; this.recent = 0; this.first = 0; this.start = 0; this.last = 0; }
  finish() {
    const to = Math.min(this.now, this.last + AFTER), n = to - this.start, pcm = new Int16Array(n);
    for (let i = 0; i < n; i++) pcm[i] = this.ring[(this.start + i) % KEEP];
    this.port.postMessage({ t: 'end', ms: (1000 * (this.last - this.first)) / RATE, pcm }, [pcm.buffer]);
    this.quiet(); this.from = this.now;
  }
  process(inputs) {
    const x = inputs[0] && inputs[0][0];
    if (!x) return true;
    let sum = 0;
    for (let i = 0; i < x.length; i++) { const v = Math.max(-1, Math.min(1, x[i])); this.ring[(this.now + i) % KEEP] = v * 32767; sum += v * v; }
    this.now += x.length;
    const level = Math.sqrt(sum / x.length), loud = level > Math.max(0.01, this.floor * 3);
    // What is always there, like a fan, becomes the floor within a few seconds. It sinks quickly, so a quiet room is learned at once.
    this.floor += (level - this.floor) * (level < this.floor ? 0.05 : loud ? 0.0008 : 0.004);
    if (loud) {
      if (!this.recent) this.first = this.now - x.length;
      this.recent = Math.min(this.recent + x.length, LONG_ENOUGH * 2); this.last = this.now;
      if (!this.talking && this.recent >= LONG_ENOUGH) { this.talking = true; this.start = Math.max(this.from, this.first - BEFORE, 0); this.port.postMessage({ t: 'start' }); }
      this.paused = false;
    } else if (!this.talking) this.recent = Math.max(0, this.recent - x.length / 2); // a click is over before it counts as a voice
    if (!this.talking) return true;
    const still = this.now - this.last;
    if (!this.paused && still >= PAUSE) { this.paused = true; this.port.postMessage({ t: 'pause', ms: (1000 * (this.last - this.first)) / RATE }); }
    if (still >= END || this.now - this.start >= MOST) this.finish();
    return true;
  }
}
registerProcessor('seifo-ear', Ear);
