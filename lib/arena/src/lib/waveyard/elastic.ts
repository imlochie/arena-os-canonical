/**
 * Elastic audio — pitch-preserving time stretch (WSOLA), windowed-sinc
 * resampling, and length-preserving pitch shift.
 *
 * Adapted from SoundCraft's offline processing (crates/dsp/src/offline.rs),
 * Copyright (c) 2026 ArtCraft Team and SoundCraft contributors,
 * dual-licensed MIT OR Apache-2.0 (https://github.com/storytold/soundcraft).
 * Clean-room TypeScript port: the WSOLA similarity search, Hann
 * overlap-add, Kaiser-windowed sinc table, and stretch-then-resample pitch
 * shift are preserved; interleaved stereo replaces planar channels and the
 * segment choices stay shared across channels so the image stays coherent.
 *
 * These are the SESSION layer's elastic primitives — clip warping, conformance
 * lengths, and key changes — as pure whole-buffer functions.
 */

import type { StereoBuffer } from "./mixer/dsp";

export type TimeStretchMapPoint = { outputFrame: number; inputFrame: number };
export type TimeStretchSearchMode = "quality" | "fast" | "bass";
export type TimeStretchChoice = { outputFrame: number; inputFrame: number };

const MAX_RATIO = 10;
const MIN_RATIO = 0.1;
/** Sinc kernel: 32 zero crossings, 512 table steps per input sample. */
const SINC_ZC = 32;
const SINC_RES = 512;
const SINC_BETA = 9;

function clampRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 1;
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio));
}

// ---------------------------------------------------------------------------
// Kaiser-windowed sinc resampling
// ---------------------------------------------------------------------------

function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  const y = (x * x) / 4;
  for (let k = 1; k < 64; k += 1) {
    term *= y / (k * k);
    sum += term;
    if (term < sum * 1e-12) break;
  }
  return sum;
}

/** Precomputed one-sided windowed-sinc kernel for a cutoff (0..1 of Nyquist). */
class SincTable {
  readonly table: Float64Array;
  readonly halfWidth: number;

  constructor(cutoff: number) {
    const c = Math.min(1, Math.max(0.01, cutoff));
    const halfWidth = SINC_ZC / c;
    const n = Math.ceil(halfWidth * SINC_RES) + 2;
    const table = new Float64Array(n);
    const i0b = besselI0(SINC_BETA);
    for (let i = 0; i < n; i += 1) {
      const t = i / SINC_RES;
      const x = t / halfWidth;
      if (x >= 1) {
        table[i] = 0;
        continue;
      }
      const arg = Math.PI * c * t;
      const sinc = Math.abs(arg) < 1e-12 ? 1 : Math.sin(arg) / arg;
      const w = besselI0(SINC_BETA * Math.sqrt(Math.max(0, 1 - x * x))) / i0b;
      table[i] = c * sinc * w;
    }
    this.table = table;
    this.halfWidth = halfWidth;
  }

  /** Linearly-interpolated kernel value at distance `t` (samples). */
  at(t: number): number {
    const pos = Math.abs(t) * SINC_RES;
    const i = Math.floor(pos);
    if (i + 1 >= this.table.length) return this.table[Math.min(i, this.table.length - 1)] ?? 0;
    const f = pos - i;
    return this.table[i] + (this.table[i + 1] - this.table[i]) * f;
  }
}

/** Stereo shares the exact same kernel weight and sample clock.
 * Float32 source values are already exactly representable in JS Number;
 * each channel's summation order is unchanged. No planar copies or
 * doubled Float64 outputs are required. */
function resampleStereo(x:StereoBuffer,ratio:number,outLen:number):StereoBuffer{
  const out=new Float32Array(outLen*2);
  if(!Number.isFinite(ratio)||ratio<=0)return out;
  const cutoff=ratio<1?ratio*.94:.97,table=new SincTable(cutoff);
  const len=x.length/2,hw=table.halfWidth;
  for(let n=0;n<outLen;n++){
    const t=n/ratio,lo=Math.max(0,Math.ceil(t-hw)),hi=Math.min(len-1,Math.floor(t+hw));
    let l=0,r=0;
    for(let j=lo;j<=hi;j++){
      const weight=table.at(t-j);
      l+=x[2*j]!*weight;
      r+=x[2*j+1]!*weight;
    }
    out[2*n]=l;
    out[2*n+1]=r;
  }
  return out;
}

/** High-quality sample-rate conversion; returns a new buffer. */
export function resampleBuffer(
  buffer: StereoBuffer,
  fromSampleRate: number,
  toSampleRate: number,
): StereoBuffer {
  const frames = buffer.length / 2;
  if (!Number.isFinite(fromSampleRate) || !Number.isFinite(toSampleRate) || fromSampleRate <= 0 || toSampleRate <= 0) {
    return new Float32Array(buffer);
  }
  if (fromSampleRate === toSampleRate) return Float32Array.from(buffer);
  const ratio = toSampleRate / fromSampleRate;
  const outLen = Math.max(0, Math.round(frames * ratio));
  return resampleStereo(buffer,ratio,outLen);
}

// ---------------------------------------------------------------------------
// WSOLA time stretch
// ---------------------------------------------------------------------------

/**
 * Pitch-preserving time stretch by WSOLA (waveform-similarity overlap-add).
 * `ratio` = output length / input length, clamped to 0.1..10. The similarity
 * search runs on a mono guide mix so both channels share segment choices and
 * the stereo image stays coherent. Returns a new buffer of exactly
 * round(frames · ratio) frames.
 */
export function timeStretch(
  buffer: StereoBuffer,
  ratio: number,
  sampleRate: number,
  timeMap?: readonly { outputFrame: number; inputFrame: number }[],
  searchMode: TimeStretchSearchMode = "quality",
): StereoBuffer {
  return timeStretchCore(buffer, null, null, ratio, sampleRate, timeMap, searchMode, false) as StereoBuffer;
}

/** Explicit, separate candidate for a nearly cancelled stereo-mid guide.
 * No legacy or existing saved render opts into this. */
export function timeStretchSideAware(buffer: StereoBuffer, ratio:number, sampleRate:number):StereoBuffer {
  return timeStretchCore(buffer,null,null,ratio,sampleRate,undefined,"quality",false,undefined,false,false,false,true) as StereoBuffer;
}

/** Report the exact overlap choices used by the production stretch. This
 * is diagnostic evidence, not a substitute for measuring audible attacks.
 * The ordinary renderer keeps its original decisions and allocates no trace. */
/** Opt-in vocal phrase mapping: don't follow an arbitrary correlation peak
 * through a genuinely silent overlap. Keep the nominal source clock there. */
export function timeStretchProtectedPhrases(buffer:StereoBuffer,ratio:number,sampleRate:number,points:readonly TimeStretchMapPoint[]):StereoBuffer {
  const frames=buffer.length/2,outFrames=Math.round(frames*ratio);
  if(!Number.isSafeInteger(frames)||frames<=0||!Number.isFinite(ratio)||ratio<.79||ratio>1.26||
    !Number.isFinite(sampleRate)||sampleRate<=0)throw new RangeError("Invalid protected vocal map geometry.");
  validateTimeMap(points,frames,outFrames);
  if(points.slice(1).some((point,i)=>{
    const p=points[i]!,rate=(point.inputFrame-p.inputFrame)/(point.outputFrame-p.outputFrame);
    return rate<.79||rate>1.26;
  }))throw new RangeError("Protected vocal map exceeds the guarded rate range.");
  return timeStretchCore(buffer,null,null,ratio,sampleRate,points,"quality",false,undefined,false,false,true) as StereoBuffer;
}

export function inspectTimeStretchChoices(
  buffer: StereoBuffer, ratio: number, sampleRate: number,
  searchMode: TimeStretchSearchMode = "quality",
): { pcm: StereoBuffer; choices: TimeStretchChoice[] } {
  const choices: TimeStretchChoice[] = [];
  const pcm = timeStretchCore(buffer, null, null, ratio, sampleRate, undefined,
    searchMode, false, choices) as StereoBuffer;
  return { pcm, choices };
}

/** A complete, compact, versioned WSOLA replay program. Stores signed
 * sample offsets from the nominal output clock rather than duplicating a
 * full object per 20 ms hop. No source audio is embedded. Replaying a program
 * is a linear overlap-add, not another independent similarity search. */
export const SHARED_STRETCH_VERSION = "shared-guide-wsola-v1" as const;
export type SharedStretchSchedule = {
  version: typeof SHARED_STRETCH_VERSION;
  sourceFrames: number;
  outputFrames: number;
  sampleRate: number;
  ratio: number;
  offsets: string;
  points?: TimeStretchMapPoint[];
};
function sharedStretchGeometry(sourceFrames:number,ratio:number,sampleRate:number) {
  if (!Number.isSafeInteger(sourceFrames)||sourceFrames<=0||!Number.isSafeInteger(sampleRate)||sampleRate<8000||sampleRate>192000||sourceFrames>900*sampleRate||!Number.isFinite(ratio)||ratio<.75||ratio>1.33) return null;
  const outputFrames=Math.round(sourceFrames*ratio);
  const hop=Math.min(8192,Math.max(64,Math.floor(sampleRate*.04)&~1))/2;
  const tol=Math.min(4096,Math.max(8,Math.floor(sampleRate*.02)));
  return {outputFrames,hop,tol,count:Math.ceil(outputFrames/hop)};
}
function sharedNominal(outputFrame:number,ratio:number,points?:readonly TimeStretchMapPoint[]) {
  if (!points) return Math.round(outputFrame/ratio);
  let lo=0,hi=points.length-1;
  while(lo+1<hi){const m=(lo+hi)>>>1;if(points[m]!.outputFrame<=outputFrame)lo=m;else hi=m;}
  const a=points[lo]!,b=points[hi]!;
  return Math.round(a.inputFrame+(outputFrame-a.outputFrame)*(b.inputFrame-a.inputFrame)/(b.outputFrame-a.outputFrame));
}
function bytesBase64(bytes:Uint8Array):string {
  let raw="";for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(raw);
}
/** Strictly validate all geometry before a sample is read. The program is
 * not a beat or musical proof; ownership and per-role fidelity are separate. */
export function decodeSharedStretchSchedule(value:unknown,sourceFrames:number,ratio:number,sampleRate:number):Int32Array|null {
  if(!value||typeof value!=="object"||Array.isArray(value))return null;
  const p=value as Partial<SharedStretchSchedule>,g=sharedStretchGeometry(sourceFrames,ratio,sampleRate);
  if(!g||p.version!==SHARED_STRETCH_VERSION||p.sourceFrames!==sourceFrames||p.outputFrames!==g.outputFrames||p.sampleRate!==sampleRate||p.ratio!==ratio||typeof p.offsets!=="string"||p.offsets.length!==4*Math.ceil(g.count*2/3)||!/^[A-Za-z0-9+/]+={0,2}$/.test(p.offsets))return null;
  if(p.points!==undefined){
    if(!Array.isArray(p.points))return null;
    try{validateTimeMap(p.points,sourceFrames,g.outputFrames);}catch{return null;}
    if(p.points.some((x,i)=>i>0&&Math.abs((x.outputFrame-p.points![i-1]!.outputFrame)/(x.inputFrame-p.points![i-1]!.inputFrame)/ratio-1)>.10))return null;
  } else if(ratio===1)return null;
  let raw:string;try{raw=atob(p.offsets);if(btoa(raw)!==p.offsets)return null;}catch{return null;}
  if(raw.length!==g.count*2)return null;
  const inputs=new Int32Array(g.count);
  for(let i=0;i<inputs.length;i++){
    let delta=raw.charCodeAt(i*2)+(raw.charCodeAt(i*2+1)<<8);if(delta>=32768)delta-=65536;
    const pos=sharedNominal(i*g.hop,ratio,p.points)+delta;
    if(Math.abs(delta)>g.tol||pos<0||pos>sourceFrames+g.tol||(!i&&pos!==0))return null;
    inputs[i]=pos;
  }
  return inputs;
}
/** Build one candidate from a complete same-clock group (identity binding is
 * the caller's responsibility). Reject silent/cancelled guide evidence, not
 * just a convenient global clock. Does not change the input lanes. */
export function makeSharedStretchSchedule(buffers:readonly StereoBuffer[],ratio:number,sampleRate:number,points?:readonly TimeStretchMapPoint[]):SharedStretchSchedule|null {
  if(buffers.length<2||buffers.length>5)return null;
  const frames=(buffers[0]?.length??0)/2,g=sharedStretchGeometry(frames,ratio,sampleRate);
  if(!g||!points&&ratio===1||buffers.some(b=>b.length!==frames*2))return null;
  if(points!==undefined){
    try{validateTimeMap(points,frames,g.outputFrames);}catch{return null;}
    if(points.some((p,i)=>i>0&&Math.abs((p.outputFrame-points[i-1]!.outputFrame)/(p.inputFrame-points[i-1]!.inputFrame)/ratio-1)>.10))return null;
  }
  const guide=new Float32Array(frames*2),energies=Array.from(buffers,()=>0);
  let midEnergy=0,sumEnergy=0;
  for(let i=0;i<guide.length;i+=2){
    let l=0,r=0;for(let j=0;j<buffers.length;j++){
      const x=buffers[j]![i]!,y=buffers[j]![i+1]!;if(!Number.isFinite(x)||!Number.isFinite(y))return null;
      energies[j]!+=x*x+y*y;l+=x;r+=y;
    }
    guide[i]=l;guide[i+1]=r;midEnergy+=(l+r)*(l+r)/2;sumEnergy+=l*l+r*r;
  }
  const total=energies.reduce((a,b)=>a+b,0);
  if(energies.some(e=>e/(frames*2)<1e-10)||sumEnergy<total*.08||midEnergy<sumEnergy*.0001)return null;
  const choices:TimeStretchChoice[]=[];
  timeStretchCore(guide,null,null,ratio,sampleRate,points,"quality",false,choices,false,false,false,false,undefined,true);
  if(choices.length!==g.count)return null;
  const bytes=new Uint8Array(g.count*2),view=new DataView(bytes.buffer);
  for(let i=0;i<choices.length;i++){
    const {outputFrame,inputFrame}=choices[i]!;if(outputFrame!==i*g.hop)return null;
    const delta=inputFrame-sharedNominal(outputFrame,ratio,points);if(!Number.isSafeInteger(delta)||Math.abs(delta)>g.tol)return null;
    view.setInt16(i*2,delta,true);
  }
  const schedule:SharedStretchSchedule={version:SHARED_STRETCH_VERSION,sourceFrames:frames,outputFrames:g.outputFrames,sampleRate,ratio,offsets:bytesBase64(bytes),...(points?{points:points.map(x=>({...x}))}:{})};
  return decodeSharedStretchSchedule(schedule,frames,ratio,sampleRate)?schedule:null;
}
/** The exact existing renderer's Hann accumulation/normalization, with the
 * verified shared source choices substituted before the overlap-add. */
export function replaySharedStretch(buffer:StereoBuffer,schedule:SharedStretchSchedule):StereoBuffer {
  const inputs=decodeSharedStretchSchedule(schedule,buffer.length/2,schedule.ratio,schedule.sampleRate);
  if(!inputs)throw new RangeError("Invalid shared stretch program.");
  return timeStretchCore(buffer,null,null,schedule.ratio,schedule.sampleRate,schedule.points,"quality",false,undefined,false,false,false,false,inputs) as StereoBuffer;
}

/** Optional versioned drum-only preparation. The default stretch, time maps,
 * fitted Bass and pitchShift retain the original rendering decisions. */
export function timeStretchDrumAttacks(
  buffer: StereoBuffer, ratio: number, sampleRate: number,
  searchMode: Exclude<TimeStretchSearchMode, "bass"> = "quality",
): StereoBuffer {
  return timeStretchCore(buffer, null, null, ratio, sampleRate, undefined, searchMode, false, undefined, true) as StereoBuffer;
}

/** Separate, explicit drum-only map transform. Keep default mapped WSOLA
 * and the uniform drum attack mode byte-identical. */
export function timeStretchMappedDrumAttacks(buffer: StereoBuffer, ratio:number, sampleRate:number, points:readonly TimeStretchMapPoint[]):StereoBuffer {
  const frames=buffer.length/2,out=Math.round(frames*ratio);
  if(!Number.isFinite(ratio)||ratio<.95||ratio>1.09||points[0]?.inputFrame!==0||points[0]?.outputFrame!==0||points.at(-1)?.inputFrame!==frames||points.at(-1)?.outputFrame!==out||
     points.some((p,i)=>i>0&&((p.outputFrame-points[i-1]!.outputFrame)/(p.inputFrame-points[i-1]!.inputFrame)<.95||(p.outputFrame-points[i-1]!.outputFrame)/(p.inputFrame-points[i-1]!.inputFrame)>1.09)))throw new RangeError("Unbounded drum attack map.");
  return timeStretchCore(buffer,null,null,ratio,sampleRate,points,"quality",false,undefined,true,true) as StereoBuffer;
}

/**
 * Live-worker variant that consumes and returns planar channels. It uses the
 * same WSOLA decisions and accumulation order as timeStretch without creating
 * full-track interleaved input or output buffers.
 */
export function timeStretchPlanar(
  left: Float32Array,
  right: Float32Array | null,
  ratio: number,
  sampleRate: number,
  timeMap?: readonly { outputFrame: number; inputFrame: number }[],
  searchMode: TimeStretchSearchMode = "quality",
): readonly [Float32Array, Float32Array] {
  return timeStretchCore(null, left, right, ratio, sampleRate, timeMap, searchMode, true) as readonly [Float32Array, Float32Array];
}

function timeStretchCore(
  buffer: StereoBuffer | null,
  planarLeft: Float32Array | null,
  planarRight: Float32Array | null,
  ratio: number,
  sampleRate: number,
  timeMap: readonly { outputFrame: number; inputFrame: number }[] | undefined,
  searchMode: TimeStretchSearchMode,
  planarOutput: boolean,
  choices?: TimeStretchChoice[],
  alignAttacks = false,
  alignMappedAttacks = false,
  protectPhraseMap = false,
  sideGuideFallback = false,
  replayInputs?: Int32Array,
  scheduleOnly = false,
): StereoBuffer | readonly [Float32Array, Float32Array] {
  const frames = buffer ? buffer.length / 2 : planarLeft!.length;
  const leftAt = (frame: number) => buffer ? buffer[frame * 2]! : planarLeft![frame]!;
  const rightAt = (frame: number) => buffer ? buffer[frame * 2 + 1]! : (planarRight ?? planarLeft)![frame]!;
  const r = clampRatio(ratio);
  const outFrames = Math.round(frames * r);
  if (frames === 0) {
    return planarOutput
      ? [new Float32Array(outFrames), new Float32Array(outFrames)]
      : new Float32Array(outFrames * 2);
  }
  const mapping = timeMap === undefined ? null : validateTimeMap(timeMap, frames, outFrames);
  if (mapping === null && Math.abs(r - 1) < 1e-9) {
    if (!planarOutput) return Float32Array.from(buffer!);
    return [Float32Array.from(planarLeft!), Float32Array.from(planarRight ?? planarLeft!)];
  }

  const sr = Math.max(1, sampleRate);
  const frame = Math.min(8192, Math.max(64, Math.floor(sr * 0.04) & ~1));
  const hop = frame / 2;
  // Low bass cycles can exceed the old 10 ms search radius. At a 30–40 Hz
  // fundamental that radius cannot reach the phase-aligned overlap, so WSOLA
  // falls back to its nominal resampling path and audibly bends the bass with
  // the tempo. Allow at least 20 ms of phase search; coarse search keeps the
  // wider window bounded for long production renders.
  const tol = Math.min(4096, Math.max(8, Math.floor(sr * 0.02)));

  const window = new Float32Array(frame);
  for (let i = 0; i < frame; i += 1) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frame);
  }

  const guide = new Float32Array(replayInputs ? 0 : frames);
  let midEnergy = 0;
  let sideEnergy = 0;
  for (let i = 0; !replayInputs && i < frames; i += 1) {
    const l = leftAt(i), r = rightAt(i);
    guide[i] = (l + r) * 0.5;
    if (sideGuideFallback) {
      const side = (l - r) * 0.5;
      midEnergy += guide[i]! * guide[i]!;
      sideEnergy += side * side;
    }
  }
  // Only opt in for near-cancelled midpoint energy (at least 40 dB
  // below the side). Do not remix the samples or shift the channels
  // independently: correlation guide alone changes.
  if (sideGuideFallback && sideEnergy > 1e-12 && midEnergy < sideEnergy * 1e-4) {
    for (let i = 0; i < frames; i += 1) guide[i] = (leftAt(i) - rightAt(i)) * 0.5;
  }

  const out = planarOutput || scheduleOnly ? null : new Float32Array(outFrames * 2);
  const outLeft = planarOutput ? new Float32Array(outFrames) : null;
  const outRight = planarOutput ? new Float32Array(outFrames) : null;
  const wsum = new Float32Array(scheduleOnly ? 0 : outFrames);

  /** Similarity of candidate start p with the natural continuation. */
  const score = (p: number, natural: number, sampleStride = 2): number => {
    let xy = 0;
    let yy = 1e-9;
    let samples = 0;
    for (let i = 0; i < hop; i += sampleStride) {
      const ni = natural + i;
      const pi = p + i;
      const a = ni >= 0 && ni < frames ? guide[ni]! : 0;
      const b = pi >= 0 && pi < frames ? guide[pi]! : 0;
      xy += a * b;
      yy += b * b;
      samples += 1;
    }
    // Keep coarse and full-resolution scores comparable: otherwise the
    // coarsely sampled winner can dominate the refinement merely because its
    // score contains fewer summed samples.
    return xy / Math.sqrt(yy * Math.max(1, samples));
  };
  const nominalInputFrameAt = (outputFrame: number): number => {
    // A pitched bass is resampled after WSOLA. The centre of the Hann
    // window carries the most energy. Align that point to the source clock
    // or every attack acquires a ratio-dependent delay of up to a hop.
    if (!mapping && searchMode === "bass") return Math.round((outputFrame + hop) / r) - hop;
    if (!mapping) return Math.round(outputFrame / r);
    let low = 0;
    let high = mapping.length - 1;
    while (low + 1 < high) {
      const middle = (low + high) >>> 1;
      if (mapping[middle]!.outputFrame <= outputFrame) low = middle;
      else high = middle;
    }
    const left = mapping[low]!;
    const right = mapping[Math.min(mapping.length - 1, low + 1)]!;
    const span = right.outputFrame - left.outputFrame;
    const fraction = span > 0 ? (outputFrame - left.outputFrame) / span : 0;
    return Math.round(left.inputFrame + fraction * (right.inputFrame - left.inputFrame));
  };

  const strongestFrame = (position: number): number => {
    let peak=-1,at=Math.max(0,position);
    for(let i=Math.max(0,position);i<Math.min(frames,position+frame);i++){
      const m=Math.max(Math.abs(leftAt(i)),Math.abs(rightAt(i)));
      if(m>peak){peak=m;at=i;}
    }
    return at;
  };
  // Keep attack-bearing windows on the nominal tempo clock. Correlation with
  // sustained tonal content can otherwise move short drum hits to low-weight
  // Hann edges and attenuate or duplicate them. Inspect channels separately so
  // stereo cancellation does not hide an attack from the timing decision.
  const hasTransient = (position: number): boolean => {
    let peak = 0;
    let energy = 0;
    const start = Math.max(0, position);
    const end = Math.min(frames, position + frame);
    for (let i = start; i < end; i += 1) {
      const l = leftAt(i);
      const r = rightAt(i);
      const al = l < 0 ? -l : l;
      const ar = r < 0 ? -r : r;
      if (al > peak) peak = al;
      if (ar > peak) peak = ar;
      energy += l * l + r * r;
    }
    const samples = Math.max(1, (end - start) * 2);
    return peak > 1e-5 && peak * peak > 12 * energy / samples;
  };

  function quietContinuation(position:number):boolean {
    let energy=0;
    for(let i=0;i<hop;i++){
      const frame=position+i;
      if(frame>=0&&frame<frames){const l=leftAt(frame),r=rightAt(frame);energy+=l*l+r*r;}
    }
    return energy/(2*hop)<1e-6;
  }

  // Live swaps trade excess search density for latency; the selected candidate
  // is still refined at full sample resolution. Offline/Studio renders retain
  // the original denser search by default.
  const coarseStep = searchMode !== "quality"
    ? Math.max(16, Math.round(sr / 6_000 / 2) * 2)
    : Math.max(8, Math.round(sr / 12_000 / 2) * 2);
  const coarseStride = searchMode !== "quality"
    ? Math.max(8, Math.round(sr / 6_000 / 2) * 2)
    : Math.max(4, Math.round(sr / 12_000 / 2) * 2);
  let prevIn = 0;
  let k = 0;
  for (;;) {
    const outPos = k * hop;
    if (outPos >= outFrames) break;
    let inPos: number;
    if (replayInputs) {
      inPos = replayInputs[k]!;
    } else if (k === 0) {
      inPos = 0;
    } else {
      const nominal = nominalInputFrameAt(outPos);
      const transient = hasTransient(nominal);
      if (transient && alignAttacks && r >= .8 && r <= 1.4 && (mapping === null || alignMappedAttacks) && searchMode !== "bass") {
        const attack=strongestFrame(nominal);
        let aligned:number;
        if(mapping){
          let low=0,high=mapping.length-1;
          while(low+1<high){const middle=(low+high)>>>1;if(mapping[middle]!.inputFrame<=attack)low=middle;else high=middle;}
          const a=mapping[low]!,b=mapping[low+1]!,target=a.outputFrame+(attack-a.inputFrame)*(b.outputFrame-a.outputFrame)/(b.inputFrame-a.inputFrame);
          aligned=Math.round(outPos+attack-target);
        }else aligned=Math.round(outPos+(1-r)*attack);
        inPos=aligned>=0&&aligned<frames?aligned:Math.max(nominal,0);
      } else if (transient || (protectPhraseMap && mapping && quietContinuation(prevIn+hop))) {
        inPos = Math.max(nominal, 0);
      } else {
        const natural = prevIn + hop;
        const lo = Math.max(nominal - tol, 0);
        const hi = nominal + tol;
        let best = Math.max(nominal, 0);
        let bestS = -Infinity;
        // Bass cycles often have several nearly identical phase matches.
        // Prefer the nearest one while retaining the full low-note search
        // radius for overlaps that genuinely need it.
        const similarity = (p: number, stride?: number) => {
          const s = score(p, natural, stride);
          if (searchMode !== "bass") return s;
          const distance = (p - nominal) / tol;
          return s - Math.abs(s) * 0.15 * distance * distance;
        };
        // A full-resolution WSOLA search for every hop is prohibitively costly
        // on multi-minute vocal stems. Search a coarse grid with a decimated
        // guide first, then recover sample-level precision around its best
        // candidate. The final local search preserves the old alignment
        // resolution while reducing the expensive wide search by several times.
        for (let p = lo; p <= hi; p += coarseStep) {
          const s = similarity(p, coarseStride);
          if (s > bestS) {
            bestS = s;
            best = p;
          }
        }
        // Distance selects the bass cycle, not its pitch. Re-score the
        // neighbourhood without that penalty so a steady note does not bend
        // toward the clock at every overlap. The coarse score was penalised
        // and decimated, so it cannot compete with the phase refinement.
        const bass = searchMode === "bass";
        const radius = bass ? Math.round(sr * 0.0015) : coarseStep;
        if (bass) bestS = -Infinity;
        const rlo = Math.max(best - radius, lo);
        const rhi = Math.min(best + radius, hi);
        for (let p = rlo; p <= rhi; p += 1) {
          const s = bass ? score(p, natural) : similarity(p);
          if (s > bestS) {
            bestS = s;
            best = p;
          }
        }
        inPos = best;
      }
    }
    choices?.push({ outputFrame: outPos, inputFrame: inPos });
    const maxI = scheduleOnly ? 0 : Math.min(frame, outFrames - outPos);
    for (let i = 0; i < maxI; i += 1) {
      const w = window[i]!;
      const src = inPos + i;
      const dst = outPos + i;
      if (src < frames) {
        if (planarOutput) {
          outLeft![dst]! += leftAt(src) * w;
          outRight![dst]! += rightAt(src) * w;
        } else {
          out![dst * 2]! += leftAt(src) * w;
          out![dst * 2 + 1]! += rightAt(src) * w;
        }
      }
      wsum[dst]! += w;
    }
    prevIn = inPos;
    k += 1;
  }

  if(scheduleOnly)return new Float32Array(0);
  for (let i = 0; i < outFrames; i += 1) {
    const w = wsum[i]!;
    const norm = w > 1e-3 ? 1 / w : 0;
    if (planarOutput) {
      outLeft![i]! *= norm;
      outRight![i]! *= norm;
    } else {
      out![i * 2]! *= norm;
      out![i * 2 + 1]! *= norm;
    }
  }
  return planarOutput ? [outLeft!, outRight!] : out!;
}

function validateTimeMap(
  points: readonly { outputFrame: number; inputFrame: number }[],
  inputFrames: number,
  outputFrames: number,
): readonly { outputFrame: number; inputFrame: number }[] {
  if (points.length < 2 || points.length > 20_000) {
    throw new RangeError("A WSOLA time map must contain between 2 and 20,000 points.");
  }
  let previousOutput = -1;
  let previousInput = -1;
  for (const point of points) {
    if (!Number.isSafeInteger(point.outputFrame)
      || !Number.isSafeInteger(point.inputFrame)
      || point.outputFrame < 0
      || point.outputFrame > outputFrames
      || point.inputFrame < 0
      || point.inputFrame > inputFrames
      || point.outputFrame <= previousOutput
      || point.inputFrame <= previousInput) {
      throw new RangeError("A WSOLA time map must be finite, strictly increasing, and fit the audio buffers.");
    }
    previousOutput = point.outputFrame;
    previousInput = point.inputFrame;
  }
  if (points[0]!.outputFrame !== 0
    || points[0]!.inputFrame !== 0
    || points.at(-1)!.outputFrame !== outputFrames
    || points.at(-1)!.inputFrame !== inputFrames) {
    throw new RangeError("A WSOLA time map must cover the complete input and output buffers.");
  }
  return points;
}

// ---------------------------------------------------------------------------
// Pitch shift
// ---------------------------------------------------------------------------

/**
 * Length-preserving pitch shift by `semitones` (clamped to ±48): WSOLA
 * stretch by 2^(semitones/12) followed by windowed-sinc resampling back to
 * the original length. Returns a new buffer; ±0 semitones returns a copy.
 */
export function pitchShift(
  buffer: StereoBuffer,
  semitones: number,
  sampleRate: number,
): StereoBuffer {
  const st = Number.isFinite(semitones) ? Math.min(48, Math.max(-48, semitones)) : 0;
  if (Math.abs(st) < 1e-4) return Float32Array.from(buffer);
  const frames = buffer.length / 2;
  if (frames === 0) return new Float32Array(0);

  const factor = Math.pow(2, st / 12);
  const stretched = timeStretch(buffer, factor, sampleRate);
  const slen = stretched.length / 2;
  if (slen === 0) return new Float32Array(buffer.length);

  const ratio = frames / slen;
  return resampleStereo(stretched,ratio,frames);
}
