import {canonicalStemPcmGeometry} from "../library/pcm-stem-geometry";
import {measureSourceDrumRoleProfile,measureSourceDrumRoleProfileCooperative,type DrumProfileCooperativeControl,type SourceDrumBand,type SourceDrumQuarter} from "./native-drum-role-contrast";
export type {SourceDrumBand,SourceDrumQuarter};
export type SelectedDrumTextureBinding={role:"drums";sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;separationJobId:string;engine:"mdx"|"demucs";bankModel:"stems_4"|"deep_4s";model:string;modelVersion:string;sampleRate:44100;channels:2;frames:number};
export type SelectedDrumTextureProfile=SelectedDrumTextureBinding & {version:"selected-drums-texture-v1";full:SourceDrumQuarter;quarters:SourceDrumQuarter[]};
const SHA=/^[a-f0-9]{64}$/;
const stringId=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=512;
const number=(v:unknown,min:number,max:number):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const identity=(b:SelectedDrumTextureBinding)=>!!b&&b.role==="drums"&&stringId(b.sourceId)&&stringId(b.separationJobId)&&SHA.test(b.sourceChecksumSha256)&&SHA.test(b.stemChecksumSha256)&&b.sourceChecksumSha256!==b.stemChecksumSha256&&stringId(b.modelVersion)&&
 (b.engine==="mdx"&&b.bankModel==="stems_4"&&b.model==="kuielab_b_drums"||b.engine==="demucs"&&b.bankModel==="deep_4s"&&b.model==="deep_4s")&&b.sampleRate===44100&&b.channels===2&&Number.isSafeInteger(b.frames)&&b.frames>=45*44100&&b.frames<=360*44100;
const band=(v:unknown):SourceDrumBand|null=>{
 if(!object(v)||!number(v.rmsDb,-180,12)||!number(v.peakDb,-180,12)||!number(v.eventsPerSecond,0,10.1)||!number(v.activeFraction,0,1))return null;
 if("gapP90Seconds" in v&&v.gapP90Seconds!==null&&!number(v.gapP90Seconds,0,360))return null;
 return {rmsDb:v.rmsDb,peakDb:v.peakDb,eventsPerSecond:v.eventsPerSecond,activeFraction:v.activeFraction,
  ...("gapP90Seconds" in v?{gapP90Seconds:v.gapP90Seconds as number|null}:{})};
};
const quarter=(v:unknown):SourceDrumQuarter|null=>{
 if(!object(v))return null;const low=band(v.low),body=band(v.body),high=band(v.high);return low&&body&&high?{low,body,high}:null;
};
/** Refuse insufficient overall observations, not sparse low impacts in an
 * otherwise active drummer. Natural silence in one quarter is allowed. */
const informative=(q:SourceDrumQuarter)=>[q.low,q.body,q.high].some(b=>b.peakDb>=-45&&b.eventsPerSecond>=.15&&b.activeFraction>=.02);
export function boundSelectedDrumTextureProfile(e:unknown,binding:SelectedDrumTextureBinding):SelectedDrumTextureProfile|null{
 if(!identity(binding)||!object(e)||e.version!=="selected-drums-texture-v1"||!Array.isArray(e.quarters)||e.quarters.length!==4)return null;
 const keys=["role","sourceId","sourceChecksumSha256","stemChecksumSha256","separationJobId","engine","bankModel","model","modelVersion","sampleRate","channels","frames"] as const;
 if(keys.some(k=>e[k]!==binding[k]))return null;
 const full=quarter(e.full),qs=e.quarters.map(quarter);
 if(!full||qs.some(q=>!q)||!informative(full)||qs.filter(q=>q&&informative(q)).length<3)return null;
 // Reconstruct only the documented compact fields, never pass through
 // arbitrary metadata or a full waveform.
 const {role,sourceId,sourceChecksumSha256,stemChecksumSha256,separationJobId,engine,bankModel,model,modelVersion,sampleRate,channels,frames}=binding;
 return {version:"selected-drums-texture-v1",role,sourceId,sourceChecksumSha256,stemChecksumSha256,separationJobId,engine,bankModel,model,modelVersion,sampleRate,channels,frames,full,quarters:qs as SourceDrumQuarter[]};
}
/** Caller independently verifies both exact source checksum and canonical
 * stem SHA before publishing this advisory. No re-separation, tempo or
 * inferred semantic drum labels; never modify audio. Zero-copy PCM16 read
 * on the supported little-endian hosts, and unknown otherwise. */
function selectedDrumPcm(binding:SelectedDrumTextureBinding,wav:Uint8Array):Int16Array|null{
 if(!identity(binding)||wav.byteLength!==44+binding.frames*4||wav.byteOffset%2!==0||
 new Uint8Array(new Uint16Array([1]).buffer)[0]!==1)return null;
 const g=canonicalStemPcmGeometry(wav.subarray(0,44),wav.byteLength);
 if(!g||g.frames!==binding.frames)return null;
 return new Int16Array(wav.buffer,wav.byteOffset+44,binding.frames*2);
}
export function measureSelectedDrumTextureProfileWav(binding:SelectedDrumTextureBinding,wav:Uint8Array):SelectedDrumTextureProfile|null{
 const pcm=selectedDrumPcm(binding,wav);if(!pcm)return null;
 const profile=measureSourceDrumRoleProfile(pcm);
 return profile?boundSelectedDrumTextureProfile({...binding,version:"selected-drums-texture-v1",...profile},binding):null;
}

/** Cooperative server-only scheduling over identical bound source PCM. */
export async function measureSelectedDrumTextureProfileWavCooperative(binding:SelectedDrumTextureBinding,wav:Uint8Array,control:DrumProfileCooperativeControl):Promise<SelectedDrumTextureProfile|null>{
 const pcm=selectedDrumPcm(binding,wav);if(!pcm)return null;
 const profile=await measureSourceDrumRoleProfileCooperative(pcm,control);
 return profile?boundSelectedDrumTextureProfile({...binding,version:"selected-drums-texture-v1",...profile},binding):null;
}
