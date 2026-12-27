import { normaliseAutomationPoints, type AutomationPoint } from "../types/arrangement-automation";
/** Independent Instruments gain proposal. It never chooses a stem or moves timing.
 * Inputs are measured spectral attack counts on a common mapped timeline;
 * they are not inferred syllables, emotion, singer identity, or lyrics.
 * Keep this experimental until the arrangement persists the same envelope. */
export type DeliverySpaceWindow = {
  startMs: number;
  endMs: number;
  voiceAttacks: number;
  bedAttacks: number;
  originalBedAttacks: number;
};
export type DeliverySpaceEnvelope = {
  role: "other";
  startMs: number;
  endMs: number;
  medianVoiceAttackRate: number;
  knots: Array<{ atMs: number; gainDb: number }>;
};
export type DeliveryMelodicRole = "other" | "guitar" | "piano";

/** The four-lane and six-lane separator banks describe different musical
 * roles. For delivery-pressure analysis, combine the whole retained melodic
 * group on its common source clock. Do not relabel Deep's residual Other as
 * the full backing or merge the editable tracks. Require the entire known
 * bank, so a missing guitar/piano cannot silently change the estimate. */
export function deliveryMelodicBank(
  stems: readonly {stemType:string;pcm:Float32Array}[],
): {roles:DeliveryMelodicRole[];pcm:Float32Array}|null {
  const types=stems.map(s=>s.stemType).sort().join(",");
  if(types!=="bass,drums,other"&&types!=="bass,drums,guitar,other,piano")return null;
  const length=stems[0]?.pcm.length??0;
  if(!length||length%2||stems.some(s=>s.pcm.length!==length))return null;
  const roles:DeliveryMelodicRole[]=types==="bass,drums,other"?["other"]:["other","guitar","piano"];
  const melodic=roles.map(r=>stems.find(s=>s.stemType===r)!);
  if(melodic.length===1)return {roles,pcm:melodic[0]!.pcm};
  const pcm=Float32Array.from(melodic[0]!.pcm);
  for(const part of melodic.slice(1))for(let i=0;i<pcm.length;i++)pcm[i]+=part.pcm[i]!;
  return {roles,pcm};
}

const MAX_CUT_DB = 3;
const REFERENCE_WINDOW_SECONDS = 9.4;
const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** Dense delivery plus excess melodic attacks relative to the donor's native
 * accompaniment can justify making modest space in the other lane. A loud
 * sustained phrase is not dense. Busy native accompaniment isn't automatically
 * a conflict. Unmeasured / malformed / overlapping windows abstain. */
export function planDeliverySpace(windows: readonly DeliverySpaceWindow[]): DeliverySpaceEnvelope | null {
  if (windows.length < 4 || windows.length > 10000 || windows.some((w, i) =>
    !Number.isFinite(w.startMs) || !Number.isFinite(w.endMs) || w.startMs < 0 || w.endMs - w.startMs < 1000
    || w.endMs - w.startMs > 30000 || (i > 0 && Math.abs(w.startMs - windows[i - 1]!.endMs) > 1)
    || [w.voiceAttacks, w.bedAttacks, w.originalBedAttacks].some(n => !Number.isSafeInteger(n) || n < 0 || n > 2000)
  )) return null;
  const rate = (w: DeliverySpaceWindow) => w.voiceAttacks * 1000 / (w.endMs - w.startMs);
  const active = windows.filter(w => w.voiceAttacks >= 8 && rate(w) >= 8 / REFERENCE_WINDOW_SECONDS)
    .map(rate).sort((a, b) => a - b);
  if (active.length < 4) return null;
  const medianVoiceAttackRate = active[Math.floor(active.length / 2)]!;
  // Work in rates, not a fixed BPM or fixed-window count. Reference constants
  // reproduce the original 9.4s real-song audition when those windows are used.
  const knots = windows.map(w => {
    const seconds = (w.endMs - w.startMs) / 1000;
    const excessRate = (w.bedAttacks - w.originalBedAttacks) / seconds;
    const density = w.voiceAttacks >= 8 ? clamp((rate(w) - medianVoiceAttackRate + 0.15) / 0.75) : 0;
    const excess = clamp((excessRate - 8 / REFERENCE_WINDOW_SECONDS) / (22 / REFERENCE_WINDOW_SECONDS));
    return { atMs: (w.startMs + w.endMs) / 2, gainDb: density > 0 && excess > 0 ? -MAX_CUT_DB * density * excess : 0 };
  });
  if (knots.every(k => k.gainDb >= -0.01)) return null;
  return { role: "other", startMs: windows[0]!.startMs, endMs: windows.at(-1)!.endMs, medianVoiceAttackRate, knots };
}

/**
 * A measured phrase rest is not necessarily the end of delivery pressure.
 * Preserve the already chosen pre-rest contour, and avoid releasing space
 * in the following window when the voice remains dense and the new
 * accompaniment is at least as crowded. Never extend this across later
 * windows, or change the vocal/tempo map.
 */
export function retainDeliverySpaceAfterPause(
  envelope: DeliverySpaceEnvelope,
  windows: readonly DeliverySpaceWindow[],
  resumeMs: number,
): DeliverySpaceEnvelope {
  const i = windows.findIndex(w => resumeMs >= w.startMs && resumeMs < w.endMs);
  if (i < 0 || i + 1 >= windows.length || envelope.knots.length !== windows.length) return envelope;
  const a = windows[i]!, b = windows[i + 1]!;
  const before = envelope.knots[i]!, next = envelope.knots[i + 1]!;
  const seconds = (w: DeliverySpaceWindow) => (w.endMs - w.startMs) / 1000;
  const density = (w: DeliverySpaceWindow) => w.voiceAttacks / seconds(w);
  const excess = (w: DeliverySpaceWindow) => (w.bedAttacks - w.originalBedAttacks) / seconds(w);
  if (resumeMs <= before.atMs || resumeMs >= next.atMs ||
      before.gainDb > -1 || next.gainDb >= -0.25 || next.gainDb <= before.gainDb ||
      density(b) < envelope.medianVoiceAttackRate ||
      excess(b) < Math.max(1.5, excess(a))) return envelope;
  const originalAtResume = 20 * Math.log10(deliverySpaceGainAt(envelope, resumeMs));
  const held = Math.max(-MAX_CUT_DB, before.gainDb);
  const rampEnd = Math.min(next.atMs - 1, resumeMs + Math.min(1200, (next.atMs - resumeMs) / 2));
  if (rampEnd <= resumeMs + 50) return envelope;
  const knots = envelope.knots.flatMap((k, index) => index === i + 1
    ? [{atMs: resumeMs, gainDb: originalAtResume}, {atMs: rampEnd, gainDb: held},
       {...k, gainDb: held}]
    : [{...k}]);
  return {...envelope, knots};
}

/** Continuous, monotonic interpolation around each measured window centre.
 * Gain is unity outside the measured span and never boosts a sample. */
export function deliverySpaceGainAt(envelope: DeliverySpaceEnvelope, timeMs: number): number {
  if (!Number.isFinite(timeMs) || timeMs <= envelope.startMs || timeMs >= envelope.endMs) return 1;
  const knots = envelope.knots;
  let lo = 0, hi = knots.length;
  while (lo < hi) { const i = (lo + hi) >>> 1; if (knots[i]!.atMs < timeMs) lo = i + 1; else hi = i; }
  const a = lo === 0 ? { atMs: envelope.startMs, gainDb: 0 } : knots[lo - 1]!;
  const b = lo === knots.length ? { atMs: envelope.endMs, gainDb: 0 } : knots[lo]!;
  const f = clamp((timeMs - a.atMs) / Math.max(1e-9, b.atMs - a.atMs));
  return 10 ** (Math.max(-MAX_CUT_DB, Math.min(0, a.gainDb + (b.gainDb - a.gainDb) * f)) / 20);
}

/** Returns a new PCM buffer only for the exact selected Instruments lane.
 * Bass/drums/vocals and the input remain untouched. All samples stay at their
 * original clock positions. An omitted proposal returns the same input. */
export function applyDeliverySpace(pcm: Float32Array, sampleRate: number,
  role: string, envelope: DeliverySpaceEnvelope | null): Float32Array {
  if (!envelope || role !== envelope.role) return pcm;
  if (!Number.isSafeInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000 || pcm.length % 2) throw new Error("Invalid stereo PCM");
  const output = Float32Array.from(pcm);
  const first = Math.max(0, Math.floor(envelope.startMs * sampleRate / 1000));
  const end = Math.min(output.length / 2, Math.ceil(envelope.endMs * sampleRate / 1000));
  for (let frame = first; frame < end; frame++) {
    const gain = deliverySpaceGainAt(envelope, frame * 1000 / sampleRate);
    output[2 * frame] *= gain; output[2 * frame + 1] *= gain;
  }
  return output;
}


/** Convert the dB envelope into ordinary editable linear-volume automation.
 * Subdivide each log interpolation until no step exceeds 0.35 dB. The saved
 * lane and preview then share the exact linear gain curve. */
export function deliverySpaceVolumePoints(envelope:DeliverySpaceEnvelope,baseVolume=1):AutomationPoint[]|null {
  if(!Number.isFinite(baseVolume)||baseVolume<0||baseVolume>2)return null;
  const ends=[{atMs:envelope.startMs,gainDb:0},...envelope.knots,{atMs:envelope.endMs,gainDb:0}];
  const points:AutomationPoint[]=[];
  for(let i=0;i+1<ends.length;i++){
    const a=ends[i]!,b=ends[i+1]!,n=Math.max(1,Math.ceil(Math.abs(b.gainDb-a.gainDb)/.35));
    if(b.atMs<=a.atMs||!Number.isFinite(a.gainDb)||a.gainDb < -3||a.gainDb>0)return null;
    for(let j=0;j<n;j++){const f=j/n;points.push({timelineMs:Math.round(a.atMs+(b.atMs-a.atMs)*f),value:baseVolume*10**((a.gainDb+(b.gainDb-a.gainDb)*f)/20)});}
  }
  points.push({timelineMs:Math.round(envelope.endMs),value:baseVolume});
  return normaliseAutomationPoints("volume",points);
}

/** Renderer and Studio use the same volume interpolation. The lane contains
 * relative gain values when baseVolume is 1; Studio uses its static fader
 * value as baseVolume. No changes to samples or timebase on other roles. */
export function applyDeliverySpacePoints(pcm:Float32Array,sampleRate:number,points:readonly AutomationPoint[]):Float32Array {
  if(!points.length)return pcm;
  if(!Number.isSafeInteger(sampleRate)||sampleRate<8000||sampleRate>192000||pcm.length%2)throw new Error("Invalid stereo PCM");
  let index=0;const output=Float32Array.from(pcm);
  const first=Math.max(0,Math.floor(points[0]!.timelineMs*sampleRate/1000));
  const end=Math.min(output.length/2,Math.ceil(points.at(-1)!.timelineMs*sampleRate/1000));
  for(let frame=first;frame<end;frame++){
    const ms=frame*1000/sampleRate;while(index+1<points.length&&points[index+1]!.timelineMs<ms)index++;
    const a=points[index]!,b=points[Math.min(index+1,points.length-1)]!;
    const f=clamp((ms-a.timelineMs)/Math.max(1,b.timelineMs-a.timelineMs)),g=a.value+(b.value-a.value)*f;
    output[2*frame]*=g;output[2*frame+1]*=g;
  }
  return output;
}
