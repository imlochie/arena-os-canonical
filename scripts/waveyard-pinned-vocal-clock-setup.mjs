// Production player setup + freshly serialized session state, without an
// AudioContext or browser. Actual database/render checks are separate.
import assert from "node:assert/strict";
import path from "node:path";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
test("production player resolves identical saved vocal transforms after a raw drum selection",async()=>{
 const root=process.cwd(),app=path.join(root,"artifacts/arenaforge"),req=createRequire(path.join(app,"package.json"));
 process.env.PORT="5175";process.env.BASE_PATH="/";
 const {createServer}=await import(pathToFileURL(req.resolve("vite")).href);
 const vite=await createServer({root:app,server:{middlewareMode:true,watch:null},appType:"custom"});
 const roles=["vocals","drums","bass","other"];
 const item=(key,bpm)=>({id:key,track:{id:key,title:key,durationSeconds:12},stems:roles.map(stemType=>({id:key+"-"+stemType,stemType,engine:"synthetic",durationSeconds:12})),analysis:{bpm,bpmConfidence:1,beatConfidence:1,keyConfidence:1,musicalKey:"C major",beatGridMs:Array.from({length:22},(_,i)=>i*60000/bpm),sections:null,isolatedDrumTempo:null}});
 const tracks=[item("lead",120),item("vocal",114),item("drums",108)];
 const swap=(stemType,toTrackId,atSeconds,donorEntryOffsetMs,passageShift)=>({id:stemType,sessionTrackId:"lead",stemType,fromTrackId:"lead",toTrackId,fromStemAssetId:"lead-"+stemType,toStemAssetId:toTrackId+"-"+stemType,atSeconds,donorEntryOffsetMs,passageShift,grooveCorrection:null});
 const voice={...swap("vocals","vocal",4,2400,0),fittedStretchRatio:.95,fittedGain:.8},raw=swap("drums","drums",0,null,null);
 try{
  const {getPersistedSwapSetup}=await vite.ssrLoadModule("/src/components/waveyard/library/SessionExperience.tsx");
  const resolve=(swaps,sourceTracks=tracks)=>{const session=JSON.parse(JSON.stringify({tracks:sourceTracks,swaps}));return getPersistedSwapSetup(session,session.tracks[0],[],new Set(),{},"match",0,1);};
  const before=resolve([voice]),after=resolve([voice,raw]),manual=resolve([raw]);
  assert.equal(manual.tempoMasterRate,.9);
  assert.equal(before.tempoMasterRate,1);assert.equal(after.tempoMasterRate,1);
  const shape=s=>({asset:s.swaps.vocals,rate:s.tempoStretchRatios.vocals,offset:s.beatOffsets.vocals,pitch:s.keyCorrections.vocals,gain:s.fittedGains.vocals});
  assert.deepEqual(shape(after),shape(before));assert.equal(after.tempoMasterBpm,120);assert.equal(shape(after).gain,.8);
  assert.equal(after.tempoStretchRatios.drums,.9);
  const replacedAnalysis=tracks.map(t=>t.id==="vocal"?item("vocal",108):t);
  const coldAfterAnalysis=resolve([voice,raw],replacedAnalysis);
  assert.deepEqual(shape(coldAfterAnalysis),shape(before),"updated analysis cannot silently change a saved Fit");
  const legacy=resolve([{...voice,fittedStretchRatio:null,fittedGain:null},raw],replacedAnalysis);
  assert.equal(legacy.tempoStretchRatios.vocals,.9,"legacy rate remains derived; do not invent historical data");
  assert.equal(legacy.fittedGains.vocals,1,"legacy trim remains derived");
  console.log(JSON.stringify({before:shape(before),after:shape(after),drumRate:after.tempoStretchRatios.drums,master:after.tempoMasterBpm,coldAfterAnalysis:shape(coldAfterAnalysis),legacyAfterAnalysis:shape(legacy)}));
 }finally{await vite.close()}
});

test("kept alternate lead cold payload resolves the same independent fitted takes",async()=>{
 const root=process.cwd(),app=path.join(root,"artifacts/arenaforge"),req=createRequire(path.join(app,"package.json"));
 process.env.PORT="5175";process.env.BASE_PATH="/";
 const {createServer}=await import(pathToFileURL(req.resolve("vite")).href);
 const vite=await createServer({root:app,server:{middlewareMode:true,watch:null},appType:"custom"});
 const roles=["vocals","drums","bass","other"];
 const item=(key,seconds,bpm)=>({id:"copy-"+key,track:{id:key,title:key,durationSeconds:seconds},
   mixCorrectionAssetId:null,stems:roles.map(stemType=>({id:key+"-"+stemType,stemType,engine:"fixture",durationSeconds:seconds})),
   analysis:{bpm,bpmConfidence:1,beatConfidence:1,keyConfidence:1,musicalKey:"C major",
     beatGridMs:Array.from({length:Math.ceil(seconds*bpm/60)},(_,i)=>Math.round(i*60000/bpm)),sections:null,isolatedDrumTempo:null}});
 const a=item("A",24,120),b=item("B",30,108);
 const specs=[["bass",0,0,-3],["vocals",4,4444,0],["other",6,7778,2]];
 const swaps=specs.map(([stemType,atSeconds,donorEntryOffsetMs,passageShift])=>({id:"copy-"+stemType,sessionTrackId:a.id,
   stemType,fromTrackId:"A",toTrackId:"B",fromStemAssetId:"A-"+stemType,toStemAssetId:"B-"+stemType,
   atSeconds,donorEntryOffsetMs,passageShift,grooveCorrection:null,fittedStretchRatio:.9}));
 a.transition={leadClock:{trackId:"B",start:2,offsetMs:0,stretch:.9}};
 try{
   const {getPersistedSwapSetup}=await vite.ssrLoadModule("/src/components/waveyard/library/SessionExperience.tsx");
   const {planLeadGroove,constantLeadSpan}=await vite.ssrLoadModule("/@fs/"+path.join(root,"lib/arena/src/lib/waveyard/library/lead-groove.ts"));
   const {readLeadClockWitness,makeLeadClockRoute,resolveLeadClockGrids}=await vite.ssrLoadModule("/@fs/"+path.join(root,"lib/arena/src/lib/waveyard/library/lead-clock-witness.ts"));
   const bank=t=>({trackId:t.track.id,stemAssetIds:t.stems.map(s=>s.id),mixCorrectionAssetId:t.mixCorrectionAssetId});
   const measured=t=>({...bank(t),bpm:t.analysis.bpm,beatGridMs:t.analysis.beatGridMs});
   for(const t of [a,b]){
     const beats=t.analysis.beatGridMs.length-1,checksum="a".repeat(64);
     t.analysis.sections=[{startBeatIndex:0,endBeatIndex:beats,sourceChecksumSha256:checksum,
       passageFingerprint:{startBeatIndex:0,endBeatIndex:beats,sourceChecksumSha256:checksum,stemActivity:{status:"measured",
         value:["bass","other"].map(role=>({stemType:role,stemAssetId:t.track.id+"-"+role,
           beatTones:Array.from({length:beats},()=>[t===a?-22:role==="bass"?-18:-19,255,...Array(11).fill(0)])}))}}}];
   }
   const draft=getPersistedSwapSetup({tracks:[a,b],swaps},a,[],new Set(),{},"match",1,1);
   assert.ok(draft.fittedGains.bass<.8&&draft.fittedGains.other<.8);
   const witness=readLeadClockWitness({version:1,host:measured(a),guest:measured(b),routes:specs.map(([role,at,offset])=>
     makeLeadClockRoute({role,fromStemAssetId:"A-"+role,toStemAssetId:"B-"+role,startMs:at*1000,donorEntryOffsetMs:offset,stretch:.9,durationMs:30000,
       fittedGain:draft.fittedGains[role]??1}))});
   assert.ok(witness);
   a.transition.leadClock.witness=witness;
   const session=JSON.parse(JSON.stringify({currentSessionTrackId:a.id,tracks:[a,b],swaps,keyShifts:{[a.id]:{trackId:"A",semitones:1}}}));
   const setup=getPersistedSwapSetup(session,session.tracks[0],[],new Set(),{},"match",1,1);
   assert.equal(setup.tempoMasterRate,1);
   assert.equal(setup.sourceKeyShiftSemitones,null,"the saved +1 native-deck shift remains independent from the fitted donor pitches");
   const routes=[];
   for(const [role,at,offset,pitch] of specs){
     assert.equal(setup.swaps[role],"B-"+role);assert.equal(setup.tempoStretchRatios[role],.9);
     assert.ok(Math.abs((at+setup.beatOffsets[role])*1000/.9-offset)<1e-7);
     assert.equal(setup.keyCorrections[role],pitch);
     routes.push({role,stretch:setup.tempoStretchRatios[role],offsetMs:setup.beatOffsets[role]*1000,startMs:at*1000,durationMs:30000});
   }
   assert.equal(setup.swaps.drums,undefined);
   const groove=planLeadGroove(a.analysis.beatGridMs,b.analysis.beatGridMs,2000,.9,routes,.8,1.2,[120,108],a.transition.leadClock).groove;
   assert.ok(groove);
   assert.deepEqual(constantLeadSpan(groove,2000,a.analysis.beatGridMs),{startMs:2000,endMs:23500,rate:.9});
   const cold=structuredClone(session);
   cold.tracks[0].analysis.bpm=123;
   cold.tracks[0].analysis.beatGridMs=cold.tracks[0].analysis.beatGridMs.map((ms,i)=>ms+(i%2?8:0));
   cold.tracks[1].analysis.bpm=110;
   cold.tracks[1].analysis.beatGridMs=cold.tracks[1].analysis.beatGridMs.map((ms,i)=>ms+(i%2?15:0));
   cold.tracks[1].analysis.sections=null;
   // The cold session carries historical bank IDs while ordinary Library
   // summaries already point at a different separation job.
   const latestLibrary=cold.tracks.map(t=>({...t.track,analysis:t.analysis,
     stems:t.stems.map(stem=>({...stem,id:"later-"+stem.id}))}));
   const replaySetup=getPersistedSwapSetup(cold,cold.tracks[0],latestLibrary,new Set(),{},"match",1,1);
   for(const [role] of specs){
     assert.equal(replaySetup.swaps[role],setup.swaps[role]);
     assert.equal(replaySetup.tempoStretchRatios[role],setup.tempoStretchRatios[role]);
     assert.equal(replaySetup.beatOffsets[role],setup.beatOffsets[role]);
     assert.equal(replaySetup.keyCorrections[role],setup.keyCorrections[role]);
     assert.equal(replaySetup.fittedGains[role],setup.fittedGains[role]);
   }
   const pinned=resolveLeadClockGrids(cold.tracks[0].transition.leadClock.witness,
     bank(cold.tracks[0]),bank(cold.tracks[1]),measured(cold.tracks[0]),measured(cold.tracks[1]));
   assert.deepEqual(pinned,{host:witness.host,guest:witness.guest});
   const replay=planLeadGroove(pinned.host.beatGridMs,pinned.guest.beatGridMs,2000,pinned.guest.bpm/pinned.host.bpm,
     routes,.8,1.2,[pinned.host.bpm,pinned.guest.bpm],cold.tracks[0].transition.leadClock).groove;
   assert.deepEqual(constantLeadSpan(replay,2000,pinned.host.beatGridMs),{startMs:2000,endMs:23500,rate:.9});
   for(let t=2000;t<23500;t+=331){assert.equal(replay.rateAt(t),groove.rateAt(t));assert.equal(replay.leadAt(t),groove.leadAt(t))}
   cold.swaps.find(s=>s.stemType==="other").fittedGain=1;
   const refit=getPersistedSwapSetup(cold,cold.tracks[0],[],new Set(),{},"match",1,1);
   assert.equal(refit.fittedGains.other,1);
   assert.equal(refit.fittedGains.bass,replaySetup.fittedGains.bass);
   assert.equal(refit.beatOffsets.other,replaySetup.beatOffsets.other);
 }finally{await vite.close()}
});
