// The ear of Seifo. It runs on the browser's audio thread, so it also hears while the window is behind other windows.
// Sound goes out only while somebody speaks, with half the samples, so a live conversation also works on a slow line.
const RATE = 16000, KEEP = 4 * RATE, BEFORE = 0.4 * RATE, END = 0.75 * RATE, LONG_ENOUGH = 0.13 * RATE, PIECE = 0.1 * RATE; // the page opens it at 16,000 samples a second
// Takes out everything above 4 kHz, which would turn into noise when every second sample is dropped.
const TAPS = 31, LOW = Array.from({ length: TAPS }, (_, i) => { const x = i - (TAPS - 1) / 2; return (x ? Math.sin((Math.PI * x) / 2) / (Math.PI * x) : 0.5) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (TAPS - 1))); });

class Ear extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ring = new Float32Array(KEEP); this.now = 0; this.sent = 0; this.floor = 0.003; this.recent = 0; this.first = 0; this.last = 0; this.talking = false; this.speaking = false;
    this.port.onmessage = (e) => { this.speaking = !!e.data.speaking; };
  }
  /** Sends what was heard so far, in pieces of a tenth of a second. */
  out() {
    for (; this.now - this.sent >= PIECE; this.sent += PIECE) {
      const pcm = new Int16Array(PIECE / 2);
      for (let i = 0; i < pcm.length; i++) {
        let v = 0;
        for (let k = 0; k < TAPS; k++) v += LOW[k] * this.ring[(this.sent + 2 * i - k + KEEP) % KEEP];
        pcm[i] = Math.max(-32768, Math.min(32767, v * 32767));
      }
      this.port.postMessage({ t: 'sound', pcm }, [pcm.buffer]);
    }
  }
  process(inputs) {
    const x = inputs[0] && inputs[0][0];
    if (!x) return true;
    let sum = 0;
    for (let i = 0; i < x.length; i++) { this.ring[(this.now + i) % KEEP] = x[i]; sum += x[i] * x[i]; }
    this.now += x.length;
    // While Seifo speaks, a little of its own voice comes back from the speakers. Only somebody who talks over it counts then.
    const level = Math.sqrt(sum / x.length), loud = level > Math.max(this.speaking ? 0.03 : 0.01, this.floor * (this.speaking ? 6 : 3));
    // What is always there, like a fan, becomes the floor within a few seconds. It sinks quickly, so a quiet room is learned at once.
    if (!this.speaking) this.floor += (level - this.floor) * (level < this.floor ? 0.05 : loud ? 0.0008 : 0.004);
    if (loud) {
      if (!this.recent) this.first = this.now - x.length;
      this.recent = Math.min(this.recent + x.length, LONG_ENOUGH * 2); this.last = this.now;
      if (!this.talking && this.recent >= LONG_ENOUGH) { this.talking = true; this.sent = Math.max(this.sent, this.first - BEFORE, 0); this.port.postMessage({ t: 'start' }); }
    } else if (!this.talking) this.recent = Math.max(0, this.recent - x.length / 2); // a click is over before it counts as a voice
    if (!this.talking) return true;
    this.out(); // the silence after the last word goes along, that is how Google knows the sentence is over
    if (this.now - this.last >= END) { this.talking = false; this.recent = 0; this.port.postMessage({ t: 'end' }); }
    return true;
  }
}
registerProcessor('seifo-ear', Ear);
