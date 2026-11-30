// Short synthesized notification sounds, so the app ships no audio files.
let ctx: AudioContext | null = null;

export function playChime(kind: 'done' | 'failed' = 'done') {
  try {
    ctx ??= new AudioContext();
    const c = ctx;
    c.resume().catch(() => {});
    const notes = kind === 'done' ? [[784, 0], [1047, 0.12], [1319, 0.24]] : [[392, 0], [311, 0.18]];
    for (const [f, at] of notes) {
      const o = c.createOscillator(), g = c.createGain();
      const t = c.currentTime + at;
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + 0.65);
    }
  } catch { /* sound is a nicety; never let it break an export */ }
}
