import {chromaFromPcm,ANALYSIS_PCM_RATE} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import {measureVocalBackingPitchBank} from "./full-length-vocal-harmony";
import {refineVerifiedNativeClock} from "./native-clock-refinement";
import {matchHarmonyCoreChroma} from "./native-harmony-core";
import {corroborateRecurringHarmony,type RecurringHarmonyBeat} from "./native-recurring-harmony";
import {HARMONY_CHORD_TEMPLATES} from "../types/harmony-analysis";
import type {NativeRoleClock} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
export type NativeRecurringCoreSummary={method?:"direct-source-windows";periodBeats:number;heldOutNamed:number;heldOutAgreed:number;directCoverage:number;recurrenceCoverage:number;chordCount:number};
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

/** A non-repeating or uncertain tempo grid is not evidence that the
 * accompaniment has no locally measurable harmony. Measure independently
 * named cores in fixed source intervals, requiring both subwindows and
 * a separate spectral peak bank to agree. Never extrapolate over gaps. */
export function measureNativeDirectChordCores(clock:NativeRoleClock,bass:NativeRolePcm,other:NativeRolePcm){
 const valid=(s:NativeRolePcm,role:"bass"|"other")=>s.role===role&&s.sourceId===clock.sourceId&&s.sourceChecksumSha256===clock.sourceChecksumSha256&&s.stemChecksumSha256===clock.stemChecksums[role]&&s.sampleRate===44100&&s.pcm.length===clock.frames*2;
 const duration=clock.frames/44.1;
 if(duration<45000||duration>900000||!valid(bass,"bass")||!valid(other,"other")||bass.pcm===other.pcm||bass.stemChecksumSha256===other.stemChecksumSha256)return null;
 const mono=downsampleToAnalysisPcm(other.pcm),bassBank=measureVocalBackingPitchBank(bass.pcm,44100,"bass"),melodyBank=measureVocalBackingPitchBank(other.pcm,44100,"melody");
 const chords:{start:number;end:number;pcs:number[]}[]=[];
 const average=(bank:typeof melodyBank,start:number,end:number)=>{
  const rows=bank.windows.filter(w=>w.atMs>=start&&w.atMs<end);
  return rows.length>=2?Array.from({length:12},(_,k)=>rows.reduce((sum,w)=>sum+w.chroma[k]!,0)/rows.length):null;
 };
 for(let start=0;start+2000<=duration;start+=2000){
  const labels=[0,1000].flatMap(offset=>{
   const from=start+offset,to=from+1000,pcm=mono.subarray(Math.round(from*ANALYSIS_PCM_RATE/1000),Math.round(to*ANALYSIS_PCM_RATE/1000));
   const peak=average(melodyBank,from,to);let energy=0;for(const x of pcm)energy+=x*x;
   if(!peak||energy/Math.max(1,pcm.length)<=1e-6)return [];
   return [matchHarmonyCoreChroma(chromaFromPcm(pcm)),matchHarmonyCoreChroma(peak)];
  });
  const first=labels[0];if(labels.length!==4||!first||first.root===null||!labels.every(x=>x.root===first.root&&x.quality===first.quality))continue;
  const template=HARMONY_CHORD_TEMPLATES.find(t=>t.quality===first.quality);if(!template)continue;
  const pcs=template.intervals.map(p=>(p+first.root!)%12);
  // Independently retain bass evidence in BOTH halves, but do not infer a
  // chord from bass alone or demand an always-root bass line.
  const bs=[average(bassBank,start,start+1000),average(bassBank,start+1000,start+2000)];
  if(bs.some(b=>!b||pcs.reduce((sum,p)=>sum+b[p]!,0)<.55))continue;
  // Half-window FFT support extends around the measurement center. Keep
  // only the interior, never imply a measured chord right at a transition.
  chords.push({start:start+375,end:start+1625,pcs});
 }
 const directCoverage=chords.reduce((sum,x)=>sum+x.end-x.start,0)/duration;
 if(chords.length<12||directCoverage<.20||[0,1,2,3].some(q=>chords.filter(c=>Math.floor(c.start/duration*4)===q).length<3))return null;
 const summary:NativeRecurringCoreSummary={method:"direct-source-windows",periodBeats:0,heldOutNamed:0,heldOutAgreed:0,directCoverage,recurrenceCoverage:0,chordCount:chords.length};
 return {summary,chords,bassBank,melodyBank};
}
