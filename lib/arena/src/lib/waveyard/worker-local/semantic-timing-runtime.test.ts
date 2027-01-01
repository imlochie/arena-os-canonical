import test from "node:test";
import assert from "node:assert/strict";
import {supportedSemanticRuntimeFiles,semanticFileSha} from "./semantic-timing-runtime";
import {LEGACY_LINUX_SEMANTIC_WRAPPER_SHA,SEMANTIC_WRAPPER_SHA} from "./semantic-timing-sidecar";
import {fileURLToPath} from "node:url";

test("only byte-pinned platform-specific runtime files are accepted; preserve legacy Linux receipts",async()=>{
 const path=(name:string)=>fileURLToPath(new URL("../../../../../../scripts/waveyard-semantic-timing/"+name,import.meta.url));
 const [linux,win,wrapper]=await Promise.all(["requirements.lock","requirements-windows.lock","shadow.py"].map(name=>semanticFileSha(path(name))));
 assert.equal(wrapper,SEMANTIC_WRAPPER_SHA);
 assert(supportedSemanticRuntimeFiles("linux","x64",wrapper,linux));
 assert(supportedSemanticRuntimeFiles("linux","x64",LEGACY_LINUX_SEMANTIC_WRAPPER_SHA,linux));
 assert(supportedSemanticRuntimeFiles("win32","x64",wrapper,win));
 assert(!supportedSemanticRuntimeFiles("win32","x64",LEGACY_LINUX_SEMANTIC_WRAPPER_SHA,win));
 assert(!supportedSemanticRuntimeFiles("win32","x64",wrapper,linux));
 assert(!supportedSemanticRuntimeFiles("linux","x64",wrapper,win));
 assert(!supportedSemanticRuntimeFiles("darwin","arm64",wrapper,linux));
 assert(!supportedSemanticRuntimeFiles("win32","arm64",wrapper,win));
 assert(!supportedSemanticRuntimeFiles("win32","x64","0".repeat(64),win));
});

test("provisioned runtime actually executes source-bound inference on generated nonmusical impulses",{skip:process.env.WAVEYARD_SEMANTIC_RUNTIME_SMOKE!=="1"?"Explicit provisioned-runtime smoke not requested":false},async()=>{
 const {semanticRuntime,runSemanticTimingSource}=await import("./semantic-timing-runtime");
 const {mkdtemp,writeFile,rm}=await import("node:fs/promises");
 const {join}=await import("node:path");
 const {tmpdir}=await import("node:os");
 const {createHash}=await import("node:crypto");
 const dir=await mkdtemp(join(tmpdir(),"waveyard-timing-smoke-"));
 try{
  const runtime=await semanticRuntime(); assert(runtime,"Pinned local runtime manifest rejected.");
  const frames=44100*16,pcm=Buffer.alloc(44+frames*4);
  pcm.write("RIFF");pcm.writeUInt32LE(pcm.length-8,4);pcm.write("WAVEfmt ",8);
  pcm.writeUInt32LE(16,16);pcm.writeUInt16LE(1,20);pcm.writeUInt16LE(2,22);
  pcm.writeUInt32LE(44100,24);pcm.writeUInt32LE(44100*4,28);
  pcm.writeUInt16LE(4,32);pcm.writeUInt16LE(16,34);pcm.write("data",36);pcm.writeUInt32LE(pcm.length-44,40);
  for(let frame=0;frame<frames;frame++){
   const n=frame%22050;
   if(n<800){
    const s=Math.trunc((n%2===0?1:-1)*7000*(1-n/800));
    pcm.writeInt16LE(s,44+frame*4);pcm.writeInt16LE(s,46+frame*4);
   }
  }
  const sourcePath=join(dir,"impulses.wav"),sourceSha=createHash("sha256").update(pcm).digest("hex");await writeFile(sourcePath,pcm);
  const receipt=await runSemanticTimingSource({projectId:"generated-project",sourceAssetId:"generated-source",sourceAnalysisId:"generated-analysis",sourceChecksumSha256:sourceSha,inputPath:sourcePath,workdir:dir,runtime,signal:AbortSignal.timeout(260_000)});
  assert.equal(receipt.source.sourceChecksumSha256,sourceSha);
  assert.equal(receipt.source.canonicalFrames,frames);
  assert.equal(receipt.source.monoSamples,frames/2);
  assert.equal(receipt.source.wrapperSha256,runtime.wrapperSha256);
  assert.equal(receipt.status,"unverified-model-candidates");
  assert(receipt.logitFrames>0);assert(receipt.beatPeaks.length>0);
  console.log(JSON.stringify({platform:process.platform,sourceFrames:frames,beatCandidates:receipt.beatPeaks.length,downbeatCandidates:receipt.downbeatPeaks.length,rawBeatsSha:receipt.beatLogitsSha256,rawDownbeatsSha:receipt.downbeatLogitsSha256,status:receipt.status}));
 } finally {await rm(dir,{recursive:true,force:true});}
});
