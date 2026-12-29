import {detectBassPitchSegments} from "../worker-local/analysis-engine";
import {downsampleToAnalysisPcm,measureVocalBackingPitchBank} from "./mashup";
import {measureRenderedInstrumentSupport} from "./full-length-instrument-fit";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
type Support=NonNullable<ReturnType<typeof measureRenderedInstrumentSupport>>;
/**
 * An explicit arrangement alternative, not permission to mute or replace any
 * user's selected stem. Compare the actual prepared incoming Instruments to the
 * original Instruments while keeping the complete lead vocalist, bass and
 * planned donor drums. The first native performance is the common control.
 */
export type NativeInstrumentAlternative={
 version:"native-instrument-alternative-v1";
 kind:"retain-original-instruments"|"compare-original-instruments";
 originalInstrumentChecksumSha256:string;
 incomingInstrumentChecksumSha256:string;
 leadSourceId:string;
 donorSourceId:string;
 commonFrames:number;
 incoming:Support;
 retained:Support;
};
const finite=(s:Support)=>[s.activeMs,...Object.values(s.bass),...Object.values(s.vocal)].every(Number.isFinite);
export function nativeInstrumentAlternativeKind(incoming:Support,retained:Support):NativeInstrumentAlternative["kind"]|null{
 if(!finite(incoming)||!finite(retained))return null;
 // Comparable support must be calculated on the same active time intervals.
 if(Math.abs(incoming.activeMs-retained.activeMs)>.01||
  (["bass","vocal"] as const).some(role=>Math.abs(incoming[role].firstMs-retained[role].firstMs)>.01||
   Math.abs(incoming[role].secondMs-retained[role].secondMs)>.01))return null;
 for(const s of [incoming,retained]){
  if(s.activeMs<16000||s.bass.firstMs<8000||s.bass.secondMs<8000||s.vocal.firstMs<8000||s.vocal.secondMs<8000||
   s.bass.firstMs+s.bass.secondMs<.4*s.activeMs)return null;
  if([s.bass.first,s.bass.second,s.bass.mean,s.vocal.first,s.vocal.second,s.vocal.mean].some(v=>v<0||v>1+1e-7))return null;
 }
 // A genuine relative improvement needs both halves and a material overall
 // gain. Don't offer a native melody that rescues the bass but harms the singer.
 if(retained.bass.first-incoming.bass.first>=.05&&retained.bass.second-incoming.bass.second>=.05&&
  retained.bass.mean-incoming.bass.mean>=.10&&retained.vocal.first>=incoming.vocal.first-.03&&retained.vocal.second>=incoming.vocal.second-.03)return "retain-original-instruments";
 // The roles can make a genuine tradeoff: stronger bass support but mixed
 // singer evidence. Offer an explicit comparison, never declare a winner.
 if(retained.bass.first>=incoming.bass.first&&retained.bass.second>=incoming.bass.second&&
  retained.bass.mean-incoming.bass.mean>=.08&&retained.vocal.mean>=incoming.vocal.mean&&
  retained.vocal.first>=incoming.vocal.first-.08&&retained.vocal.second>=incoming.vocal.second-.08)return "compare-original-instruments";
 return null;
}
export function nativeInstrumentAlternativeImproves(incoming:Support,retained:Support):boolean{
 return nativeInstrumentAlternativeKind(incoming,retained)==="retain-original-instruments";
}
const matches=(p:NativeRolePlacement,s:NativeRolePcm)=>p.role===s.role&&p.sourceId===s.sourceId&&
 p.sourceChecksumSha256===s.sourceChecksumSha256&&p.stemChecksumSha256===s.stemChecksumSha256&&
 s.sampleRate===44100&&s.pcm.length===p.preparedSourceFrames*2;
const wholeNative=(p:NativeRolePlacement,frames:number)=>p.native&&p.entryFrame===0&&p.durationRatio===1&&p.pitchSemitones===0&&
 p.preparedSourceFrames===frames&&p.preparedOutputFrames===frames&&p.passes[0]?.timelineStartFrame===0&&
 p.passes[0]?.sourceOffsetFrame===0&&p.passes[0]?.durationFrames===frames&&p.passes[0]?.sourceDurationFrames===frames;
function salience(pcm:Float32Array,frames:number){
 const bank=measureVocalBackingPitchBank(pcm,44100,"melody");
 return bank.windows.map(w=>({startMs:Math.max(0,w.atMs-bank.hopMs/2),endMs:Math.min(frames/44.1,w.atMs+bank.hopMs/2),
  relativeChroma:w.chroma.map(v=>v/Math.max(...w.chroma,1e-9))})).filter(w=>w.endMs>w.startMs);
}
export function recommendNativeInstrumentAlternative(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],original:NativeRolePcm):NativeInstrumentAlternative|null{
 if(plan.roles.length!==4||selected.length!==4)return null;
 const v=plan.roles.find(r=>r.role==="vocals"),bass=plan.roles.find(r=>r.role==="bass"),other=plan.roles.find(r=>r.role==="other"),drums=plan.roles.find(r=>r.role==="drums");
 if(!v||!bass||!other||!drums||other.native||drums.native||other.sourceId!==drums.sourceId||other.pitchSemitones!==0||
   v.sourceId!==plan.leadSourceId||bass.sourceId!==v.sourceId||v.sourceChecksumSha256!==bass.sourceChecksumSha256)return null;
 const frames=v.preparedSourceFrames;
 if(frames<44100*32||frames>44100*300||plan.durationFrames<frames||plan.durationFrames>44100*450||
  !wholeNative(v,frames)||!wholeNative(bass,frames)||v.passes.length!==1||
  original.role!=="other"||original.sourceId!==v.sourceId||original.sourceChecksumSha256!==v.sourceChecksumSha256||
  original.sampleRate!==44100||original.pcm.length!==frames*2||original.stemChecksumSha256===other.stemChecksumSha256||
  !/^[a-f0-9]{64}$/.test(original.stemChecksumSha256))return null;
 const vs=selected.find(s=>s.role==="vocals"),bs=selected.find(s=>s.role==="bass"),os=selected.find(s=>s.role==="other"),ds=selected.find(s=>s.role==="drums");
 if(!vs||!bs||!os||!ds||!matches(v,vs)||!matches(bass,bs)||!matches(other,os)||!matches(drums,ds))return null;
 // Actual prepared incoming Instrument; native controls keep their source
 // sample clock. The first native vocal/bass pass is immutable by geometry.
 const vocal=salience(vs.pcm,frames),retainedBass=detectBassPitchSegments(downsampleToAnalysisPcm(bs.pcm));
 const nativeWindows=salience(original.pcm,frames);
 const incomingPCM=renderNativeRoleTrack(other,os,plan.durationFrames).subarray(0,2*frames);
 const incomingWindows=salience(incomingPCM,frames);
 // Compare exactly the same active frame intervals: a sparse or silent
 // donor cannot be judged against unrelated native passages.
 const key=(w:{startMs:number;endMs:number})=>w.startMs.toFixed(3)+":"+w.endMs.toFixed(3);
 const a=new Set(incomingWindows.map(key)),b=new Set(nativeWindows.map(key));
 const candidate=measureRenderedInstrumentSupport({source:incomingWindows.filter(w=>b.has(key(w))),retainedBass,vocal,durationMs:frames/44.1});
 const control=measureRenderedInstrumentSupport({source:nativeWindows.filter(w=>a.has(key(w))),retainedBass,vocal,durationMs:frames/44.1});
 if(!candidate||!control)return null;const kind=nativeInstrumentAlternativeKind(candidate,control);if(!kind)return null;
 return {version:"native-instrument-alternative-v1",kind,originalInstrumentChecksumSha256:original.stemChecksumSha256,
  incomingInstrumentChecksumSha256:other.stemChecksumSha256,leadSourceId:v.sourceId,donorSourceId:other.sourceId,commonFrames:frames,incoming:candidate,retained:control};
}
