// Original ambient loop, synthesised live with Web Audio. No audio files, no network.
const BPM = 92;
const STEP = 60 / BPM / 2; // eighth notes
// Fmaj7, Em7, Dm9, Cmaj7(add9): a slow descending walk, two bars each
const CHORDS = [
  [53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 64], [48, 55, 59, 62],
];
const ARP = [0, 1, 2, 3, 2, 1, 3, 2];
const hz = (n) => 440 * 2 ** ((n - 69) / 12);

export function createMusic() {
  let ctx, master, timer, step = 0, next = 0;

  function voice(freq, at, len, { type = 'triangle', gain = 0.08, cutoff = 2400 } = {}) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    o.type = type;
    o.frequency.value = freq;
    f.frequency.value = cutoff;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + Math.min(0.02, len / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(f).connect(g).connect(master);
    o.start(at);
    o.stop(at + len + 0.05);
  }

  function kick(at) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(120, at);
    o.frequency.exponentialRampToValueAtTime(40, at + 0.25);
    g.gain.setValueAtTime(0.35, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
    o.connect(g).connect(master);
    o.start(at);
    o.stop(at + 0.32);
  }

  function schedule() {
    while (next < ctx.currentTime + 0.2) {
      const chord = CHORDS[Math.floor(step / 32) % CHORDS.length];
      const inBar = step % 16;
      if (step % 32 === 0) chord.forEach((n) => voice(hz(n), next, STEP * 32, { type: 'sawtooth', gain: 0.025, cutoff: 900 }));
      if (step % 32 === 0) voice(hz(chord[0] - 12), next, STEP * 32, { type: 'sine', gain: 0.12 });
      voice(hz(chord[ARP[step % 8]] + 12), next, STEP * 1.6, { gain: 0.05 });
      if (inBar === 0 || inBar === 8) kick(next);
      step++;
      next += STEP;
    }
  }

  return {
    get playing() { return !!timer; },
    start() {
      ctx ??= new AudioContext();
      if (!master) {
        master = ctx.createGain();
        master.gain.value = 0.6;
        const echo = ctx.createDelay();
        const fb = ctx.createGain();
        echo.delayTime.value = STEP * 3;
        fb.gain.value = 0.3;
        master.connect(ctx.destination);
        master.connect(echo).connect(fb).connect(echo);
        fb.connect(ctx.destination);
      }
      ctx.resume();
      next = ctx.currentTime + 0.05;
      timer = setInterval(schedule, 50);
    },
    stop() {
      clearInterval(timer);
      timer = null;
      ctx?.suspend();
    },
  };
}
