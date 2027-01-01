import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {readFile,stat} from "node:fs/promises";
import {isAbsolute,join} from "node:path";
import {spawn} from "node:child_process";
import {resolveToolPath} from "../ffmpeg";
import {BEAT_THIS_SMALL0,SEMANTIC_WRAPPER_SHA,LEGACY_LINUX_SEMANTIC_WRAPPER_SHA,parseSemanticTimingSidecar,type SemanticTimingSourceBinding} from "./semantic-timing-sidecar";
const LINUX_LOCK_SHA="0b1b9fd3b073edfef25b6b77b8ee91fb80d57b5064c0c76d434a685e892fa232";
const WINDOWS_LOCK_SHA="5db633bfb3e2b7abd1f95569e4914e94de34a1e7980fa7fdc16910f92daf7c47";
export function supportedSemanticRuntimeFiles(platform:string,arch:string,wrapperSha:string,lockSha:string):boolean{
 if(arch!=="x64")return false;
 if(platform==="linux")return lockSha===LINUX_LOCK_SHA&&(wrapperSha===SEMANTIC_WRAPPER_SHA||wrapperSha===LEGACY_LINUX_SEMANTIC_WRAPPER_SHA);
 return platform==="win32"&&lockSha===WINDOWS_LOCK_SHA&&wrapperSha===SEMANTIC_WRAPPER_SHA;
}
const DEPS={"beat-this":"1.1.0",torch:"2.11.0+cpu",torchaudio:"2.11.0+cpu",numpy:"1.26.4",soxr:"0.3.7",einops:"0.8.0","rotary-embedding-torch":"0.6.4"} as const;
export const SEMANTIC_DECODER_VERSION="ffmpeg-first-audio-stereo44100-mono22050-f32-v1";
const hash=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
export async function semanticFileSha(path:string){
 const h=createHash("sha256");for await(const b of createReadStream(path))h.update(b);return h.digest("hex");
}
const sha=(x:unknown):x is string=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
export type SemanticRuntime={python:string;pythonSha256:string;wrapper:string;numeric:string;lock:string;wrapperSha256:string;manifestSha256:string};
/** Explicit administrator-provisioned local runtime only. No download/install or
 * arbitrary path supplied by a request. The manifest binds the local interpreter;
 * its owner is responsible for the verified hash-locked environment. */
export async function semanticRuntime():Promise<SemanticRuntime|null>{
 const p=process.env.WAVEYARD_SEMANTIC_TIMING_RUNTIME_MANIFEST;
 if(!p||!isAbsolute(p))return null;
 try{
  if((await stat(p)).size>4096)return null;const bytes=await readFile(p),m=JSON.parse(bytes.toString("utf8"));
  if(!m||Object.keys(m).sort().join(",")!=="lock,numeric,python,pythonSha256,version,wrapper"||m.version!=="beat-this-small0-cpu-v1"||
   ![m.python,m.wrapper,m.numeric,m.lock].every(x=>typeof x==="string"&&isAbsolute(x))||!sha(m.pythonSha256))return null;
  if((await stat(m.numeric)).size!==BEAT_THIS_SMALL0.bytes||(await stat(m.wrapper)).size>100_000||(await stat(m.lock)).size>100_000||
   await semanticFileSha(m.numeric)!==BEAT_THIS_SMALL0.converted||await semanticFileSha(m.python)!==m.pythonSha256)return null;
  const wrapperSha256=await semanticFileSha(m.wrapper),lockSha=await semanticFileSha(m.lock);
  if(!supportedSemanticRuntimeFiles(process.platform,process.arch,wrapperSha256,lockSha))return null;
  return {python:m.python,pythonSha256:m.pythonSha256,wrapper:m.wrapper,numeric:m.numeric,lock:m.lock,wrapperSha256,manifestSha256:hash(bytes)};
 }catch{return null;}
}
function run(command:string,args:string[],cwd:string,signal:AbortSignal,timeoutMs:number,restricted=false):Promise<void>{
 signal.throwIfAborted();
 return new Promise((resolve,reject)=>{
  const env=restricted?{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,TEMP:cwd,TMP:cwd,HOME:cwd,USERPROFILE:cwd,
   CUDA_VISIBLE_DEVICES:"",OMP_NUM_THREADS:"2",MKL_NUM_THREADS:"2",OPENBLAS_NUM_THREADS:"1",PYTHONNOUSERSITE:"1",TORCH_FORCE_WEIGHTS_ONLY_LOAD:"1"}:process.env;
  const child=spawn(command,args,{cwd,env,shell:false,stdio:"ignore",windowsHide:true});
  const stop=()=>child.kill("SIGKILL");const timer=setTimeout(stop,timeoutMs);
  signal.addEventListener("abort",stop,{once:true});
  const done=(error?:Error)=>{clearTimeout(timer);signal.removeEventListener("abort",stop);if(error)reject(error);else resolve();};
  child.once("error",e=>done(e));child.once("close",code=>done(code===0&&!signal.aborted?undefined:new Error("Local timing runtime failed or exceeded its bound.")));
  if(signal.aborted)stop();
 });
}
export async function decodeSemanticTimingPcm(inputPath:string,workdir:string,signal:AbortSignal){
 const ffmpeg=await resolveToolPath("ffmpeg");if(!ffmpeg)throw Error("Local FFmpeg is unavailable.");
 const stereo=join(workdir,"canonical-stereo.f32le"),mono=join(workdir,"model-mono.f32le");
 // Both use the same explicit first audio stream; one-second overrun sentinel
 // refuses long sources, rather than publishing a silently truncated analysis.
 for(const [file,channels,rate] of [[stereo,2,44100],[mono,1,22050]] as const)
  await run(ffmpeg.path,["-v","error","-i",inputPath,"-map","0:a:0","-ac",String(channels),"-ar",String(rate),"-t","901","-f","f32le","-y",file],workdir,signal,120_000);
 const stereoBytes=(await stat(stereo)).size,monoBytes=(await stat(mono)).size,frames=stereoBytes/8,monoSamples=monoBytes/4;
 if(!Number.isSafeInteger(frames)||!Number.isSafeInteger(monoSamples)||frames>44100*900||monoSamples>22050*900||
  monoSamples<22050||Math.abs(frames-2*monoSamples)>1)throw Error("Exact complete source geometry unavailable.");
 return {stereo,mono,frames,monoSamples};
}
export async function runSemanticTimingSource(input:{projectId:string;sourceAssetId:string;sourceAnalysisId:string;sourceChecksumSha256:string;inputPath:string;workdir:string;runtime:SemanticRuntime;signal:AbortSignal}){
 const {inputPath,workdir,runtime,signal}=input;
 if(await semanticFileSha(inputPath)!==input.sourceChecksumSha256)throw Error("Source bytes changed.");
 const {stereo,mono,frames,monoSamples}=await decodeSemanticTimingPcm(inputPath,workdir,signal);
 const output=join(workdir,"timing.json");
 const source:SemanticTimingSourceBinding={projectId:input.projectId,sourceAssetId:input.sourceAssetId,sourceAnalysisId:input.sourceAnalysisId,
  sourceChecksumSha256:input.sourceChecksumSha256,canonicalFrames:frames,canonicalSampleRate:44100,canonicalChannels:2,canonicalPcmSha256:await semanticFileSha(stereo),
  monoSamples,monoPcmSha256:await semanticFileSha(mono),runtimeManifestSha256:runtime.manifestSha256,decoderVersion:SEMANTIC_DECODER_VERSION,
  wrapperSha256:runtime.wrapperSha256,dependencies:DEPS};
 // Runtime and numeric files were verified immediately before this job;
 // wrapper independently verifies input and numeric model bytes itself.
 await run(runtime.python,["-I",runtime.wrapper,"--numeric",runtime.numeric,"--output",output,"--pcm",mono,"--pcm-sha",source.monoPcmSha256,
  "--source",inputPath,"--source-sha",source.sourceChecksumSha256],workdir,signal,180_000,true);
 if((await stat(output)).size>8*1024*1024)throw Error("Timing sidecar exceeds bound.");
 const receipt=parseSemanticTimingSidecar(JSON.parse(await readFile(output,"utf8")),source);
 if(!receipt)throw Error("Timing candidate provenance or geometry failed.");
 signal.throwIfAborted();if(await semanticFileSha(inputPath)!==source.sourceChecksumSha256||await semanticFileSha(mono)!==source.monoPcmSha256)throw Error("Input changed during timing.");
 return receipt;
}
