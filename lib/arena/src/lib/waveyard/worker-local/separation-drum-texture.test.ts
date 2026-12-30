import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,readFile,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";import {join} from "node:path";
import {and,eq} from "drizzle-orm";
import {processingJobs,stemAssets} from "@workspace/db/waveyardSchema";
import {checksumFile} from "@workspace/arena/lib/waveyard/audio";
import {getStorage} from "@workspace/arena/lib/waveyard/storage";
import {encodeWav16} from "@workspace/arena/lib/waveyard/mixer/synth";
import {measureSelectedDrumTextureProfileWav,type SelectedDrumTextureBinding} from "../studio/selected-drum-texture-profile";
import {fixture,identityEngine,payloadOf} from "./separation-fixtures";
import {handleSeparationJob,type SeparationHandlerDeps} from "./separation";
const sr=44100;
/** Generated diagnostic solely tests completed worker persistence, no model
 * inference claim. Existing engine tests separately prove actual inference. */
function signals(frames:number){
 const source=new Float32Array(frames*2),drums=new Float32Array(frames*2);
 for(let i=0;i<frames;i++){const t=i/sr,at=t%.5,d=at<.10?.24*Math.exp(-40*at)*(Math.sin(2*Math.PI*80*at)+.3*Math.sin(2*Math.PI*260*at)+.1*Math.sin(2*Math.PI*4500*at)):0;
 drums[2*i]=d;drums[2*i+1]=-d;
 source[2*i]=d+.035*Math.sin(2*Math.PI*1000*t);source[2*i+1]=-d+.035*Math.sin(2*Math.PI*1000*t);}
 return {source,drums};
}
const noEnqueue={enqueueWaveform:async()=>undefined as never,enqueueDrumAnalysis:async()=>undefined as never,enqueueVocalAnalysis:async()=>undefined as never,enqueueStemHarmonyAnalysis:async()=>undefined as never,enqueueSectionAnalysis:async()=>undefined as never};
for(const model of ["stems_4","deep_4s"] as const)test("root "+model+" stores exact selected drum texture for completed canonical bank",{timeout:240_000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),"wy-drum-texture-worker-")),sourcePath=join(dir,"source.wav"),frames=45*sr,{source,drums}=signals(frames);
 await writeFile(sourcePath,encodeWav16(source,sr));const f=await fixture({model,sourceWavPath:sourcePath});
 try{
  const demixWithEngine:NonNullable<SeparationHandlerDeps["demixWithEngine"]>=async(mix,spec,_infer,progress)=>{
   const primary=mix.map((ch,c)=>{const o=new Float32Array(ch.length);if(spec.id==="kuielab_b_drums")for(let i=0;i<o.length;i++)o[i]=drums[2*i+c]!;return o;});
   const secondary=mix.map((ch,c)=>ch.map((value,i)=>value-primary[c]![i]!));progress?.(1,1);
   return {primary,secondary,sampleCount:mix[0]!.length,modelId:spec.id,paramSource:"registry"};
  };
  const runDeep:NonNullable<SeparationHandlerDeps["runDeep"]>=async(request)=>{
   assert.equal(request.modelId,"deep_4s");await mkdir(request.outputDirectory,{recursive:true});const stems=[];
   for(const stemType of ["vocals","drums","bass","other"] as const){const path=join(request.outputDirectory,stemType+".wav"),wav=encodeWav16(stemType==="drums"?drums:new Float32Array(frames*2),sr);await writeFile(path,wav);stems.push({stemType,path,bytes:wav.length});}
   return {engine:"demucs",model:"deep_4s",modelName:"htdemucs",modelVersion:"generated-diagnostic",checkpointPath:join(request.outputDirectory,"stub.th"),resolvedDevice:"cpu",stems};
  };
  await handleSeparationJob(payloadOf(f),{db:f.database,openEngine:identityEngine(),demixWithEngine,runDeep,...noEnqueue});
  const [job]=await f.database.select().from(processingJobs).where(eq(processingJobs.id,f.job.id));assert.equal(job.status,"complete");
  const metadata=JSON.parse(job.metadata),e=metadata.drumTextureProfile;assert(e,"advisory profile is actually persisted with complete bank");
  const rows=await f.database.select().from(stemAssets).where(eq(stemAssets.separationJobId,job.id));assert.equal(rows.filter(r=>r.stemType!=="mix-correction").length,4);
  const [stem]=await f.database.select().from(stemAssets).where(and(eq(stemAssets.separationJobId,job.id),eq(stemAssets.stemType,"drums")));
  const stored=join(dir,"stored.wav");await getStorage().getToFile(stem.storageKey,stored);
  assert.equal(await checksumFile(stored),stem.checksumSha256);assert.equal(await checksumFile(sourcePath),f.source.checksumSha256);
  const binding:SelectedDrumTextureBinding={role:"drums",sourceId:f.source.id,sourceChecksumSha256:f.source.checksumSha256!,stemChecksumSha256:stem.checksumSha256,separationJobId:job.id,engine:model==="stems_4"?"mdx":"demucs",bankModel:model,model:stem.model,modelVersion:stem.modelVersion!,sampleRate:44100,channels:2,frames};
  assert.equal(stem.engine,binding.engine);
  const actual=measureSelectedDrumTextureProfileWav(binding,new Uint8Array(await readFile(stored)));assert(actual);
  assert.deepEqual(e,actual);assert(e.full.low.eventsPerSecond>1);
  // Replaying the complete job does not swap the committed bank metadata.
  await handleSeparationJob(payloadOf(f),{db:f.database,openEngine:async()=>{throw new Error("completed job must not open a model")},runDeep:async()=>{throw new Error("completed job must not rerun Deep")},...noEnqueue});
  const [again]=await f.database.select().from(processingJobs).where(eq(processingJobs.id,job.id));assert.deepEqual(JSON.parse(again.metadata).drumTextureProfile,e);
 }finally{await f.close();await rm(dir,{recursive:true,force:true});}
});
