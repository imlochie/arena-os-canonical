import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {test} from "node:test";
import {parseSessionPeakMixContract,sessionPeakInitialFrameExtent} from "../studio/session-peak-mix-contract";
// The worker module imports the lazy database pool, but these parser-only
// tests never query it. A deliberately unreachable test URL is enough.
process.env.DATABASE_URL ||= "postgres://unit@127.0.0.1:1/unit";
const {parseExportSnapshot}=await import("./export");
const id=(n:number)=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,"0")}`;
function fixture(){
 const sourceFrames=44113,durationMs=Math.round(sourceFrames/44.1);
 const initialRoles=["vocals","drums","bass","other"].map((role,i)=>({role,stemAssetId:id(i+1),stemChecksumSha256:String(i+1).repeat(64),sourceFrames,remixTrackId:id(i+20),clipId:id(i+40),timelineStartFrame:0,sourceOffsetFrame:0,clipFrames:sourceFrames,durationMs,initialTrackVolume:1,initialPan:0,initialClipGain:1}));
 const contract=parseSessionPeakMixContract({version:1,panLaw:"webaudio-stereo-panner-v1",peakLaw:"session-output-peak-v1",sampleRate:44100,channels:2,ceiling:.98,sourceAssetId:id(80),sourceChecksumSha256:"a".repeat(64),separationJobId:id(90),sourceFrames,initialRoles,initialMasterVolume:1});assert.ok(contract);
 const mashupPlan={sessionPeakMixContract:contract,sessionPeakMixContractSha256:createHash("sha256").update(JSON.stringify(contract)).digest("hex")};
 const tracks=initialRoles.map((r,i)=>({id:r.remixTrackId,stemAssetId:r.stemAssetId,sortOrder:i,volume:1,pan:0,clips:[{id:r.clipId,stemAssetId:r.stemAssetId,timelineStartMs:0,sourceOffsetMs:0,durationMs,gain:1}]}));
 return {masterVolume:1,tempoBpm:120,tracks,mashupPlan};
}
const parse=(value:unknown)=>parseExportSnapshot(JSON.stringify(value));
test("marked worker preserves source-exact odd frames, static faders/pan and no-op automation",()=>{
 const input=fixture();const track=input.tracks[0]!;
 track.pan=.5;track.volume=.7;track.clips[0]!.gain=.8;
 const snapshot=parse({...input,masterVolume:.8,automation:[{remixTrackId:track.id,parameter:"volume",points:[]}]});
 assert.deepEqual(snapshot.sessionPeakMix,input.mashupPlan.sessionPeakMixContract);
 assert.deepEqual(snapshot.automation,[]);assert.equal(snapshot.tracks[0]!.pan,.5);assert.equal(snapshot.tracks[0]!.volume,.7);
 assert.equal(sessionPeakInitialFrameExtent(snapshot.sessionPeakMix!,snapshot.tracks[0],snapshot.tracks[0]!.clips[0])?.clipFrames,44113);
 const edited=structuredClone(input);edited.tracks[0]!.clips[0]!.durationMs-=1;
 const parsed=parse(edited);assert.ok(parsed.sessionPeakMix);assert.equal(sessionPeakInitialFrameExtent(parsed.sessionPeakMix,parsed.tracks[0],parsed.tracks[0]!.clips[0]),null);
});
test("invalid, contradictory and unsupported marked snapshots fail without legacy fallback",()=>{
 const input=fixture(),track=input.tracks[0]!;
 for(const mashupPlan of [{...input.mashupPlan,sessionPeakMixContractSha256:"b".repeat(64)}, {...input.mashupPlan,clipTimingMaps:[]},{sessionPeakMixContract:input.mashupPlan.sessionPeakMixContract}]) assert.throws(()=>parse({...input,mashupPlan}),/contract is invalid/);
 for(const change of [{pitchShiftSemitones:1},{fadeInMs:1},{sourceRate:.9},{tempoSyncEnabled:true}]){
  const edited=structuredClone(input);Object.assign(edited.tracks[0]!.clips[0]!,change);assert.throws(()=>parse(edited),/static raw clips/);
 }
 assert.throws(()=>parse({...input,automation:[{remixTrackId:track.id,parameter:"volume",points:[{timelineMs:0,value:.5}]}]}),/automation/);
 assert.throws(()=>parse({...input,tracks:[{...track,phaseInverted:true},...input.tracks.slice(1)]}),/phase inversion/);
 assert.equal(parse({...input,mashupPlan:{}}).sessionPeakMix,undefined);
});
