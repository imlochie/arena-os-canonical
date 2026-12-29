import {canonicalStemPcmGeometry} from "../library/pcm-stem-geometry";
import type {NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const SR=44100,WINDOW=882;
const sha=(s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const int=(n:unknown,min=0):n is number=>Number.isSafeInteger(n)&&Number(n)>=min;
export type NativeVocalRoleCoverage={version:"native-vocal-role-coverage-v1";sourceId:string;sourceChecksumSha256:string;stemChecksumSha256:string;sourceFrames:number;windowFrames:882;quarters:{windows:number;originalActive:number;represented:number}[]};
/** Same-source, same-time stereo level observations, not voice identity,
 * lyric coverage, vocal quality or separation purity. The original and
 * selected role have already been independently checksum verified. */
type CoverageIdentity=Pick<NativeRolePcm,"role"|"sampleRate"|"sourceId"|"sourceChecksumSha256"|"stemChecksumSha256">;
function measure(original:Float32Array,sourceChecksum:string,vocal:CoverageIdentity,voiceSample:(i:number)=>number,sampleCount:number):NativeVocalRoleCoverage|null{
 const S=original.length/2;
 if(vocal.role!=="vocals"||vocal.sampleRate!==SR||!vocal.sourceId||!sha(sourceChecksum)||sourceChecksum!==vocal.sourceChecksumSha256||!sha(vocal.stemChecksumSha256)||vocal.stemChecksumSha256===sourceChecksum||
 !int(S,45*SR)||S>900*SR||sampleCount!==original.length)return null;
 const n=Math.floor(S/WINDOW),quarters=Array.from({length:4},()=>({windows:0,originalActive:0,represented:0}));
 for(let w=0;w<n;w++){
  const q=quarters[Math.min(3,Math.floor(w*4/n))]!;q.windows++;
  let raw=0,voice=0;for(let i=w*WINDOW*2;i<(w+1)*WINDOW*2;i++){const a=original[i]!,b=voiceSample(i);if(!Number.isFinite(a)||!Number.isFinite(b))return null;raw+=a*a;voice+=b*b;}
  raw/=WINDOW*2;voice/=WINDOW*2;
  if(raw<1e-5)continue;q.originalActive++;if(voice>=10**(-4.6)&&voice>=raw*10**(-2.5))q.represented++;
 }
 for(let i=n*WINDOW*2;i<original.length;i++)if(!Number.isFinite(original[i])||!Number.isFinite(voiceSample(i)))return null;
 return {version:"native-vocal-role-coverage-v1",sourceId:vocal.sourceId,sourceChecksumSha256:sourceChecksum,stemChecksumSha256:vocal.stemChecksumSha256,sourceFrames:S,windowFrames:WINDOW,quarters};
}
export function measureNativeVocalRoleCoverage(original:Float32Array,sourceChecksum:string,vocal:NativeRolePcm):NativeVocalRoleCoverage|null{
 return measure(original,sourceChecksum,vocal,i=>vocal.pcm[i]!,vocal.pcm.length);
}
/** The worker already holds the exact canonical PCM16 bytes it will publish.
 * Read their scalar samples without allocating another full Float32 copy. */
export function measureNativeVocalRoleCoverageWav(original:Float32Array,sourceChecksum:string,vocal:CoverageIdentity,wav:Uint8Array):NativeVocalRoleCoverage|null{
 const geometry=canonicalStemPcmGeometry(wav.subarray(0,44),wav.length);
 if(!geometry||geometry.frames*2!==original.length)return null;
 const view=new DataView(wav.buffer,wav.byteOffset,wav.byteLength);
 return measure(original,sourceChecksum,vocal,i=>view.getInt16(44+i*2,true)/32768,geometry.frames*2);
}
/** Validate the advisory measurement against the exact rendered voice. A
 * stale bank or insufficiently audible original cannot rank either source. */
export function boundNativeVocalRoleCoverage(e:NativeVocalRoleCoverage|null|undefined,role:Pick<NativeRolePlacement,"role"|"sourceId"|"sourceChecksumSha256"|"stemChecksumSha256"|"preparedSourceFrames">|undefined){
 if(!e||!role||role.role!=="vocals"||e.version!=="native-vocal-role-coverage-v1"||e.sourceId!==role.sourceId||!sha(e.sourceChecksumSha256)||!sha(e.stemChecksumSha256)||e.sourceChecksumSha256===e.stemChecksumSha256||
 e.sourceChecksumSha256!==role.sourceChecksumSha256||e.stemChecksumSha256!==role.stemChecksumSha256||e.sourceFrames!==role.preparedSourceFrames||!int(e.sourceFrames,45*SR)||e.sourceFrames>900*SR||e.windowFrames!==WINDOW||!Array.isArray(e.quarters)||e.quarters.length!==4)return null;
 const n=Math.floor(e.sourceFrames/WINDOW);
 if(e.quarters.some((q,i)=>!q||q.windows!==Math.ceil((i+1)*n/4)-Math.ceil(i*n/4)||!int(q.originalActive)||q.originalActive>q.windows||!int(q.represented)||q.represented>q.originalActive||q.originalActive<q.windows*.25))return null;
 const raw=e.quarters.reduce((s,q)=>s+q.originalActive,0),represented=e.quarters.reduce((s,q)=>s+q.represented,0);
 if(raw<n*.5)return null;
 const fraction=represented/raw,quarters=e.quarters.map(q=>q.represented/q.originalActive);
 return {fraction,quarters,status:fraction<=.12&&quarters.every(x=>x<=.30)?"sparse" as const:fraction>=.5&&quarters.filter(x=>x>=.35).length>=3?"substantial" as const:"mixed" as const};
}
