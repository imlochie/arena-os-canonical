import {LOCAL_VOCAL_ANALYSIS_ENGINE,LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION} from "../types/vocal-analysis";
export type DiscoveryVocalPitchDirection="off"|"more"|"less";
export type DiscoveryVocalPitchIdentity={sourceId:string;sourceChecksumSha256:string;stemAssetId:string;stemChecksumSha256:string;separationJobId:string;frames:number};
export type DiscoveryVocalPitchTarget=DiscoveryVocalPitchIdentity&{trackId:string};
export function sameDiscoveryVocalPitchIdentity(a:DiscoveryVocalPitchIdentity|undefined,b:DiscoveryVocalPitchIdentity|undefined){return !!a&&!!b&&a.sourceId===b.sourceId&&a.sourceChecksumSha256===b.sourceChecksumSha256&&a.stemAssetId===b.stemAssetId&&a.stemChecksumSha256===b.stemChecksumSha256&&a.separationJobId===b.separationJobId&&a.frames===b.frames;}
export type DiscoveryVocalPitchEvidence={role:"vocals";sourceId:string;sourceChecksumSha256:string;stemAssetId:string;stemChecksumSha256:string;separationJobId:string;analysisId:string;frames:number;frameCount:number;voicedFrames:number;analysisEngine:string;analysisEngineVersion:string};
const sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const id=(x:unknown):x is string=>typeof x==="string"&&x.length>0&&x.length<=128;
/** Current desktop DSP: mono 22.05k, decimation 4, 331 samples, hop 165.
 * Stereo source geometry is canonical 44.1k; FFmpeg resampling rounds up.
 * Short/inexact/capped sources remain unknown, not zero pitched activity. */
export function expectedDiscoveryVocalPitchFrames(frames:number){
 if(!Number.isSafeInteger(frames)||frames<44100*45||frames>44100*900)return null;
 const n=Math.ceil(frames/2);
 return Math.floor((n-1321)/660)+1;
}
export function boundDiscoveryVocalPitch(e:unknown,target:DiscoveryVocalPitchTarget|undefined){
 if(!e||typeof e!=="object"||!target)return null;
 const v=e as DiscoveryVocalPitchEvidence,n=expectedDiscoveryVocalPitchFrames(v.frames);
 if(v.role!=="vocals"||!id(v.sourceId)||!sha(v.sourceChecksumSha256)||!sha(v.stemChecksumSha256)||v.sourceChecksumSha256===v.stemChecksumSha256||!id(v.stemAssetId)||!sameDiscoveryVocalPitchIdentity(v,target)||!id(v.separationJobId)||!id(v.analysisId)||v.analysisEngine!==LOCAL_VOCAL_ANALYSIS_ENGINE||v.analysisEngineVersion!==LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION||n===null||v.frameCount!==n||!Number.isSafeInteger(v.voicedFrames)||v.voicedFrames<0||v.voicedFrames>n)return null;
 return v;
}
/** All indices unique in DB; cardinality plus extrema proves no skipped frame.
 * The matching engine has already normalized the rows transactionally. */
export function completeDiscoveryVocalPitch(input:DiscoveryVocalPitchEvidence & {minIndex:number;maxIndex:number;validRows:boolean},target:DiscoveryVocalPitchTarget){
 const e=boundDiscoveryVocalPitch(input,target);
 if(!e||input.minIndex!==0||input.maxIndex!==e.frameCount-1||input.validRows!==true)return null;
 const {minIndex,maxIndex,validRows,...safe}=input;return safe;
}
