import type {NativeRoleClockPlan,NativePhysicalRole} from "./native-lead-role-clock";
/** Disposable test-only observer. No route parameter, persistence, or audio output. */
export type NativePlacedRoleObserver=(part:{role:NativePhysicalRole;sourceId:string;stemChecksumSha256:string;volume:number;pcm:Float32Array})=>void;
const roles=["vocals","drums","bass","other"] as const;
const validHash=(x:string)=>/^[a-f0-9]{64}$/.test(x);
const positiveInt=(x:number)=>Number.isSafeInteger(x)&&x>0;
const EPS=.0001,MAX_FRAMES=300*44100;
/** Strict ordinary BAAA subset. Nothing about beat, lyric, or harmonic fit is inferred. */
export function nativeSourceContextGeometry(plan:NativeRoleClockPlan){
 if(!positiveInt(plan.durationFrames)||plan.durationFrames>MAX_FRAMES||plan.roles.length!==4||new Set(plan.roles.map(r=>r.role)).size!==4||plan.nativeDeepBacking||plan.deepVocalBalance||plan.nativeDrumLeadIn||plan.nativeTonalOutroFade||plan.nativeStructuredRhythm||plan.nativeBackingRestart||plan.nativeMeterAlias||plan.nativeManualVocalCue||plan.nativeVocalGrooveOpening||plan.nativeVocalBreakdownOpening||plan.nativeExtendedVocalEntry||plan.nativeSelectedVocalFrequency||plan.nativeVocalBackingTiming||plan.nativeBackingRepeatCue)return null;
 const find=(r:NativePhysicalRole)=>plan.roles.find(p=>p.role===r),v=find("vocals");
 if(!v||v.native||v.sourceId===plan.leadSourceId||!v.sourceId||!validHash(v.sourceChecksumSha256)||!validHash(v.stemChecksumSha256)||v.pitchSemitones!==0||v.renderMode!==undefined||v.warpPoints!==undefined||v.quietPhraseRotation!==undefined||!positiveInt(v.preparedSourceFrames)||!positiveInt(v.preparedOutputFrames)||v.preparedSourceFrames>MAX_FRAMES||!Number.isFinite(v.durationRatio)||v.durationRatio<=0||Math.round(v.preparedSourceFrames*v.durationRatio)!==v.preparedOutputFrames||!Number.isSafeInteger(v.entryFrame)||v.entryFrame<0)return null;
 const p=v.passes[0],points=p?.tempoMap?.points,ratio=v.durationRatio;
 if(!p||p.timelineStartFrame!==v.entryFrame||p.sourceOffsetFrame!==0||p.sourceDurationFrames!==v.preparedSourceFrames||p.durationFrames!==v.preparedOutputFrames||v.entryFrame+v.preparedOutputFrames>plan.durationFrames||!points||points.length<2)return null;
 // Validate the actual pass map, not just the declared global stretch. Do not
 // assume WSOLA gives exact word boundaries; these are plan-linked frame windows.
 // donorClipTempoMap clips whichever affine endpoint arrives first; a rounded
 // complete PCM frame count can differ from that fractional endpoint.
 if(points.some((q,i)=>!Number.isFinite(q.sourceMs)||!Number.isFinite(q.outputMs)||Math.abs(q.outputMs*44.1-q.sourceMs*44.1*ratio)>EPS||i>0&&(q.sourceMs<=points[i-1]!.sourceMs||q.outputMs<=points[i-1]!.outputMs))||points[0]!.sourceMs!==0||points[0]!.outputMs!==0||Math.abs(points.at(-1)!.sourceMs*44.1-Math.min(v.preparedSourceFrames,v.preparedOutputFrames/ratio))>EPS||Math.abs(points.at(-1)!.outputMs*44.1-Math.min(v.preparedOutputFrames,v.preparedSourceFrames*ratio))>EPS)return null;
 const backing=roles.slice(1).map(find);
 if(backing.some(r=>!r||!r.native||r.sourceId!==plan.leadSourceId||!validHash(r.sourceChecksumSha256)||r.sourceChecksumSha256!==backing[0]?.sourceChecksumSha256||!validHash(r.stemChecksumSha256)||r.entryFrame!==0||r.pitchSemitones!==0||r.durationRatio!==1||r.renderMode!==undefined||r.warpPoints!==undefined||r.quietPhraseRotation!==undefined||r.nativeRepeatStartFrame!==undefined||r.nativeBackingRestartGapFrames!==undefined||r.preparedSourceFrames!==plan.durationFrames||r.preparedOutputFrames!==plan.durationFrames||r.passes.length!==1||r.passes[0]?.timelineStartFrame!==0||r.passes[0]?.sourceOffsetFrame!==0||r.passes[0]?.sourceDurationFrames!==plan.durationFrames||r.passes[0]?.durationFrames!==plan.durationFrames||r.passes[0]?.tempoMap!==null))return null;
 if(roles.some(role=>{const g=plan.groupBalance?.volume[role]??1;return !Number.isFinite(g)||g<.5||g>1;}))return null;
 return {sourceFrames:v.preparedSourceFrames,outputFrames:v.preparedOutputFrames,durationRatio:ratio,entryFrame:v.entryFrame,sourceId:v.sourceId,sourceChecksumSha256:v.sourceChecksumSha256,stemChecksumSha256:v.stemChecksumSha256};
}
