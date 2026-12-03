import type { AgentCue } from './agent-cues';
import { footstepTick, loadMuted, type EngineMix } from './sound-logic';

const MASTER = 0.6;
const ENGINE_PEAK = 0.12;
const WIND_PEAK = 0.025;
const BIRD_MIN_MS = 2500;
const BIRD_SPAN_MS = 6000;
const TYPED_GAP_S = 0.09;
export type FishingSound = 'cast' | 'bite' | 'catch' | 'miss' | 'unlock';

const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const;

export interface VillageAudio {
  walk: (movedPx: number, running: boolean) => void;
  engine: (mix: EngineMix) => void;
  cue: (kind: AgentCue) => void;
  fishing: (kind: FishingSound) => void;
  setMuted: (muted: boolean) => void;
  destroy: () => void;
}

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  noise: AudioBuffer;
  engineGain: GainNode;
  enginePan: StereoPannerNode;
  loops: AudioScheduledSourceNode[];
}

const live = new Set<VillageAudio>();

export const playAgentCue = (kind: AgentCue): void => { for (const a of live) a.cue(kind); };
export const setVillageMuted = (muted: boolean): void => { for (const a of live) a.setMuted(muted); };

function noiseBuffer(ctx: AudioContext): AudioBuffer {
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
}

function gainAt(ctx: AudioContext, value: number, out: AudioNode): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  g.connect(out);
  return g;
}

function filterAt(ctx: AudioContext, type: BiquadFilterType, freq: number, out: AudioNode): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.connect(out);
  return f;
}

function loopNoise(ctx: AudioContext, buf: AudioBuffer, out: AudioNode): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.connect(out);
  src.start();
  return src;
}

function oscillator(ctx: AudioContext, type: OscillatorType, freq: number, out: AudioNode): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(out);
  o.start();
  return o;
}

function buildGraph(ctx: AudioContext, muted: boolean): Graph {
  const master = gainAt(ctx, muted ? 0 : MASTER, ctx.destination);
  const noise = noiseBuffer(ctx);
  const wind = gainAt(ctx, WIND_PEAK, master);
  const gust = ctx.createGain();
  gust.gain.value = WIND_PEAK / 2;
  gust.connect(wind.gain);
  const enginePan = ctx.createStereoPanner();
  enginePan.connect(master);
  const engineGain = gainAt(ctx, 0, enginePan);
  const body = filterAt(ctx, 'lowpass', 220, engineGain);
  const road = filterAt(ctx, 'bandpass', 700, gainAt(ctx, 0.5, engineGain));
  const loops = [
    loopNoise(ctx, noise, filterAt(ctx, 'lowpass', 420, wind)),
    oscillator(ctx, 'sine', 0.11, gust),
    oscillator(ctx, 'sawtooth', 58, body),
    oscillator(ctx, 'square', 87, body),
    loopNoise(ctx, noise, road),
  ];
  return { ctx, master, noise, engineGain, enginePan, loops };
}

function tone(g: Graph, freq: number, at: number, length: number, peak: number, endFreq = freq, type: OscillatorType = 'sine'): void {
  const env = gainAt(g.ctx, 0, g.master);
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(peak, at + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  const o = g.ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  o.frequency.exponentialRampToValueAtTime(endFreq, at + length);
  o.connect(env);
  o.onended = () => { o.disconnect(); env.disconnect(); };
  o.start(at);
  o.stop(at + length + 0.02);
}

function burst(g: Graph, freq: number, length: number, peak: number): void {
  const at = g.ctx.currentTime;
  const env = gainAt(g.ctx, 0, g.master);
  env.gain.setValueAtTime(peak, at);
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  const f = filterAt(g.ctx, 'lowpass', freq, env);
  const src = g.ctx.createBufferSource();
  src.buffer = g.noise;
  src.connect(f);
  src.onended = () => { src.disconnect(); f.disconnect(); env.disconnect(); };
  src.start(at, Math.random());
  src.stop(at + length + 0.02);
}

function chirp(g: Graph): void {
  const base = 2600 + Math.random() * 1400;
  const notes = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < notes; i++) tone(g, base, g.ctx.currentTime + i * 0.11, 0.08, 0.025, base * (1.15 + Math.random() * 0.25));
}

function fishingSound(g: Graph, kind: FishingSound): void {
  const at = g.ctx.currentTime;
  if (kind === 'cast') { tone(g, 900, at, 0.3, 0.07, 250, 'triangle'); tone(g, 320, at + 0.42, 0.14, 0.14, 120); } else if (kind === 'bite') { for (const i of [0, 1, 2]) tone(g, 1318, at + i * 0.12, 0.09, 0.18, 1760, 'square'); } else if (kind === 'miss') tone(g, 330, at, 0.35, 0.12, 150, 'triangle');
  else (kind === 'unlock' ? [523, 659, 784, 1047, 1319] : [523, 659, 784]).forEach((f, i) => tone(g, f, at + i * 0.1, 0.25, 0.14, f, 'triangle'));
}

export function createVillageAudio(makeContext: () => AudioContext | null = () => (typeof AudioContext === 'function' ? new AudioContext() : null)): VillageAudio {
  let graph: Graph | null = null;
  let muted = loadMuted();
  let dead = false;
  let stride = 0;
  let lastTyped = -1;
  let birds: ReturnType<typeof setTimeout> | null = null;

  const audible = (): Graph | null => (!muted && graph && graph.ctx.state === 'running' ? graph : null);

  const nextBird = (): void => {
    birds = setTimeout(() => { const g = audible(); if (g) chirp(g); nextBird(); }, BIRD_MIN_MS + Math.random() * BIRD_SPAN_MS);
  };

  const unlock = (): void => {
    if (dead) return;
    if (!graph) {
      const ctx = makeContext();
      if (!ctx) return;
      graph = buildGraph(ctx, muted);
      nextBird();
    }
    if (graph.ctx.state === 'suspended' && !document.hidden) void graph.ctx.resume().catch(() => {});
  };

  const onVisibility = (): void => {
    if (!graph) return;
    void (document.hidden ? graph.ctx.suspend() : graph.ctx.resume()).catch(() => {});
  };

  for (const type of GESTURES) window.addEventListener(type, unlock, true);
  document.addEventListener('visibilitychange', onVisibility);

  const api: VillageAudio = {
    walk(movedPx, running) {
      const t = footstepTick(stride, movedPx, running);
      stride = t.acc;
      const g = t.step ? audible() : null;
      if (g) burst(g, (running ? 900 : 650) + Math.random() * 200, 0.07, running ? 0.22 : 0.15);
    },
    engine(mix) {
      const g = audible();
      if (!g) return;
      g.engineGain.gain.setTargetAtTime(mix.gain * ENGINE_PEAK, g.ctx.currentTime, 0.12);
      g.enginePan.pan.setTargetAtTime(mix.pan, g.ctx.currentTime, 0.12);
    },
    cue(kind) {
      const g = audible();
      if (!g) return;
      const at = g.ctx.currentTime;
      if (kind === 'replied') { tone(g, 659, at, 0.25, 0.16); tone(g, 988, at + 0.12, 0.4, 0.14); } else if (kind === 'spoke') { tone(g, 523, at, 0.16, 0.12, 523, 'triangle'); tone(g, 440, at + 0.1, 0.22, 0.1, 440, 'triangle'); } else if (at - lastTyped >= TYPED_GAP_S) { lastTyped = at; burst(g, 3200, 0.025, 0.05); }
    },
    fishing(kind) {
      const g = audible();
      if (g) fishingSound(g, kind);
    },
    setMuted(next) {
      muted = next;
      if (graph) graph.master.gain.setTargetAtTime(next ? 0 : MASTER, graph.ctx.currentTime, 0.02);
    },
    destroy() {
      if (dead) return;
      dead = true;
      live.delete(api);
      for (const type of GESTURES) window.removeEventListener(type, unlock, true);
      document.removeEventListener('visibilitychange', onVisibility);
      if (birds !== null) clearTimeout(birds);
      if (!graph) return;
      for (const n of graph.loops) n.stop();
      void graph.ctx.close().catch(() => {});
      graph = null;
    },
  };
  live.add(api);
  return api;
}
