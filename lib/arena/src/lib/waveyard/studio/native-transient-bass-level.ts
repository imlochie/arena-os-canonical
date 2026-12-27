import {detectBassPitchSegments,detectSpectralAttacks} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm} from "./mashup";
import type {measureFusedBassLevels} from "./native-fused-bass-evidence";
type Standard=NonNullable<ReturnType<typeof measureFusedBassLevels>>;
type Quarter={energyWindows:number;localEnergyMedianDb:number;localEnergyP90AbsDb:number;activeNotes:number;noteEnergyShare:number;noteCoverage:number;noteExact:number;noteP90AbsDb:number;noteLosses:number;loudNoteGains:number;quietNoteGainEnergyShare:number;farOutlierEnergyShare:number;farLossEnergyShare:number};
export type TransientBassLevelEvidence={version:"source-note-energy-v1";quarters:Quarter[]};
const quant=(a:number[],p:number)=>[...a].sort((x,y)=>x-y)[Math.max(0,Math.ceil(p*a.length)-1)]??Infinity;
const db=(a:Float32Array,t:number,u:number)=>{
 const s=Math.max(0,Math.round(t*44.1))*2,e=Math.min(a.length,Math.round(u*44.1)*2);
 if(e<=s)return -Infinity;
 let sum=0;for(let i=s;i<e;i++)sum+=a[i]!**2;
 return 10*Math.log10(Math.max(1e-20,sum/(e-s)));
};
const energy=(d:number)=>10**(d/10);
/** Preserve the ORIGINAL 100ms Bass-level control. A narrow alternative
 * exists only when its local active-window deviation is the sole failure
 * and separate source-note, smaller-than-a-phrase energy, and quiet
 * evidence establish that no actual Bass performance was lost. */
export function transientBassLevelAccepted(standard:Standard|null,evidence:TransientBassLevelEvidence|null){
 if(!standard||standard.length!==4||!evidence||evidence.version!=="source-note-energy-v1"||evidence.quarters.length!==4)return false;
 if(standard.some(q=>q.active<20||q.activeMedianDb===null||Math.abs(q.activeMedianDb)>.5||q.activeP90AbsDb===null||q.activeP90AbsDb>3||
    q.quiet>0&&(q.quietSourceP90Db===null||q.quietPreparedP90Db===null||q.quietPreparedP90Db>-45||q.quiet>=3&&q.quietSourceP90Db>=-75&&q.quietPreparedP90Db-q.quietSourceP90Db>3)))return false;
 if(!standard.some(q=>q.activeP90AbsDb!>1.25))return false;
 return evidence.quarters.every(q=>Object.values(q).every(Number.isFinite)&&q.energyWindows>=40&&Math.abs(q.localEnergyMedianDb)<=.5&&q.localEnergyP90AbsDb<=1.25&&
   q.activeNotes>=60&&q.noteEnergyShare>=.45&&q.noteEnergyShare<=1.001&&q.noteCoverage>=.8&&q.noteCoverage<=1.001&&q.noteExact>=.95&&q.noteP90AbsDb<=1.75&&
   q.noteLosses===0&&q.loudNoteGains===0&&q.quietNoteGainEnergyShare<=.005&&q.farOutlierEnergyShare<=.005&&q.farLossEnergyShare<=.0025);
}
/** Non-destructive verification against source-time aligned actual prepared
 * samples. No search for a gain-minimizing offset, synthesized note or
 * silence filling. The source-defined event boundary classification and
 * per-note interior energy are independent of the output. */
export function measureTransientBassLevels(source:Float32Array,prepared:Float32Array,ratio:number,standard:Standard|null,pitchSemitones:number):TransientBassLevelEvidence|null{
 const frames=source.length/2,span=frames/44.1;
 // Only unchanged-pitch, percussive sources in this narrowly bounded role
 // lane; other pitch moves still use the ordinary Bass proof.
 if(pitchSemitones!==0||!Number.isSafeInteger(frames)||span<90000||span>360000||!Number.isFinite(ratio)||ratio<.75||ratio>1.33||
   prepared.length!==Math.round(frames*ratio)*2||!standard||!standard.some(q=>q.activeP90AbsDb!==null&&q.activeP90AbsDb>1.25))return null;
 const sm=downsampleToAnalysisPcm(source),pm=downsampleToAnalysisPcm(prepared);
 const notes=detectBassPitchSegments(sm).filter(n=>n.confidence>=.55&&n.endMs-n.startMs>=80&&n.startMs>=0&&n.endMs<=span);
 const pn=detectBassPitchSegments(pm).filter(n=>n.confidence>=.55);
 // Distinct, ordered source note spans may not double-count total energy.
 if(notes.some((n,i)=>i>0&&n.startMs<notes[i-1]!.endMs))return null;
 const boundaries=[...detectSpectralAttacks(sm).filter(a=>a.confidence>=.5&&a.strength>=.15).map(a=>a.timestampMs),...notes.flatMap(n=>[n.startMs,n.endMs])].sort((a,b)=>a-b);
 const levels=(win:number)=>{
  const rows:{t:number;src:number;err:number}[]=[];
  for(let t=win*2;t+win<span-win*2;t+=win){const src=db(source,t,t+win),after=db(prepared,t*ratio,(t+win)*ratio);if(!Number.isFinite(src)||!Number.isFinite(after))return [];rows.push({t,src,err:after-src});}
  const threshold=Math.max(-50,quant(rows.map(r=>r.src),.9)-20);
  return rows.filter(r=>r.src>=threshold);
 };
 const coarse=levels(400),fine=levels(100);
 if(!coarse.length||!fine.length)return null;
 const rows=notes.flatMap(n=>{
  const edge=Math.min(25,(n.endMs-n.startMs)*.15),a=n.startMs+edge,b=n.endMs-edge,duration=(b-a)*ratio;
  const src=db(source,a,b),after=db(prepared,a*ratio,b*ratio);
  if(!Number.isFinite(src)||!Number.isFinite(after)||src<-45)return [];
  let observed=0,exact=0;
  for(const p of pn){const overlap=Math.max(0,Math.min(p.endMs,b*ratio)-Math.max(p.startMs,a*ratio));observed+=overlap;if(p.midiNote===n.midiNote)exact+=overlap;}
  // Overlap over-count indicates ambiguous detected output notes, not extra
  // proof. Count missing or conflicting note time against the candidate.
  if(observed>duration*1.001)return [{at:n.startMs,duration,src,after,coverage:0,exact:0}];
  return [{at:n.startMs,duration,src,after,coverage:Math.min(1,observed/duration),exact:Math.min(1,exact/Math.max(observed,1e-9))}];
 });
 const quarters=Array.from({length:4},(_,i):Quarter=>{
  const lo=span*i/4,hi=span*(i+1)/4,inside=(t:number)=>t>=lo&&t<hi;
  const local=coarse.filter(r=>inside(r.t)),active=fine.filter(r=>inside(r.t)),note=rows.filter(r=>inside(r.at));
  const expected=note.reduce((a,n)=>a+n.duration,0),covered=note.reduce((a,n)=>a+n.duration*n.coverage,0),exact=note.reduce((a,n)=>a+n.duration*n.coverage*n.exact,0);
  const totalEnergy=energy(db(source,lo,hi))*(hi-lo)*ratio,activeEnergy=active.reduce((a,r)=>a+energy(r.src),0);
  const gains=note.filter(n=>n.after-n.src>3),far=active.filter(r=>Math.abs(r.err)>1.25&&!boundaries.some(t=>t>=r.t-25&&t<=r.t+125));
  return {energyWindows:local.length,localEnergyMedianDb:quant(local.map(r=>r.err),.5),localEnergyP90AbsDb:quant(local.map(r=>Math.abs(r.err)),.9),
   activeNotes:note.length,noteEnergyShare:note.reduce((a,n)=>a+n.duration*energy(n.src),0)/Math.max(1e-9,totalEnergy),noteCoverage:covered/Math.max(1e-9,expected),noteExact:exact/Math.max(1e-9,covered),
   noteP90AbsDb:quant(note.map(n=>Math.abs(n.after-n.src)),.9),noteLosses:note.filter(n=>n.after-n.src< -3).length,
   loudNoteGains:gains.filter(n=>n.src> -35||n.after> -30).length,quietNoteGainEnergyShare:gains.reduce((a,n)=>a+n.duration*Math.max(0,energy(n.after)-energy(n.src)),0)/Math.max(1e-9,totalEnergy),
   farOutlierEnergyShare:far.reduce((a,r)=>a+energy(r.src),0)/Math.max(1e-9,activeEnergy),farLossEnergyShare:far.filter(r=>r.err< -3).reduce((a,r)=>a+energy(r.src),0)/Math.max(1e-9,activeEnergy)};
 });
 const evidence={version:"source-note-energy-v1" as const,quarters};
 return transientBassLevelAccepted(standard,evidence)?evidence:null;
}
