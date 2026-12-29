import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
import {measureVocalQuietGaps,comparePreparedVocalGaps} from "./native-vocal-pause-proof";

const SR=44100,version="native-vocal-rest-review-v1" as const;
export type NativeVocalRestReview={version:typeof version;stemChecksumSha256:string;measured:number;boundaryVerified:number;quietCoreOnly:number;coreUnverified:number;cueFrame:number|null;cueKind:"boundary"|"core"|null};
function firstPass(plan:NativeRoleClockPlan){
 const r=Array.isArray(plan?.roles)?plan.roles.find(x=>x.role==="vocals"):undefined,p=r?.passes?.[0];
 if(!r||r.native||!p||r.pitchSemitones!==0||r.quietPhraseRotation||r.warpPoints||!Number.isSafeInteger(r.preparedSourceFrames)||r.preparedSourceFrames<45*SR||r.preparedSourceFrames>300*SR||
  !Number.isSafeInteger(r.preparedOutputFrames)||r.preparedOutputFrames!==Math.round(r.preparedSourceFrames*r.durationRatio)||
  !Number.isFinite(r.durationRatio)||r.durationRatio<.75||r.durationRatio>1.33||
  p.sourceOffsetFrame!==0||p.sourceDurationFrames!==r.preparedSourceFrames||p.durationFrames!==r.preparedOutputFrames||p.timelineStartFrame!==r.entryFrame||
  !Number.isSafeInteger(plan.durationFrames)||!Number.isSafeInteger(r.entryFrame)||r.entryFrame<0||r.entryFrame+p.durationFrames>plan.durationFrames)return null;
 const pts=p.tempoMap?.points;
 if(!pts||pts.length<2||Math.abs(pts[0]!.sourceMs)>.03||Math.abs(pts[0]!.outputMs)>.03||
  Math.abs(pts.at(-1)!.sourceMs-r.preparedSourceFrames/44.1)>.05||Math.abs(pts.at(-1)!.outputMs-r.preparedOutputFrames/44.1)>.05||
  pts.some((v,i)=>!Number.isFinite(v.sourceMs)||!Number.isFinite(v.outputMs)||Math.abs(v.outputMs-v.sourceMs*r.durationRatio)>.05||
    i>0&&(v.sourceMs<=pts[i-1]!.sourceMs||v.outputMs<=pts[i-1]!.outputMs)))return null;
 return r;
}
function quietCore(source:Float32Array,prepared:Float32Array,start:number,end:number,ratio:number,threshold:number){
 // The separate exact interior proof never promotes an uncertain boundary.
 // Check complete contiguous 20ms windows, including any trailing partial.
 const guard=Math.min(80,(end-start)/4),a=start+guard,b=end-guard;
 const limit=10**(threshold/10);
 const below=(pcm:Float32Array,from:number,to:number)=>{
  const x=Math.round(from*44.1)*2,y=Math.round(to*44.1)*2;
  if(x<0||y>pcm.length||y<=x)return false;
  let sum=0;for(let i=x;i<y;i++){const q=pcm[i]!;if(!Number.isFinite(q))return false;sum+=q*q;}
  return sum/(y-x)<=limit;
 };
 if(b-a<60)return false;
 for(let t=a;t<b-1e-6;t+=20){const z=Math.min(t+20,b);
  if(!below(source,t,z)||!below(prepared,t*ratio,z*ratio))return false;
 }
 return true;
}
/** Runs only on actual prepared complete first vocal bytes, never edits the
 * clock, audio, or proof thresholds. Quiet interior and exact pause edge
 * preservation are deliberately separate. A cue is a review target. */
export function measureNativeVocalRestReview(plan:NativeRoleClockPlan,placement:NativeRolePlacement,source:NativeRolePcm,prepared:Float32Array):NativeVocalRestReview|null{
 const r=firstPass(plan);
 if(!r||r!==placement||source.role!=="vocals"||source.sourceId!==r.sourceId||source.sourceChecksumSha256!==r.sourceChecksumSha256||
  source.stemChecksumSha256!==r.stemChecksumSha256||source.sampleRate!==SR||source.pcm.length!==r.preparedSourceFrames*2||prepared.length!==r.preparedOutputFrames*2)return null;
 const a=measureVocalQuietGaps(source.pcm,SR),b=a&&measureVocalQuietGaps(prepared,SR,a.thresholdDb);
 if(!a||!b)return null;
 const outputMs=r.preparedOutputFrames/44.1,sourceMs=r.preparedSourceFrames/44.1,ratio=outputMs/sourceMs;
 const proof=comparePreparedVocalGaps(a,b,[{sourceMs:0,outputMs:0},{sourceMs,outputMs}]);
 if(!proof||!proof.measured)return null;
 let quietCoreOnly=0,coreUnverified=0,firstBoundary:number|null=null,firstCore:number|null=null;
 for(const g of proof.rows){
  if(g.status==="preserved")continue;
  const frame=r.entryFrame+Math.round(g.expectedStartMs*44.1);
  if(quietCore(source.pcm,prepared,g.sourceStartMs,g.sourceEndMs,ratio,a.thresholdDb)){
   quietCoreOnly++;firstBoundary??=frame;
  }else{coreUnverified++;firstCore??=frame;}
 }
 return {version,stemChecksumSha256:r.stemChecksumSha256,measured:proof.measured,boundaryVerified:proof.preserved,quietCoreOnly,coreUnverified,
  cueFrame:firstCore??firstBoundary,cueKind:firstCore!==null?"core":firstBoundary!==null?"boundary":null};
}
export function validNativeVocalRestReview(value:unknown,plan:NativeRoleClockPlan):value is NativeVocalRestReview{
 if(!value||typeof value!=="object")return false;const r=firstPass(plan);if(!r)return false;
 const q=value as NativeVocalRestReview;
 if(q.version!==version||q.stemChecksumSha256!==r.stemChecksumSha256||
  ![q.measured,q.boundaryVerified,q.quietCoreOnly,q.coreUnverified].every(n=>Number.isSafeInteger(n)&&n>=0)||q.measured<1||q.measured>Math.floor(r.preparedSourceFrames/(.18*SR))||
  q.boundaryVerified+q.quietCoreOnly+q.coreUnverified!==q.measured)return false;
 if(q.coreUnverified===0&&q.quietCoreOnly===0)return q.cueKind===null&&q.cueFrame===null;
 return q.cueKind===(q.coreUnverified>0?"core":"boundary")&&Number.isSafeInteger(q.cueFrame)&&q.cueFrame!>=r.entryFrame&&q.cueFrame!<r.entryFrame+r.preparedOutputFrames;
}
