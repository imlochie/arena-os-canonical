import {NATIVE_ROLES,type NativeRole,type NativeExtraRole,type NativeRoleClockPlan} from "./native-lead-role-clock";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";

type GroupLevel={firstDb:number;secondDb:number;firstActive:number;secondActive:number};
export type NativeRoleGroupBalance={
 status:"applied"|"unchanged"|"unverified";
 anchorSourceId:string;
 fittedRoles:NativeRole[];
 volume:Record<NativeRole,number>&Partial<Record<NativeExtraRole,number>>;
 original?:GroupLevel;
 incoming?:GroupLevel;
 desiredDifferenceDb?:number;
 appliedDifferenceDb:number;
 reason:string;
};
const unity=():Record<NativeRole,number>=>({vocals:1,drums:1,bass:1,other:1});
const quantile=(xs:number[],q:number)=>xs[Math.floor((xs.length-1)*q)]!;
const toDb=(p:number)=>10*Math.log10(Math.max(p,1e-20));
/** Measure a complete original same-source role group as it would sum in a
 * mixer. Relative + absolute activity gating avoids matching silence or
 * separation debris to music. Independent halves guard a one-off loud riff.
 * No reference-mix audio or externally supplied desired gain enters this. */
function groupLevel(stems:readonly NativeRolePcm[],roles:readonly NativeRole[],id:string):GroupLevel|null{
 const lanes=roles.map(role=>stems.filter(s=>s.role===role&&s.sourceId===id));
 if(!lanes.length||lanes.some(s=>s.length!==1))return null;
 const pcm=lanes.map(s=>s[0]!.pcm);
 const n=pcm[0]!.length;
 if(n<44100*2*20||n%2||pcm.some(p=>p.length!==n)||lanes.some(s=>s[0]!.sampleRate!==44100))return null;
 const block=44100*2*.4;
 const powers:number[]=[];
 for(let at=0;at+block<=n;at+=block){
  let sum=0;
  for(let i=at;i<at+block;i++){
   let v=0;for(const p of pcm)v+=p[i]!;
   if(!Number.isFinite(v))return null;
   sum+=v*v;
  }
  powers.push(sum/block);
 }
 const sorted=[...powers].sort((a,b)=>a-b);
 const floor=Math.max(1e-5,quantile(sorted,.8)*10**(-18/10));
 const halves=[powers.slice(0,Math.floor(powers.length/2)),powers.slice(Math.floor(powers.length/2))];
 const readings=halves.map(h=>{
  const active=h.filter(p=>p>=floor).sort((a,b)=>a-b);
  return active.length>=12&&active.length/h.length>=.12?
   {db:toDb(quantile(active,.5)),fraction:active.length/h.length}:null;
 });
 if(!readings[0]||!readings[1])return null;
 return {firstDb:readings[0].db,secondDb:readings[1].db,firstActive:readings[0].fraction,secondActive:readings[1].fraction};
}
/** Match the replacement role group's active level to the same roles in the
 * original vocalist's own mix. Retain the relative levels *within* each
 * source group. If matching would require a boost, instead attenuate the
 * other group. Tiny, unsupported, or contradictory evidence leaves unity.
 * This opt-in is a starting mix, not a mastering or listening verdict. */
export function fitNativeRoleGroupBalance(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],anchorOriginal:readonly NativeRolePcm[]):NativeRoleGroupBalance{
 const anchorSourceId=plan.roles.find(r=>r.role==="vocals")?.sourceId??"";
 const fittedRoles=NATIVE_ROLES.filter(role=>plan.roles.find(r=>r.role===role)?.sourceId!==anchorSourceId);
 const otherId=plan.roles.find(r=>r.sourceId!==anchorSourceId)?.sourceId??"";
 const result:NativeRoleGroupBalance={status:"unverified",anchorSourceId,fittedRoles,volume:unity(),appliedDifferenceDb:0,reason:"Missing current complete group evidence."};
 if(plan.nativeDeepBacking||!anchorSourceId||!otherId||!fittedRoles.length||!plan.roles.every(r=>r.sourceId===anchorSourceId||r.sourceId===otherId))return result;
 // Identity of each selected lane must agree with the current plan, and
 // the original comparison lanes must refer to its vocalist-source master.
 const anchorChecksum=plan.roles.find(r=>r.sourceId===anchorSourceId)!.sourceChecksumSha256;
 if(!plan.roles.every(r=>selected.some(s=>s.role===r.role&&s.sourceId===r.sourceId&&s.sourceChecksumSha256===r.sourceChecksumSha256&&s.stemChecksumSha256===r.stemChecksumSha256&&s.pcm.length===r.preparedSourceFrames*2))||
 !fittedRoles.every(role=>anchorOriginal.some(s=>s.role===role&&s.sourceId===anchorSourceId&&s.sourceChecksumSha256===anchorChecksum&&/^[a-f0-9]{64}$/i.test(s.stemChecksumSha256))))return result;
 const original=groupLevel(anchorOriginal,fittedRoles,anchorSourceId),incoming=groupLevel(selected,fittedRoles,otherId);
 if(!original||!incoming)return result;
 result.original=original;result.incoming=incoming;
 const a=original.firstDb-incoming.firstDb,b=original.secondDb-incoming.secondDb;
 result.desiredDifferenceDb=(a+b)/2;
 if(Math.abs(a)>12||Math.abs(b)>12)return {...result,reason:"Level difference too large to distinguish source balance from missing music."};
 if(Math.sign(a)!==Math.sign(b)||Math.abs(a-b)>3||Math.min(Math.abs(a),Math.abs(b))<1)
  return {...result,status:"unchanged",reason:"Halves do not support a consistent correction."};
 const db=Math.sign(a)*Math.min(6,Math.abs((a+b)/2));
 const volume=Math.round(10**(-Math.abs(db)/20)*1e6)/1e6;
 for(const p of plan.roles)if(db<0?p.sourceId===otherId:p.sourceId===anchorSourceId)result.volume[p.role]=volume;
 return {...result,status:"applied",appliedDifferenceDb:db,reason:"Matched active group level toward the vocalist source's original role balance."};
}

// Presence-aware spectral comparison, separate from original-mix broadband
// matching. It only attenuates an incoming group when it measurably occupies
// more of an active vocal band than the vocalist's original accompaniment.
import {biquadSample,designBiquad,newBiquadState} from "../mixer/dsp";
const BANDS=[[180,350],[350,700],[700,1400],[1400,2800]] as const;
const BLOCK=17640; // 400ms at 44.1kHz
function bandPowers(lanes:readonly NativeRolePcm[],lo:number,hi:number):number[]{
 if(!lanes.length||lanes.some(s=>s.sampleRate!==44100||s.pcm.length!==lanes[0]!.pcm.length))return [];
 const hp=designBiquad({type:"highpass",freqHz:lo,q:.7071},11025);
 const lp=designBiquad({type:"lowpass",freqHz:hi,q:.7071},11025);
 const h=[newBiquadState(),newBiquadState()],l=[newBiquadState(),newBiquadState()];
 const h2=[newBiquadState(),newBiquadState()],l2=[newBiquadState(),newBiquadState()];
 const out:number[]=[];
 for(let start=0;start+BLOCK*2<=lanes[0]!.pcm.length;start+=BLOCK*2){
  let power=0;
  for(let i=start;i<start+BLOCK*2;i+=8){
   for(let ch=0;ch<2;ch++){
    let v=0;for(const lane of lanes)for(let k=0;k<4;k++)v+=lane.pcm[i+2*k+ch]!*.25;
    const y=biquadSample(lp,l2[ch]!,biquadSample(lp,l[ch]!,biquadSample(hp,h2[ch]!,biquadSample(hp,h[ch]!,v))));power+=y*y;
   }
  }
  out.push(power/(BLOCK/2));
 }
 return out;
}
type MaskBandEvidence={lo:number;hi:number;first:number;second:number;firstShare:number;secondShare:number;firstCount:number;secondCount:number};
export type NativeVocalSpaceBalance=NativeRoleGroupBalance&{maskingEvidence?:MaskBandEvidence[];evidenceClock?:"source"|"prepared-timeline"};
// An extremely loud band alone may mean separation loss, not a real mix
// difference. Reuse the independently bounded broadband role match only when
// multiple neighboring bands corroborate masking in both halves. This never
// boosts a native role or exceeds the original six-dB attenuation cap.
export function corroboratedSevereMasking(base:NativeRoleGroupBalance,evidence:readonly MaskBandEvidence[]):boolean{
 if(base.status!=="applied"||!base.original||!base.incoming||!Number.isFinite(base.desiredDifferenceDb)||
  base.desiredDifferenceDb!>-8||base.desiredDifferenceDb! < -12||base.appliedDifferenceDb!==-6)return false;
 const strong=evidence.filter(x=>Math.min(x.firstCount,x.secondCount)>=24&&Math.min(x.first,x.second)>12&&
  Math.max(x.first,x.second)<=18&&Math.abs(x.first-x.second)<=4&&Math.min(x.firstShare,x.secondShare)>=.7);
 return strong.some(x=>strong.some(y=>x.hi===y.lo));
}
const median=(v:number[])=>v.length?quantile([...v].sort((a,b)=>a-b),.5):0;
function mappedIndex(p:NativeRoleClockPlan["roles"][number],frame:number):number|null{
 const pass=p.passes.find(x=>frame>=x.timelineStartFrame&&frame<x.timelineStartFrame+x.durationFrames);
 if(!pass)return null;
 return Math.floor((pass.sourceOffsetFrame+(frame-pass.timelineStartFrame)/p.durationRatio)/BLOCK);
}
export function fitNativeVocalSpace(plan:NativeRoleClockPlan,selected:readonly NativeRolePcm[],anchorOriginal:readonly NativeRolePcm[]):NativeVocalSpaceBalance{
 const base=fitNativeRoleGroupBalance(plan,selected,anchorOriginal);
 const result:NativeVocalSpaceBalance={...base,desiredDifferenceDb:undefined,status:"unverified",volume:unity(),appliedDifferenceDb:0,reason:"Insufficient verified overlapping vocal-band evidence."};
 if(!base.original||!base.incoming)return result;
 const voice=plan.roles.find(r=>r.role==="vocals")!,group=plan.roles.filter(r=>base.fittedRoles.some(role=>role===r.role));
 if(!voice.passes.length||!group.length||group.some(r=>r.sourceId!==group[0]!.sourceId||r.durationRatio!==group[0]!.durationRatio||
   JSON.stringify(r.passes)!==JSON.stringify(group[0]!.passes)))return result;
 const v=selected.filter(s=>s.role==="vocals"&&s.sourceId===voice.sourceId);
 const incoming=selected.filter(s=>base.fittedRoles.some(role=>role===s.role));
 const original=anchorOriginal.filter(s=>base.fittedRoles.some(role=>role===s.role));
 // The singer remains the anchor; do not use its unprocessed bands if it
 // is transposed. A pitched replacement group is measured on the actual
 // prepared timeline only when independent role-level evidence also supports
 // attenuation. Never infer the post-shift spectrum from the raw source.
 if(voice.pitchSemitones!==0)return result;
 const prepared=group.some(r=>r.pitchSemitones!==0);
 let audibleIncoming=incoming;
 if(prepared){
  if(base.status!=="applied"||base.appliedDifferenceDb>=0)return result;
  try{
   const pcm=new Float32Array(plan.durationFrames*2);
   for(const role of group){
    const source=incoming.find(s=>s.role===role.role&&s.sourceId===role.sourceId);
    if(!source) return result;
    const rendered=renderNativeRoleTrack(role,source,plan.durationFrames);
    for(let i=0;i<pcm.length;i++)pcm[i]+=rendered[i]!;
   }
   // This temporary sum is analysis-only, not a new source or saved stem.
   audibleIncoming=[{...incoming[0]!,pcm}];
   result.evidenceClock="prepared-timeline";
  }catch{
   return {...result,reason:"Prepared pitched role evidence could not be verified."};
  }
 }else result.evidenceClock="source";
 const voiceStart=voice.passes[0]!.timelineStartFrame;
 const voiceEnd=voice.passes.at(-1)!.timelineStartFrame+voice.passes.at(-1)!.durationFrames;
 const voiceMid=(voiceStart+voiceEnd)/2;
 const evidence:MaskBandEvidence[]=[];
 for(const [lo,hi] of BANDS){
  const a=bandPowers(original,lo,hi),b=bandPowers(audibleIncoming,lo,hi),vp=bandPowers(v,lo,hi);
  if(!a.length||!b.length||!vp.length)continue;
  const floor=Math.max(1e-5,quantile([...vp].sort((a,b)=>a-b),.8)*.03);
  const halves:[{diff:number;conflict:boolean}[],{diff:number;conflict:boolean}[]]=[[],[]];
  for(let frame=BLOCK/2;frame<plan.durationFrames;frame+=BLOCK){
   const vi=mappedIndex(voice,frame),bi=prepared?Math.floor(frame/BLOCK):mappedIndex(group[0]!,frame);
   if(vi===null||bi===null||vi>=vp.length||vi>=a.length||bi>=b.length||vp[vi]!<floor)continue;
   const diff=toDb(b[bi]!)-toDb(a[vi]!);
   const conflict=diff>2&&toDb(b[bi]!)-toDb(vp[vi]!)>=-6;
   halves[frame<voiceMid?0:1].push({diff,conflict});
  }
  const [first,second]=halves;
  evidence.push({lo,hi,first:median(first.map(x=>x.diff)),second:median(second.map(x=>x.diff)),
   firstShare:first.filter(x=>x.conflict).length/(first.length||1),secondShare:second.filter(x=>x.conflict).length/(second.length||1),firstCount:first.length,secondCount:second.length});
 }
 result.maskingEvidence=evidence;
 const eligible=evidence.filter(x=>Math.min(x.firstCount,x.secondCount)>=12&&Math.min(x.first,x.second)>=2&&
  Math.max(x.first,x.second)<=12&&Math.min(x.firstShare,x.secondShare)>=.55)
  .sort((a,b)=>Math.min(b.first,b.second)-Math.min(a.first,a.second))[0];
 if(!eligible){
  if(corroboratedSevereMasking(base,evidence))return {...result,status:"applied",volume:base.volume,desiredDifferenceDb:base.desiredDifferenceDb,appliedDifferenceDb:base.appliedDifferenceDb,
   reason:"Consistent severe vocal-band overlap across adjacent bands corroborates the bounded original-role level match."};
  return {...result,status:"unchanged",reason:"No consistent excess accompaniment in an active vocal band."};
 }
 const db=Math.min(6,(eligible.first+eligible.second)/2);
 const gain=Math.round(10**(-db/20)*1e6)/1e6;
 for(const role of base.fittedRoles)result.volume[role]=gain;
 return {...result,status:"applied",desiredDifferenceDb:-db,appliedDifferenceDb:-db,reason:`Created vocal space in a consistently congested ${eligible.lo}–${eligible.hi} Hz band${prepared?" measured after the actual pitch and timing transform":""}; retained source-group balance.`};
}
