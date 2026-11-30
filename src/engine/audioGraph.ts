import type { AudioSettings, Clip, Project } from '../model/types';
import { clamp, clipEnd, evalProp } from '../model/time';

export const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const EQ_PRESETS: { id: string; name: string; gains: number[] }[] = [
  { id: 'flat', name: 'Flat', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'voice', name: 'Vocal Clarity', gains: [-6, -4, -1, 1, 2, 4, 4, 3, 1, 0] },
  { id: 'podcast', name: 'Warm Podcast', gains: [-4, 2, 4, 2, -1, 1, 3, 2, 1, -1] },
  { id: 'bass', name: 'Bass Boost', gains: [7, 6, 4, 1, 0, 0, 0, 1, 1, 0] },
  { id: 'treble', name: 'Crisp Air', gains: [0, 0, 0, 0, 0, 1, 3, 5, 6, 6] },
  { id: 'lofi', name: 'Lo-Fi Tape', gains: [-9, -6, 1, 3, 4, 2, -2, -6, -10, -12] },
  { id: 'deess', name: 'Soft Sibilance', gains: [0, 0, 0, 0, 1, 1, 0, -4, -6, -2] },
];

export const VOICES: { id: string; name: string }[] = [
  { id: 'none', name: 'Natural' }, { id: 'high', name: 'Tiny Voice' }, { id: 'deep', name: 'Deep Voice' },
  { id: 'chipmunk', name: 'Chipmunk' }, { id: 'monster', name: 'Monster' }, { id: 'alien', name: 'Alien' },
  { id: 'robot', name: 'Robot' }, { id: 'radio', name: 'Old Radio' }, { id: 'phone', name: 'Telephone' },
  { id: 'megaphone', name: 'Megaphone' }, { id: 'walkie', name: 'Walkie-Talkie' }, { id: 'hall', name: 'Big Hall' },
  { id: 'cave', name: 'Echo Cave' },
];

const voicePitch = (v: string) => (v === 'chipmunk' ? 11 : v === 'high' ? 7 : v === 'deep' ? -6 : v === 'monster' ? -10 : v === 'alien' ? 4 : 0);

// Two processors share one worklet module and run in live and offline contexts alike.
const WORKLET = `
class Pitch extends AudioWorkletProcessor {
  static get parameterDescriptors(){ return [{ name:'semitones', defaultValue:0, minValue:-24, maxValue:24 }]; }
  constructor(){ super(); this.size=sampleRate*0.08|0; this.buf=[new Float32Array(this.size*2),new Float32Array(this.size*2)]; this.w=0; this.p=0; }
  process(inputs,outputs,params){
    const input=inputs[0], output=outputs[0]; const n=output[0].length; const ratio=Math.pow(2,params.semitones[0]/12); const L=this.size*2;
    for(let i=0;i<n;i++){
      for(let c=0;c<output.length;c++){ const ch=input[c]||input[0]; this.buf[c%2][this.w]=ch?ch[i]:0; }
      this.p=(this.p+(1-ratio)+this.size)%this.size;
      const d0=this.p, d1=(this.p+this.size/2)%this.size;
      const g0=Math.sin(Math.PI*d0/this.size), g1=Math.sin(Math.PI*d1/this.size);
      for(let c=0;c<output.length;c++){
        const b=this.buf[c%2]; const read=(d)=>{ const x=(this.w-d+L)%L; const a=x|0, f=x-a; return b[a]*(1-f)+b[(a+1)%L]*f; };
        output[c][i]=read(d0)*g0*g0+read(d1)*g1*g1;
      }
      this.w=(this.w+1)%L;
    }
    return true;
  }
}
registerProcessor('fl-pitch',Pitch);
class Gate extends AudioWorkletProcessor {
  static get parameterDescriptors(){ return [{ name:'amount', defaultValue:0.5, minValue:0, maxValue:1 }]; }
  constructor(){ super(); this.env=0; this.gain=1; this.floor=0.002; }
  process(inputs,outputs,params){
    const input=inputs[0], output=outputs[0]; const a=params.amount[0]; const n=output[0].length;
    const atk=Math.exp(-1/(sampleRate*0.005)), rel=Math.exp(-1/(sampleRate*0.12));
    for(let i=0;i<n;i++){
      let s=0; for(let c=0;c<input.length;c++) s=Math.max(s,Math.abs(input[c][i]));
      this.env=s>this.env? atk*this.env+(1-atk)*s : rel*this.env+(1-rel)*s;
      this.floor=Math.min(Math.max(this.floor*1.000002,1e-4),Math.max(this.env,1e-4));
      const th=this.floor*(2+a*8); const target=this.env>th?1:Math.max(1-a,Math.pow(this.env/th,2));
      this.gain+=(target-this.gain)*0.002;
      for(let c=0;c<output.length;c++){ const ch=input[c]||input[0]; output[c][i]=(ch?ch[i]:0)*this.gain; }
    }
    return true;
  }
}
registerProcessor('fl-gate',Gate);
`;

const workletUrl = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
const ready = new WeakSet<BaseAudioContext>();

export async function prepareContext(ctx: BaseAudioContext) {
  if (ready.has(ctx)) return;
  await ctx.audioWorklet.addModule(workletUrl);
  ready.add(ctx);
}

function impulse(ctx: BaseAudioContext, seconds: number, decay: number) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  // Fixed-seed noise so a preview and an export use the same room.
  let seed = 22222;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = rnd() * Math.pow(1 - i / len, decay);
  }
  return buf;
}

function crush(ctx: BaseAudioContext, drive: number) {
  const ws = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = (i / 511.5) - 1; curve[i] = Math.tanh(x * drive); }
  ws.curve = curve;
  return ws;
}

export interface Chain { input: AudioNode; gain: GainNode; dispose(): void; }

/**
 * Per-clip signal path, shared by live preview and offline export.
 * `extraPitch` compensates for speed changes where playbackRate shifts pitch in export.
 */
export function buildChain(ctx: BaseAudioContext, a: AudioSettings, dest: AudioNode, extraPitch = 0): Chain {
  const nodes: AudioNode[] = [];
  const stoppable: OscillatorNode[] = [];
  const head = ctx.createGain();
  let tail: AudioNode = head;
  const push = (n: AudioNode) => { tail.connect(n); tail = n; nodes.push(n); };
  const filter = (type: BiquadFilterType, freq: number, q = 1, gain = 0) => {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q; f.gain.value = gain;
    push(f);
  };
  const hasWorklet = ready.has(ctx);

  if (a.denoise > 0) {
    filter('highpass', 70 + a.denoise * 60, 0.7);
    if (hasWorklet) {
      const g = new AudioWorkletNode(ctx, 'fl-gate', { numberOfOutputs: 1, outputChannelCount: [2] });
      g.parameters.get('amount')!.value = a.denoise;
      push(g);
    }
    filter('lowpass', 15000 - a.denoise * 6000, 0.7);
  }
  a.eq.forEach((gain, i) => { if (gain !== 0) filter('peaking', EQ_FREQS[i], 1.1, gain); });

  if (a.voice === 'radio') { filter('bandpass', 1500, 0.8); push(crush(ctx, 2.2)); }
  if (a.voice === 'phone') { filter('highpass', 500, 0.8); filter('lowpass', 3000, 0.8); }
  if (a.voice === 'megaphone') { filter('bandpass', 1800, 1.6); push(crush(ctx, 4)); }
  if (a.voice === 'walkie') { filter('bandpass', 1350, 2.2); push(crush(ctx, 5.5)); }
  if (a.voice === 'monster') { filter('lowshelf', 220, 0.9, 6); push(crush(ctx, 1.8)); }
  if (a.voice === 'robot' || a.voice === 'alien') {
    const ring = ctx.createGain();
    ring.gain.value = 0;
    const osc = ctx.createOscillator();
    osc.frequency.value = a.voice === 'alien' ? 18 : 55;
    osc.connect(ring.gain);
    osc.start();
    stoppable.push(osc);
    push(ring);
  }

  const semis = a.pitch + voicePitch(a.voice) + extraPitch;
  if (Math.abs(semis) > 0.01 && hasWorklet) {
    const n = new AudioWorkletNode(ctx, 'fl-pitch', { numberOfOutputs: 1, outputChannelCount: [2] });
    n.parameters.get('semitones')!.value = clamp(semis, -24, 24);
    push(n);
  }

  if (a.compressor) {
    const c = ctx.createDynamicsCompressor();
    c.threshold.value = -22; c.ratio.value = 4; c.attack.value = 0.005; c.release.value = 0.15;
    push(c);
  }

  const wet = a.voice === 'cave' ? Math.max(a.reverb, 0.7) : a.voice === 'hall' ? Math.max(a.reverb, 0.55) : a.reverb;
  if (wet > 0) {
    const conv = ctx.createConvolver();
    conv.buffer = impulse(ctx, a.voice === 'cave' ? 4.2 : a.voice === 'hall' ? 3.2 : 1.8, a.voice === 'cave' ? 2.1 : 2.6);
    const dry = ctx.createGain(), wetG = ctx.createGain(), sum = ctx.createGain();
    dry.gain.value = 1 - wet * 0.5; wetG.gain.value = wet;
    tail.connect(dry); dry.connect(sum);
    tail.connect(conv); conv.connect(wetG); wetG.connect(sum);
    tail = sum;
    nodes.push(dry, wetG, sum, conv);
  }

  if (a.pan !== 0) {
    const p = ctx.createStereoPanner();
    p.pan.value = a.pan;
    push(p);
  }

  const gain = ctx.createGain();
  tail.connect(gain);
  gain.connect(dest);
  return {
    input: head, gain,
    dispose() {
      stoppable.forEach((o) => { try { o.stop(); } catch { /* already stopped */ } });
      [head, ...nodes, gain].forEach((n) => n.disconnect());
    },
  };
}

/** Everything in AudioSettings that needs a rebuilt graph rather than a gain change. */
export function chainKey(a: AudioSettings) {
  return JSON.stringify([a.pan, a.pitch, a.eq, a.denoise, a.voice, a.reverb, a.compressor]);
}

/** Linear gain for a clip at timeline time `t`: keyframes, fades and ducking. */
export function clipGainAt(p: Project, clip: Clip, t: number): number {
  const local = t - clip.start;
  if (local < 0 || local > clip.duration) return 0;
  let g = evalProp(clip, 'audio.volume', local);
  const a = clip.audio;
  if (a.fadeIn > 0) g *= clamp(local / a.fadeIn, 0, 1);
  if (a.fadeOut > 0) g *= clamp((clip.duration - local) / a.fadeOut, 0, 1);
  let duck = 0;
  for (const o of p.clips) {
    if (o.id !== clip.id && o.audio.duckOthers > 0 && t >= o.start && t < clipEnd(o)) duck = Math.max(duck, o.audio.duckOthers);
  }
  return g * (1 - duck);
}
