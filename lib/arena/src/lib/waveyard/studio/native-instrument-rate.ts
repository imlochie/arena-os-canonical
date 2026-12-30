import {measureCoherentPulseBands} from "./native-coherent-pulse-batch";
import {weightedPulseEnvelopeSet,measureCoherentPulse} from "./native-coherent-pulse";
import {prepareWholeRoleSource,donorClipTempoMap,cropPreparedRole} from "./local-tempo-map";
import {measureRenderedInstrumentSupport} from "./full-length-instrument-fit";
import {measureVocalBackingPitchBank,downsampleToAnalysisPcm} from "./mashup";
import {detectBassPitchSegments} from "../worker-local/analysis-engine";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";

export type InstrumentPhysicalWitness={sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;frames:number;selectedBpm:number;rawDoubleBpm:number;drumDoubleBpm:number;rawBands:number[];drumBands:number[]};
export type InstrumentTransferSummary={matched:number;heldout:number;beforeMedianMs:number;afterMedianMs:number;beforeP90Ms:number;afterP90Ms:number;beforeCorrelation:number;afterCorrelation:number};
type Support=NonNullable<ReturnType<typeof measureRenderedInstrumentSupport>>;
export type NativeInstrumentRateProof={version:"instrument-physical-rate-v1";lead:InstrumentPhysicalWitness;donor:InstrumentPhysicalWitness;stemChecksumSha256:string;previousRatio:number;ratio:number;entryFrame:number;pitchSemitones:number;transfer:InstrumentTransferSummary;before:Support;after:Support};
type EnvelopeSet=ReturnType<typeof weightedPulseEnvelopeSet>;
const bands=["low","middle","upper"] as const;
const med=(xs:number[])=>{const a=[...xs].sort((x,y)=>x-y);return (a[Math.floor((a.length-1)/2)]!+a[Math.floor(a.length/2)]!)/2;};
const finite=(x:number)=>Number.isFinite(x);
const canonical=(x:unknown):unknown=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):x;
const checksum=(x:string)=>/^[a-f0-9]{64}$/i.test(x);
export function validInstrumentWitness(w:InstrumentPhysicalWitness){
 return !!w&&typeof w.sourceId==="string"&&checksum(w.sourceChecksumSha256)&&checksum(w.drumChecksumSha256)&&Number.isSafeInteger(w.frames)&&w.frames>=45*44100&&w.frames<=300*44100&&
 finite(w.selectedBpm)&&w.selectedBpm>=40&&w.selectedBpm<=180&&[w.rawDoubleBpm,w.drumDoubleBpm].every(x=>finite(x)&&Math.abs(x/(2*w.selectedBpm)-1)<=.02)&&
 Math.abs(w.rawDoubleBpm-w.drumDoubleBpm)<=.12&&Array.isArray(w.rawBands)&&w.rawBands.length>=1&&w.rawBands.length<=3&&Array.isArray(w.drumBands)&&w.drumBands.length>=2&&w.drumBands.length<=3&&
 [...w.rawBands,...w.drumBands].every(x=>finite(x)&&Math.abs(x-w.drumDoubleBpm)<=.12);
}
/** Frequency only, never a phase-origin inference. Require two independently
 * corroborating isolated bands, original broadband and one fixed raw band. */
export function measureInstrumentPhysicalWitness(input:{sourceId:string;sourceChecksumSha256:string;drumChecksumSha256:string;selectedBpm:number;original:Float32Array;drums:Float32Array}):InstrumentPhysicalWitness|null{
 const {original,drums,selectedBpm,...identity}=input;
 if(original.length!==drums.length||original.length%2||original.length<45*88200||original.length>300*88200||!finite(selectedBpm)||selectedBpm<40||selectedBpm>180)return null;
 const read=(pcm:Float32Array)=>{const e=weightedPulseEnvelopeSet(pcm);const measure=(k:keyof EnvelopeSet)=>measureCoherentPulse({...e[k],coarseBpm:selectedBpm*2});const broad=measure("all");if(!broad?.stable)return null;
  const bandFit=measureCoherentPulseBands({low:e.low,middle:e.middle,upper:e.upper},selectedBpm*2);
  const stable=bands.map(k=>bandFit[k]).filter(p=>p?.stable).map(p=>p!.bpm);return {bpm:broad.bpm,bands:stable};};
 const raw=read(original),d=read(drums);if(!raw||!d)return null;
 const w={...identity,frames:original.length/2,selectedBpm,rawDoubleBpm:raw.bpm,drumDoubleBpm:d.bpm,rawBands:raw.bands,drumBands:d.bands};
 return validInstrumentWitness(w)?w:null;
}
export function instrumentTransferAccepted(t:InstrumentTransferSummary){
 return !!t&&Number.isInteger(t.matched)&&t.matched>=12&&Number.isInteger(t.heldout)&&t.heldout>=6&&t.heldout<t.matched&&
 [t.beforeMedianMs,t.afterMedianMs,t.beforeP90Ms,t.afterP90Ms].every(x=>finite(x)&&x>=0&&x<=500)&&
 [t.beforeCorrelation,t.afterCorrelation].every(x=>finite(x)&&x>=.2&&x<=1+1e-8)&&
 t.beforeMedianMs>=20&&t.beforeP90Ms>=40&&t.afterMedianMs<=15&&t.afterMedianMs<=t.beforeMedianMs*.5&&t.afterP90Ms<=30&&t.afterP90Ms<=t.beforeP90Ms*.5&&t.afterCorrelation>=t.beforeCorrelation-.05;
}
function fitWindow(a:EnvelopeSet,b:EnvelopeSet,ratio:number,lo:number){
 let best={corr:-2,lag:0};const from=Math.ceil(lo/a.low.frameMs),to=Math.floor((lo+5000)/a.low.frameMs);
 for(let lag=-250;lag<=250;lag+=10){let c=0;for(const band of bands){
  const s=a[band],d=b[band];let sx=0,sy=0,xx=0,yy=0,xy=0,n=0;
  for(let i=from;i<to;i++){const pos=(i*s.frameMs*ratio+lag)/d.frameMs,j=Math.floor(pos);if(j<0||j+1>=d.envelope.length)continue;
   const x=s.envelope[i]!,y=d.envelope[j]!*(1-(pos-j))+d.envelope[j+1]!*(pos-j);sx+=x;sy+=y;xx+=x*x;yy+=y*y;xy+=x*y;n++;}
  if(n<100){c=-6;break;}c+=(xy-sx*sy/n)/Math.sqrt(Math.max(1e-9,(xx-sx*sx/n)*(yy-sy*sy/n)));
 }c/=bands.length;if(c>best.corr)best={corr:c,lag};}
 return best;
}
/** Same actual source windows, first four training matches establish only
 * a constant offset. Every other alternating held-out window assesses drift. */
export function measureInstrumentTransfer(source:Float32Array,before:Float32Array,after:Float32Array,ratio:number):InstrumentTransferSummary|null{
 const a=weightedPulseEnvelopeSet(source),old=weightedPulseEnvelopeSet(before),next=weightedPulseEnvelopeSet(after);
 const rows:Array<{train:boolean;old:ReturnType<typeof fitWindow>;next:ReturnType<typeof fitWindow>}>=[];for(let at=8000;at+5000<=a.low.envelope.length*a.low.frameMs-8000;at+=8000){
   const x=fitWindow(a,old,ratio,at),y=fitWindow(a,next,ratio,at);
   if(x.corr>=.2&&y.corr>=.2)rows.push({train:(at/8000)%2===1,old:x,next:y});
 }
 const train=rows.filter(r=>r.train).slice(0,4),hold=rows.filter(r=>!r.train);if(train.length!==4||hold.length<6)return null;
 const summarize=(k:"old"|"next")=>{const offset=med(train.map(r=>r[k].lag)),errs=hold.map(r=>Math.abs(r[k].lag-offset)).sort((a,b)=>a-b);return {median:med(errs),p90:errs[Math.ceil(.9*errs.length)-1]!,corr:med(rows.map(r=>r[k].corr))};};
 const o=summarize("old"),n=summarize("next");
 return {matched:rows.length,heldout:hold.length,beforeMedianMs:o.median,afterMedianMs:n.median,beforeP90Ms:o.p90,afterP90Ms:n.p90,beforeCorrelation:o.corr,afterCorrelation:n.corr};
}
export function instrumentRateHarmonyRetained(a:Support,b:Support){
 const good=(s:Support)=>!!s&&finite(s.activeMs)&&s.activeMs>0&&[s.bass,s.vocal].every(x=>[x.first,x.second,x.mean].every(v=>finite(v)&&v>=0&&v<=1+1e-8)&&[x.firstMs,x.secondMs].every(v=>finite(v)&&v>=4000))&&s.bass.firstMs>=8000&&s.bass.secondMs>=8000;
 return good(a)&&good(b)&&b.activeMs>=a.activeMs*.95&&[["bass",.025],["vocal",.025]].every(([k,t])=>{const x=a[k as "bass"|"vocal"],y=b[k as "bass"|"vocal"];return y.firstMs>=x.firstMs*.95&&y.secondMs>=x.secondMs*.95&&y.first>=x.first-(t as number)&&y.second>=x.second-(t as number)&&y.mean>=x.mean-.015;});
}
function eligible(plan:NativeRoleClockPlan){
 const r=plan.roles.find(x=>x.role==="other");
 if(!r||r.native||plan.nativeDeepBacking||plan.crossPulse||plan.roles.length!==4||new Set(plan.roles.map(x=>x.role)).size!==4||plan.roles.some(x=>x!==r&&(!x.native||x.sourceId!==plan.leadSourceId||x.entryFrame!==0||x.durationRatio!==1||x.pitchSemitones!==0||x.preparedSourceFrames!==plan.durationFrames||x.preparedOutputFrames!==plan.durationFrames||x.passes.length!==1||x.passes[0]!.timelineStartFrame!==0||x.passes[0]!.sourceOffsetFrame!==0||x.passes[0]!.durationFrames!==plan.durationFrames||x.passes[0]!.sourceDurationFrames!==plan.durationFrames||x.passes[0]!.tempoMap!==null))||
 !plan.clockRefinement||r.passes.length!==2||r.preparedSourceFrames<45*44100||r.preparedSourceFrames>300*44100||plan.durationFrames>300*44100||r.renderMode||r.restartGapFrames||r.warpPoints||r.quietPhraseRotation||
 !r.pitchSemitones||Math.abs(r.pitchSemitones)>4||r.passes[0]?.sourceOffsetFrame!==0||r.passes[0]?.sourceDurationFrames!==r.preparedSourceFrames)return null;
 return r;
}
function proposedRatio(plan:NativeRoleClockPlan,lead:InstrumentPhysicalWitness,donor:InstrumentPhysicalWitness){
 const r=eligible(plan),grid=plan.clockRefinement;if(!r||!grid||!validInstrumentWitness(lead)||!validInstrumentWitness(donor))return null;
 const drum=plan.roles.find(x=>x.role==="drums")!;
 if(lead.sourceId!==plan.leadSourceId||lead.sourceChecksumSha256!==drum.sourceChecksumSha256||lead.drumChecksumSha256!==drum.stemChecksumSha256||lead.frames!==drum.preparedSourceFrames||
 donor.sourceId!==r.sourceId||donor.sourceChecksumSha256!==r.sourceChecksumSha256||donor.frames!==r.preparedSourceFrames||Math.abs(lead.drumDoubleBpm/2-grid.lead.bpm)>.05||
 Math.abs(lead.selectedBpm/grid.lead.bpm-1)>.02||Math.abs(donor.selectedBpm/grid.donor.bpm-1)>.02)return null;
 const family=grid.durationRatio/(grid.donor.bpm/grid.lead.bpm);
 if(Math.abs(family-1)>1e-8)return null;
 const ratio=donor.drumDoubleBpm/2/grid.lead.bpm,change=Math.abs(ratio-grid.durationRatio)*r.preparedSourceFrames/44.1;
 if(!finite(ratio)||ratio<.75||ratio>1.33||Math.abs(ratio/grid.durationRatio-1)>.003||change<60||change>300)return null;
 return ratio;
}
function ratePlacement(r:NativeRolePlacement,ratio:number,frames:number){
 const whole=Math.round(r.preparedSourceFrames*ratio);if(r.entryFrame+whole>=frames)return null;
 const passes=[];for(let at=r.entryFrame;at<frames;at+=whole){
  const n=Math.min(frames-at,whole),sourceFrames=n===whole?r.preparedSourceFrames:Math.min(r.preparedSourceFrames,Math.ceil(n/ratio));
  const map=donorClipTempoMap(sourceFrames/44.1,n/44.1,ratio);if(!map)return null;
  passes.push({timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:sourceFrames,tempoMap:map});
 }
 return passes.length===r.passes.length?{...r,durationRatio:ratio,preparedOutputFrames:whole,passes}:null;
}
function renderPrepared(r:NativeRolePlacement,pcm:Float32Array,frames:number){
 const out=new Float32Array(frames*2);
 for(const p of r.passes){const slice=cropPreparedRole(pcm,{sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,timelineStartFrame:p.timelineStartFrame,clipFrames:p.durationFrames,pitchSemitones:r.pitchSemitones,taper:true},0,p.durationFrames);if(!slice)return null;out.set(slice,p.timelineStartFrame*2);}return out;
}
const sal=(pcm:Float32Array)=>{const bank=measureVocalBackingPitchBank(pcm,44100,"melody");return bank.windows.map(w=>({startMs:Math.max(0,w.atMs-bank.hopMs/2),endMs:Math.min(bank.durationMs,w.atMs+bank.hopMs/2),relativeChroma:w.chroma.map(x=>x/Math.max(...w.chroma,1e-9))}));};
/** Plan-local fractional rate correction at the SAME accepted entry and pitch.
 * No movement of retained stems; no source truncation, no inferred meter. */
export function fitNativeInstrumentRate(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],lead:InstrumentPhysicalWitness,donor:InstrumentPhysicalWitness):NativeRoleClockPlan{
 const ratio=proposedRatio(plan,lead,donor),r=eligible(plan);
 if(!r||ratio===null||Math.abs(r.durationRatio-plan.clockRefinement!.durationRatio)>1e-9)return plan;
 const candidate=ratePlacement(r,ratio,plan.durationFrames);if(!candidate)return plan;
 const role=(p:NativeRolePlacement)=>selected.find(s=>s.role===p.role&&s.sourceId===p.sourceId&&s.sourceChecksumSha256===p.sourceChecksumSha256&&s.stemChecksumSha256===p.stemChecksumSha256&&s.pcm.length===p.preparedSourceFrames*2&&s.sampleRate===44100)?.pcm;
 const src=role(r),b=role(plan.roles.find(x=>x.role==="bass")!),v=role(plan.roles.find(x=>x.role==="vocals")!);if(!src||!b||!v)return plan;
 const beforePcm=prepareWholeRoleSource(src,r.durationRatio,r.pitchSemitones),afterPcm=prepareWholeRoleSource(src,ratio,r.pitchSemitones);
 if(beforePcm.length!==r.preparedOutputFrames*2||afterPcm.length!==candidate.preparedOutputFrames*2)return plan;
 const transfer=measureInstrumentTransfer(src,beforePcm,afterPcm,ratio);if(!transfer||!instrumentTransferAccepted(transfer))return plan;
 const old=renderPrepared(r,beforePcm,plan.durationFrames),next=renderPrepared(candidate,afterPcm,plan.durationFrames);if(!old||!next)return plan;
 const retainedBass=detectBassPitchSegments(downsampleToAnalysisPcm(b)),vocal=sal(v),durationMs=plan.durationFrames/44.1;
 const before=measureRenderedInstrumentSupport({source:sal(old),retainedBass,vocal,durationMs}),after=measureRenderedInstrumentSupport({source:sal(next),retainedBass,vocal,durationMs});
 if(!before||!after||!instrumentRateHarmonyRetained(before,after))return plan;
 const proof:NativeInstrumentRateProof={version:"instrument-physical-rate-v1",lead,donor,stemChecksumSha256:r.stemChecksumSha256,previousRatio:r.durationRatio,ratio,entryFrame:r.entryFrame,pitchSemitones:r.pitchSemitones,transfer,before,after};
 const result={...plan,roles:plan.roles.map(x=>x===r?candidate:x),nativeInstrumentRate:proof};
 return validateNativeInstrumentRatePlan(result)?result:plan;
}
export function validateNativeInstrumentRatePlan(plan:NativeRoleClockPlan){
 const p=plan.nativeInstrumentRate;if(!p)return true;
 if(plan.nativeInstrumentPocket){
  // The existing rate proof describes the previous contiguous placement.
  // Reconstruct that geometry for validation; the pocket proof independently
  // validates the accepted new entry and repeat.
  const r=plan.roles.find(x=>x.role==="other");if(!r)return false;
  const {restartGapFrames:_,renderMode:mode,...withoutGap}=r;if(mode!==undefined&&(mode!=="fused-instrument-spectral-v1"||!plan.nativeInstrumentSpectral))return false;const base=ratePlacement({...withoutGap,entryFrame:p.entryFrame},p.ratio,plan.durationFrames);if(!base)return false;
  const {nativeInstrumentPocket:__,nativeInstrumentSpectral:___,...original}=plan;
  return validateNativeInstrumentRatePlan({...original,roles:plan.roles.map(x=>x===r?base:x)});
 }
 const r=eligible(plan);if(!r||p.version!=="instrument-physical-rate-v1"||p.stemChecksumSha256!==r.stemChecksumSha256||p.entryFrame!==r.entryFrame||p.pitchSemitones!==r.pitchSemitones||
 p.previousRatio!==plan.clockRefinement?.durationRatio||p.ratio!==r.durationRatio||!instrumentTransferAccepted(p.transfer)||!instrumentRateHarmonyRetained(p.before,p.after))return false;
 const ratio=proposedRatio(plan,p.lead,p.donor);if(ratio!==p.ratio)return false;
 const expected=ratePlacement(r,ratio,plan.durationFrames);
 return !!expected&&JSON.stringify(canonical(expected.passes))===JSON.stringify(canonical(r.passes))&&expected.preparedOutputFrames===r.preparedOutputFrames;
}
