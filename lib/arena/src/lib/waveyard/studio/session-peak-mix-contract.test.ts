import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {parseSessionPeakMixContract,readSessionPeakMixContract,sessionPeakMixSupport,sessionPeakInitialFrameExtent,sessionPeakInitialBankBindingsMatch} from "./session-peak-mix-contract";
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const hash=(n:number)=>n.toString(16).padStart(64,"0");
const frames=8982976,duration=Math.round(frames/44.1);
const contract=parseSessionPeakMixContract({version:1,panLaw:"webaudio-stereo-panner-v1",peakLaw:"session-output-peak-v1",sampleRate:44100,channels:2,ceiling:.98,
 sourceAssetId:id(1),sourceChecksumSha256:hash(1),separationJobId:id(2),sourceFrames:frames,initialMasterVolume:1,
 initialRoles:["vocals","drums","bass","other"].map((role,i)=>({role,stemAssetId:id(10+i),stemChecksumSha256:hash(10+i),sourceFrames:frames,remixTrackId:id(20+i),clipId:id(30+i),timelineStartFrame:0,sourceOffsetFrame:0,clipFrames:frames,durationMs:duration,initialTrackVolume:.7,initialPan:0,initialClipGain:1}))})!;
const snapshot=()=>({masterVolume:1,masterInserts:"[]",automation:[],tracks:contract.initialRoles.map(r=>({id:r.remixTrackId,stemAssetId:r.stemAssetId,volume:.7,pan:0,inserts:[],clips:[{id:r.clipId,stemAssetId:r.stemAssetId,timelineStartMs:0,sourceOffsetMs:0,durationMs:duration,gain:1}]}))});
const sha=createHash("sha256").update(JSON.stringify(contract)).digest("hex");
const marker={sessionPeakMixContract:contract,sessionPeakMixContractSha256:sha};
test("canonical marked law and frame extent distinct from rounded milliseconds",()=>{
 assert.ok(contract);assert.equal(readSessionPeakMixContract(marker).status,"valid");
 const p=readSessionPeakMixContract(marker); assert.equal(p.status==="valid"&&createHash("sha256").update(p.canonical).digest("hex"),sha);
 const s=snapshot(); assert.equal(sessionPeakMixSupport(contract,s).initialSourceExact,true);
 assert.notEqual(Math.round(duration*44.1),frames);assert.equal(sessionPeakInitialFrameExtent(contract,s.tracks[0],s.tracks[0]?.clips[0])?.clipFrames,frames);
});
test("legacy absent, incomplete or contradictory marker rejected",()=>{
 assert.equal(readSessionPeakMixContract({}).status,"absent");
 for(const bad of [{sessionPeakMixContract:contract},{...marker,instantMixContract:{}},{...marker,nativeSourceReconstruction:{}},{...marker,sessionPeakMixContract:null},{...marker,sessionPeakMixContract:{...contract,initialRoles:contract.initialRoles.slice(1)}}])assert.equal(readSessionPeakMixContract(bad).status,"invalid");
});
test("static edits retain law but exact initial geometry is separate",()=>{
 const s=snapshot();s.tracks[0]!.volume=.3;s.tracks[0]!.pan=-.6;
 assert.equal(sessionPeakMixSupport(contract,s).initialSourceExact,true);
 s.tracks[0]!.clips[0]!.durationMs-=500;s.tracks.pop();
 assert.deepEqual(sessionPeakMixSupport(contract,s),{supported:true,initialSourceExact:false,reason:null});
 assert.equal(sessionPeakInitialFrameExtent(contract,s.tracks[0],s.tracks[0]!.clips[0]),null);
});
test("unsupported transforms/inserts/automation cannot claim protected playback",()=>{
 const s=snapshot();
 for(const state of [{...s,automation:[{points:[{value:1}]}]},{...s,masterInserts:[{}]},{...s,tracks:[{...s.tracks[0],inserts:[{}]}]},{...s,tracks:[{...s.tracks[0],clips:[{...s.tracks[0]!.clips[0],sourceRate:.9}]}]}]){
  assert.equal(sessionPeakMixSupport(contract,state).supported,false);
 }
});
test("current original role identity must remain exact; deleted lane not required",()=>{
 const source={id:contract.sourceAssetId,projectId:id(99),checksumSha256:contract.sourceChecksumSha256};
 const rows=contract.initialRoles.map(r=>({id:r.stemAssetId,sourceAssetId:source.id,projectId:source.projectId,separationJobId:contract.separationJobId,stemType:r.role,checksumSha256:r.stemChecksumSha256,sampleRate:44100,channels:2,format:"wav",codec:"pcm_s16le",fileSizeBytes:44+frames*4}));
 assert.equal(sessionPeakInitialBankBindingsMatch(contract,rows.slice(0,2),[source]),true);
 assert.equal(sessionPeakInitialBankBindingsMatch(contract,[{...rows[0],checksumSha256:hash(999)}],[source]),false);
 assert.equal(sessionPeakInitialBankBindingsMatch(contract,[{...rows[0],fileSizeBytes:44+frames*4-4}],[source]),false);
});
