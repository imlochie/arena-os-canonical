import {validateNativeSelectedInstrumentClockPlan} from "./native-selected-instrument-clock-geometry";
import {validateNativeMelodicPairRepeat} from "./native-melodic-pair-repeat-geometry";
/** Independently fit the first and repeated Instruments entry, preserving
 * every native role and the complete first fitted donor. Source percussion
 * is observed only as a rhythmic witness; it is never mixed or borrowed. */
import {measureRoleBandNovelty} from "./native-melodic-cross-meter";
import {prepareWholeRoleSource,cropPreparedRole,donorClipTempoMap} from "./local-tempo-map";
import {measureRenderedInstrumentSupport} from "./full-length-instrument-fit";
import {measureVocalBackingPitchBank,downsampleToAnalysisPcm} from "./mashup";
import {detectBassPitchSegments} from "../worker-local/analysis-engine";
import {instrumentRateHarmonyRetained,validateNativeInstrumentRatePlan} from "./native-instrument-rate";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
type Support=NonNullable<ReturnType<typeof measureRenderedInstrumentSupport>>;
type Phase={entryMs:number;train:number;heldout:number;trainWindows:number;heldoutWindows:number};
export type NativeInstrumentPocketProof={version:"instrument-independent-pocket-v1";donorDrumChecksum:string;stemChecksum:string;sourceChecksum:string;entryFrame:number;gapFrames:number;baselineEntryFrame:number;firstBefore:Phase;firstAfter:Phase;repeatBefore:Phase;repeatAfter:Phase;before:Support;after:Support};
type Envelope=NonNullable<ReturnType<typeof measureRoleBandNovelty>>;
const finite=(x:number)=>Number.isFinite(x);
const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)])):v;
const same=(a:unknown,b:unknown)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const med=(x:number[])=>{const s=x.slice().sort((a,b)=>a-b);return s[Math.floor(s.length/2)]??0};
const sha=(s:string)=>/^[a-f0-9]{64}$/.test(s);
function env(p:Float32Array):Envelope|null{
 const e=measureRoleBandNovelty(p,[0,1,2,3]);if(!e)return null;
 return {...e,flux:e.flux.map(a=>{const sorted=Float32Array.from(a).sort(),q=Math.max(.00001,sorted[Math.floor(sorted.length*.9)]!);return a.map(x=>Math.min(6,x/q));})};
}
const sample=(e:Envelope,b:number,ms:number)=>{const i=(ms-e.centerMs)/e.frameMs,j=Math.floor(i);if(j<0||j>=e.count-1)return 0;return e.flux[b]![j]!*(1-i+j)+e.flux[b]![j+1]!*(i-j);};
function score(a:Envelope,b:Envelope,ratio:number,period:number,baseMs:number,span:number,entryMs:number):Phase{
 const rows:number[]=[];
 for(let start=0;start+8*period<=span;start+=8*period){
  let v=0;
  for(let band=0;band<4;band++){
   let sx=0,sy=0,xx=0,yy=0,xy=0,n=0;
   for(let t=start;t<start+8*period;t+=10){const x=sample(a,band,t+baseMs),y=sample(b,band,(t-entryMs)/ratio);sx+=x;sy+=y;xx+=x*x;yy+=y*y;xy+=x*y;n++;}
   v+=(xy-sx*sy/n)/Math.sqrt(Math.max(1e-9,(xx-sx*sx/n)*(yy-sy*sy/n)));
  }rows.push(v/4);
 }
 const train=rows.filter((_,i)=>i>=3&&i%2===1),heldout=rows.filter((_,i)=>i>=4&&i%2===0);
 return {entryMs,train:med(train),heldout:med(heldout),trainWindows:train.length,heldoutWindows:heldout.length};
}
const validPhase=(p:Phase)=>!!p&&[p.entryMs,p.train,p.heldout].every(finite)&&p.entryMs>=0&&p.train>=-1&&p.train<=1&&p.heldout>=-1&&p.heldout<=1&&Number.isSafeInteger(p.trainWindows)&&p.trainWindows>=4&&Number.isSafeInteger(p.heldoutWindows)&&p.heldoutWindows>=4;
export const pocketPhaseImproved=(a:Phase,b:Phase)=>validPhase(a)&&validPhase(b)&&b.train>=.15&&b.heldout>=.15&&b.train>=a.train+.12&&b.heldout>=a.heldout+.12;
export const pocketHarmonyImproved=(a:Support,b:Support)=>instrumentRateHarmonyRetained(a,b)&&b.bass.mean>=a.bass.mean+.035&&b.bass.first>=a.bass.first+.025&&b.bass.second>=a.bass.second+.015;
export function instrumentPocketQuietEdges(pcm:Float32Array){
 if(pcm.length<17640)return false;
 for(const offset of [0,pcm.length-8820]){let power=0,peak=0;for(let i=offset;i<offset+8820;i++){const v=pcm[i]!;if(!finite(v))return false;power+=v*v;peak=Math.max(peak,Math.abs(v));}
 if(Math.sqrt(power/8820)>10**(-44/20)||peak>10**(-32/20))return false;}
 return true;
}
function placement(r:NativeRolePlacement,frames:number,entry:number,gap:number):NativeRolePlacement|null{
 const second=entry+r.preparedOutputFrames+gap,remaining=frames-second;
 if(!Number.isSafeInteger(entry)||entry<0||!Number.isSafeInteger(gap)||gap<0||gap>17640||remaining<=0||remaining>r.preparedOutputFrames)return null;
 const n=Math.min(r.preparedSourceFrames,Math.ceil(remaining/r.durationRatio));
 const m1=donorClipTempoMap(r.preparedSourceFrames/44.1,r.preparedOutputFrames/44.1,r.durationRatio),m2=donorClipTempoMap(n/44.1,remaining/44.1,r.durationRatio);if(!m1||!m2)return null;
 return {...r,entryFrame:entry,...(gap?{restartGapFrames:gap}:{}),passes:[{timelineStartFrame:entry,durationFrames:r.preparedOutputFrames,sourceOffsetFrame:0,sourceDurationFrames:r.preparedSourceFrames,tempoMap:m1},{timelineStartFrame:second,durationFrames:remaining,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:m2}]};
}
function eligible(p:NativeRoleClockPlan){
 const r=p.roles.find(x=>x.role==="other"),proof=p.nativeInstrumentRate,d=p.roles.find(x=>x.role==="drums");
 if(!r||!proof||!d||r.native||!d.native||p.roles.length!==4||p.roles.some(x=>x!==r&&!x.native)||!p.clockRefinement||r.passes.length!==2||r.renderMode!==undefined&&(r.renderMode!=="fused-instrument-spectral-v1"||!p.nativeInstrumentSpectral)||r.warpPoints||r.quietPhraseRotation||p.nativeDeepBacking||p.crossPulse||p.groupBalance||!sha(r.stemChecksumSha256)||!sha(r.sourceChecksumSha256))return null;
 return {r,proof,d};
}
const sal=(pcm:Float32Array)=>{const bank=measureVocalBackingPitchBank(pcm,44100,"melody");return bank.windows.map(w=>({startMs:Math.max(0,w.atMs-bank.hopMs/2),endMs:Math.min(bank.durationMs,w.atMs+bank.hopMs/2),relativeChroma:w.chroma.map(x=>x/Math.max(...w.chroma,1e-9))}));};
function track(r:NativeRolePlacement,prepared:Float32Array,frames:number){
 const out=new Float32Array(frames*2);for(const pass of r.passes){const part=cropPreparedRole(prepared,{sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,timelineStartFrame:pass.timelineStartFrame,clipFrames:pass.durationFrames,pitchSemitones:r.pitchSemitones,taper:true},0,pass.durationFrames);if(!part)return null;out.set(part,pass.timelineStartFrame*2);}return out;
}
export function fitNativeInstrumentPocket(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],donorDrum:NativeRolePcm):NativeRoleClockPlan{
 const e=eligible(plan);if(!e||plan.nativeInstrumentPocket||!validateNativeInstrumentRatePlan(plan))return plan;
 const {r,proof,d}=e;
 if(r.restartGapFrames||donorDrum.role!=="drums"||donorDrum.sourceId!==r.sourceId||donorDrum.sourceChecksumSha256!==r.sourceChecksumSha256||donorDrum.stemChecksumSha256!==proof.donor.drumChecksumSha256||donorDrum.sampleRate!==44100||donorDrum.pcm.length!==r.preparedSourceFrames*2)return plan;
 const get=(role:string)=>{const a=plan.roles.find(x=>x.role===role),s=selected.find(x=>x.role===role);return a&&s&&s.sourceId===a.sourceId&&s.sourceChecksumSha256===a.sourceChecksumSha256&&s.stemChecksumSha256===a.stemChecksumSha256&&s.sampleRate===44100&&s.pcm.length===a.preparedSourceFrames*2?s.pcm:null;};
 const leadDrum=get("drums"),src=get("other"),bass=get("bass"),vocal=get("vocals");if(!leadDrum||!src||!bass||!vocal)return plan;
 const a=env(leadDrum),b=env(donorDrum.pcm);if(!a||!b)return plan;
 const period=60000/plan.masterBpm,cycle=r.preparedOutputFrames/44.1,end=plan.durationFrames/44.1,firstSpan=Math.min(cycle-8000,120000),repeatSpan=Math.min(end-cycle-4000,78000);
 const initial=r.entryFrame/44.1,firstBefore=score(a,b,r.durationRatio,period,0,firstSpan,initial),repeatBefore=score(a,b,r.durationRatio,period,cycle,repeatSpan,initial);
 if(!validPhase(firstBefore)||!validPhase(repeatBefore)||firstBefore.heldout>=.12&&repeatBefore.heldout>=.12)return plan;
 const firsts:Phase[]=[],seconds:Phase[]=[];
 for(let entry=0;entry<=Math.min(4*period+400,3000);entry+=10){
  if(entry<=4*period)firsts.push(score(a,b,r.durationRatio,period,0,firstSpan,entry));
  seconds.push(score(a,b,r.durationRatio,period,cycle,repeatSpan,entry));
 }
 const peaks:Phase[]=[];
 for(const q of firsts.sort((x,y)=>y.train-x.train)){if(!peaks.some(x=>Math.abs(x.entryMs-q.entryMs)<120))peaks.push(q);if(peaks.length===8)break;}
 const candidates=peaks.filter(q=>pocketPhaseImproved(firstBefore,q)).flatMap(q=>{
  const s=seconds.filter(x=>x.entryMs>=q.entryMs&&x.entryMs-q.entryMs<=400).sort((x,y)=>y.train-x.train)[0];
  return s&&pocketPhaseImproved(repeatBefore,s)?[{q,s}]:[];
 });
 if(!candidates.length)return plan;
 const prepared=prepareWholeRoleSource(src,r.durationRatio,r.pitchSemitones);if(prepared.length!==r.preparedOutputFrames*2||!instrumentPocketQuietEdges(prepared))return plan;
 const retainedBass=detectBassPitchSegments(downsampleToAnalysisPcm(bass)),v=sal(vocal),durationMs=end;
 const before=proof.after;
 let best:NativeRoleClockPlan|null=null,bestScore=0;
 for(const {q,s} of candidates){
  const entry=Math.round(q.entryMs*44.1),gap=Math.round((s.entryMs-q.entryMs)*44.1),p=placement(r,plan.durationFrames,entry,gap);if(!p)continue;
  const audio=track(p,prepared,plan.durationFrames);if(!audio)continue;
  const after=measureRenderedInstrumentSupport({source:sal(audio),retainedBass,vocal:v,durationMs});if(!after||!pocketHarmonyImproved(before,after))continue;
  const rank=after.bass.mean+after.vocal.mean;
  const next={...plan,roles:plan.roles.map(x=>x===r?p:x),nativeInstrumentPocket:{version:"instrument-independent-pocket-v1" as const,donorDrumChecksum:donorDrum.stemChecksumSha256,stemChecksum:r.stemChecksumSha256,sourceChecksum:r.sourceChecksumSha256,entryFrame:entry,gapFrames:gap,baselineEntryFrame:r.entryFrame,firstBefore,firstAfter:q,repeatBefore,repeatAfter:s,before,after}};
  if(rank>bestScore&&validateNativeInstrumentPocketPlan(next)){best=next;bestScore=rank;}
 }
 return best??plan;
}
export function validateNativeInstrumentPocketPlan(plan:NativeRoleClockPlan):boolean{
 const p=plan.nativeInstrumentPocket;if(!p&&plan.nativeSelectedInstrumentClock)return validateNativeSelectedInstrumentClockPlan(plan);if(!p)return plan.nativeMelodicPairRepeat?validateNativeMelodicPairRepeat(plan):!plan.roles.some(x=>x.role==="other"&&!x.native&&x.restartGapFrames);
 const e=eligible(plan);if(!e)return false;const {r,proof}=e;
 if(p.version!=="instrument-independent-pocket-v1"||!sha(p.donorDrumChecksum)||p.donorDrumChecksum!==proof.donor.drumChecksumSha256||p.stemChecksum!==r.stemChecksumSha256||p.sourceChecksum!==r.sourceChecksumSha256||p.entryFrame!==r.entryFrame||p.gapFrames!==(r.restartGapFrames??0)||p.baselineEntryFrame!==proof.entryFrame||
 Math.round(p.firstAfter.entryMs*44.1)!==p.entryFrame||Math.round((p.repeatAfter.entryMs-p.firstAfter.entryMs)*44.1)!==p.gapFrames||Math.round(p.firstBefore.entryMs*44.1)!==p.baselineEntryFrame||Math.round(p.repeatBefore.entryMs*44.1)!==p.baselineEntryFrame||
 p.firstAfter.entryMs>4*60000/plan.masterBpm||!pocketPhaseImproved(p.firstBefore,p.firstAfter)||!pocketPhaseImproved(p.repeatBefore,p.repeatAfter)||!pocketHarmonyImproved(p.before,p.after)||!same(p.before,proof.after))return false;
 const expected=placement(r,plan.durationFrames,p.entryFrame,p.gapFrames);return !!expected&&same(expected.passes,r.passes);
}
