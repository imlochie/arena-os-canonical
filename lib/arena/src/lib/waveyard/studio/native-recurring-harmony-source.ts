import {chromaFromPcm,ANALYSIS_PCM_RATE} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import {measureVocalBackingPitchBank} from "./full-length-vocal-harmony";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
import {matchHarmonyCoreChroma} from "./native-harmony-core";
import {corroborateRecurringHarmony,type RecurringHarmonyBeat} from "./native-recurring-harmony";
import {HARMONY_CHORD_TEMPLATES} from "../types/harmony-analysis";
import type {NativeRoleClock} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
export type NativeRecurringCoreSummary={periodBeats:number;heldOutNamed:number;heldOutAgreed:number;directCoverage:number;recurrenceCoverage:number;chordCount:number};
/** Exact current source accompaniment, not candidate vocal or reference
 * recordings. Recurrence is verified from the observed source grid, not a
 * grid inferred from the vocal or a hard-coded song progression. */
export function measureNativeRecurringChordCores(clock:NativeRoleClock,bass:NativeRolePcm,other:NativeRolePcm){
 const valid=(s:NativeRolePcm,role:"bass"|"other")=>s.role===role&&s.sourceId===clock.sourceId&&s.sourceChecksumSha256===clock.sourceChecksumSha256&&s.stemChecksumSha256===clock.stemChecksums[role]&&s.sampleRate===44100&&s.pcm.length===clock.frames*2;
 if(!valid(bass,"bass")||!valid(other,"other"))return null;
 const duration=clock.frames/44.1,verified=refineVerifiedNativeClock({...clock,durationMs:duration});
 if(!verified||duration<60000||clock.beatGridMs.length>2300)return null;
 const mono=downsampleToAnalysisPcm(other.pcm),bassBank=measureVocalBackingPitchBank(bass.pcm,44100,"bass"),peak=measureVocalBackingPitchBank(other.pcm,44100,"melody");
 const avg=(bank:typeof bassBank,start:number,end:number)=>{const rows=bank.windows.filter(x=>x.atMs>=start&&x.atMs<end);return Array.from({length:12},(_,k)=>rows.reduce((s,x)=>s+x.chroma[k]!,0)/Math.max(1,rows.length));};
 const beats:RecurringHarmonyBeat[]=[];
 for(let i=1;i+2<clock.beatGridMs.length;i++){const start=clock.beatGridMs[i]!,end=clock.beatGridMs[i+1]!,v=mono.subarray(Math.max(0,Math.floor(start*ANALYSIS_PCM_RATE/1000)),Math.min(mono.length,Math.floor(end*ANALYSIS_PCM_RATE/1000)));
  let sq=0;for(const x of v)sq+=x*x;const c=sq/Math.max(1,v.length)>1e-6?chromaFromPcm(v):Array(12).fill(0),p=avg(peak,start,end),b=avg(bassBank,start,end),chromaLabel=matchHarmonyCoreChroma(c),peakLabel=matchHarmonyCoreChroma(p);
  const direct=chromaLabel.root!==null&&chromaLabel.root===peakLabel.root&&chromaLabel.quality===peakLabel.quality?{...chromaLabel,confidence:Math.min(chromaLabel.confidence,peakLabel.confidence)}:null;
  beats.push({ordinal:i,startMs:start,endMs:end,chroma:c,peak:p,bass:b,direct,chromaLabel,peakLabel});
 }
 const recurrence=corroborateRecurringHarmony(beats,duration);
 if(!recurrence||recurrence.status!=="measured")return null;
 const direct=beats.filter(x=>x.direct).map(x=>({start:x.startMs,end:x.endMs,label:x.direct!})),recovered=recurrence.predictions.map(x=>({start:x.startMs,end:x.endMs,label:x.label}));
 const chords=[...direct,...recovered].sort((a,b)=>a.start-b.start).flatMap(x=>{const t=HARMONY_CHORD_TEMPLATES.find(t=>t.quality===x.label.quality);return t&&x.label.root!==null?[{start:x.start,end:x.end,pcs:t.intervals.map(p=>(p+x.label.root!)%12)}]:[];});
 const coverage=(x:readonly {start:number;end:number}[])=>x.reduce((s,x)=>s+x.end-x.start,0)/duration;
 const summary:NativeRecurringCoreSummary={periodBeats:recurrence.period,heldOutNamed:recurrence.held,heldOutAgreed:recurrence.heldMatch,directCoverage:coverage(direct),recurrenceCoverage:coverage(recovered),chordCount:chords.length};
 return {summary,chords,bassBank,melodyBank:peak};
}
