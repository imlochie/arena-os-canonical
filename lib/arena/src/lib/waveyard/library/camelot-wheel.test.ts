import assert from "node:assert/strict";
import test from "node:test";
import { camelotCodeForKey, camelotCompatibleCodes, CAMELOT_CELLS, describeDiscoveryTempo, rankCamelotDiscovery, discoverySourceEvidence, type DiscoveryTrack } from "./camelot-wheel";

test("maps the normalized musical-key vocabulary to Camelot slots", () => {
  assert.equal(CAMELOT_CELLS.length, 24);
  assert.equal(camelotCodeForKey("A minor"), "8A");
  assert.equal(camelotCodeForKey("C major"), "8B");
  assert.equal(camelotCodeForKey("Db major"), "3B");
  assert.equal(camelotCodeForKey("F# minor"), "11A");
  assert.equal(camelotCodeForKey("G# minor"), "1A");
  assert.equal(camelotCodeForKey("not a key"), null);
  assert.equal(camelotCodeForKey(null), null);
});

test("returns same-slot, relative-mode, and adjacent-number Camelot matches", () => {
  assert.deepEqual(camelotCompatibleCodes("8A"), ["8A", "8B", "7A", "9A"]);
  assert.deepEqual(camelotCompatibleCodes("12B"), ["12B", "12A", "11B", "1B"]);
  assert.deepEqual(camelotCompatibleCodes("invalid"), []);
});

const lead={key:"A minor",keyConfidence:.92,bpm:120,bpmConfidence:.94};
const candidate=(id:string,key:string|null,keyConfidence:number|null,bpm:number|null,bpmConfidence:number|null):DiscoveryTrack=>
 ({id,title:id,artist:"",key,keyConfidence,bpm,bpmConfidence});
test("ranking favors actual close tempo and supported neighborhood over uncertain or wide adaptations",()=>{
 const rows=[
  candidate("wide","A minor",.95,166,.9),
  candidate("weak","C# major",.2,120,.95),
  candidate("stretch","C major",.9,135,.95),
  candidate("half","A minor",.85,60,.9),
  candidate("close","C major",.85,121,.9),
  candidate("no-analysis",null,null,null,null),
  candidate("wrong-key","C# major",.9,120,.9),
  candidate("self","A minor",.9,120,.9),
 ];
 const ranked=rankCamelotDiscovery({lead,tracks:rows,currentTrackId:"self",chosenCode:null});
 assert.deepEqual(ranked.map(r=>r.id),["close","half","stretch","weak","no-analysis","wide"]);
 assert.equal(ranked[1]!.tempo,"half-double");
 assert.equal(ranked[3]!.harmonic,"tentative");
 assert.equal(ranked[4]!.harmonic,"unknown");
 assert.match(ranked[1]!.tempoLabel,/audition/);
});
test("manual key browsing remains a strict neighborhood, not a claim about the current mix",()=>{
 const ranked=rankCamelotDiscovery({lead,tracks:[
  candidate("relative","A minor",.9,120,.9),
  candidate("chosen","C# major",.9,120,.9),
  candidate("uncertain","C# major",.1,120,.9),
  candidate("missing",null,null,120,.9)],chosenCode:"3B"});
 assert.deepEqual(ranked.map(r=>r.id),["chosen","uncertain"]);
 assert.equal(ranked[0]!.keyLabel,"Chosen key neighborhood");
});
test("mixed or weak lead keys do not hide useful tempo-first discovery",()=>{
 const tracks=[candidate("known","C# major",.9,120,.9),candidate("slow","A minor",.9,65,.9)];
 for(const key of [null,"A minor"]){
  const ranked=rankCamelotDiscovery({lead:{...lead,key,keyConfidence:null},tracks,chosenCode:null});
  assert.equal(ranked[0]!.id,"known");assert.equal(ranked[0]!.harmonic,"unknown");assert.equal(ranked.length,2);
 }
});
test("bad or unconfirmed tempo metadata cannot advertise a match",()=>{
 for(const bpm of [null,NaN,-1,12,999]){
  assert.equal(describeDiscoveryTempo(lead,{...lead,bpm}).tempo,"unknown");
 }
 assert.equal(describeDiscoveryTempo(lead,{...lead,bpmConfidence:.49}).tempo,"unknown");
 assert.equal(describeDiscoveryTempo(lead,{...lead,bpmConfidence:2}).tempo,"unknown");
 assert.equal(describeDiscoveryTempo({...lead,bpm:40},{...lead,bpm:46}).tempo,"adapt");
 assert.match(describeDiscoveryTempo(lead,{...lead,manualTempo:true}).label,/\(set\)/);
});

test("queued stem choices and accepted clocks cannot reuse stale original references",()=>{
 const raw={musicalKey:"A minor",keyConfidence:.9,bpm:120,bpmConfidence:.9};
 const changedBacking=discoverySourceEvidence(raw,{backingChanged:true});
 assert.equal(changedBacking.key,null);assert.equal(changedBacking.bpm,120);
 const changedDrums=discoverySourceEvidence(raw,{backingChanged:true,drumsChanged:true,manualBpm:128});
 assert.equal(changedDrums.key,null);assert.equal(changedDrums.bpm,null);assert.equal(changedDrums.manualTempo,false);
 const kept=discoverySourceEvidence(raw,{keptClock:true});
 assert.equal(kept.key,null);assert.equal(kept.bpm,null);
 const manual=discoverySourceEvidence(raw,{manualBpm:128});
 assert.equal(manual.bpm,128);assert.equal(manual.bpmConfidence,1);assert.equal(manual.manualTempo,true);
});

test("discovery uses the actual selected drum analysis and does not inherit an old bank",()=>{
 const bpm=129.199,grid=Array.from({length:32},(_,i)=>Math.round(i*60000/bpm));
 // Controlled grid geometry using the real CC0 source-pulse report's
 // full-mix and isolated-drum confidence values; not a listening verdict.
 const raw={bpm,bpmConfidence:.464,beatConfidence:1,musicalKey:null,keyConfidence:null,
   isolatedDrumTempo:{bpm,bpmConfidence:.677,beatConfidence:1,beatGridMs:grid,
     stemAssetId:"selected",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),
     analysisEngine:"arena-js-stem-analysis",analysisEngineVersion:"test"}};
 const before=discoverySourceEvidence(raw);
 const current=discoverySourceEvidence(raw,{selectedDrumStemId:"selected"});
 const ref={key:null,bpm:128,bpmConfidence:.9};
 assert.equal(describeDiscoveryTempo(ref,before).tempo,"unknown");
 assert.equal(describeDiscoveryTempo(ref,current).tempo,"close");
 assert.match(describeDiscoveryTempo(ref,current).label,/measured drums/);
 assert.equal(current.bpmConfidence,.677);
 assert.equal(current.tempoSource,"isolated-drums");
 const named=(id:string,e:typeof current)=>({id,title:id,artist:"",...e});
 const ranked=rankCamelotDiscovery({lead:ref,tracks:[named("old bank",before),named("selected bank",current)],chosenCode:null});
 assert.deepEqual(ranked.map(t=>t.id),["selected bank","old bank"]);
 for(const input of [{selectedDrumStemId:"historical"},{selectedDrumStemId:null},{selectedDrumStemId:"selected",drumsChanged:true},{selectedDrumStemId:"selected",keptClock:true}]) {
  assert.equal(describeDiscoveryTempo(ref,discoverySourceEvidence(raw,input)).tempo,"unknown");
 }
 const manual=discoverySourceEvidence(raw,{selectedDrumStemId:"selected",manualBpm:128});
 assert.equal(manual.bpm,128);assert.equal(manual.tempoSource,undefined);
 const conflicting={...raw,isolatedDrumTempo:{...raw.isolatedDrumTempo,bpm:99,beatGridMs:Array.from({length:32},(_,i)=>Math.round(i*60000/99))}};
 assert.equal(describeDiscoveryTempo(ref,discoverySourceEvidence(conflicting,{selectedDrumStemId:"selected"})).tempo,"unknown","materially conflicting source and isolate abstain");
});

test("active key matching reveals modest auditable shifts without calling them native fits",async()=>{
 const {resolveSessionKeyMatch}=await import("./session-key-matching");
 const rows=[candidate("native","A minor",.9,120,.9),candidate("adapt","D major",.9,120,.9),
 candidate("far","F# major",.9,120,.9),candidate("uncertain","D major",.3,120,.9),
 candidate("wide","D major",.9,166,.9),candidate("unknown",null,null,120,.9)];
 const projectKey=(source:string)=>resolveSessionKeyMatch("camelot",lead.key,source);
 const ranked=rankCamelotDiscovery({lead,tracks:rows,chosenCode:null,projectKey});
 assert.equal(ranked[0]!.id,"native");
 const a=ranked.find(r=>r.id==="adapt")!;assert.equal(a.harmonic,"adaptable");assert.equal(a.projectedSemitones,-2);
 assert.equal(a.projectedKey,"C major");assert.match(a.keyLabel,/-2 st → C major · audition/);
 assert.equal(ranked.find(r=>r.id==="uncertain")!.projectedKey,undefined);
 assert.ok(!ranked.some(r=>r.id==="far"));assert.equal(ranked.at(-1)!.id,"wide");
 assert.ok(!rankCamelotDiscovery({lead,tracks:rows,chosenCode:null}).some(r=>r.id==="adapt"));
 const manual=rankCamelotDiscovery({lead,tracks:rows,chosenCode:"8B",projectKey});
 assert.ok(!manual.some(r=>r.id==="adapt"));assert.ok(manual.every(r=>r.projectedKey===undefined));
 const weak=rankCamelotDiscovery({lead:{...lead,keyConfidence:.1},tracks:rows,chosenCode:null,projectKey});
 assert.ok(weak.every(r=>r.projectedKey===undefined));
});

test("tonic matching cannot advertise original relative major as supported when projected mode differs",async()=>{
 const {resolveSessionKeyMatch}=await import("./session-key-matching");
 const rows=[candidate("relative","C major",.9,120,.9),candidate("native","A minor",.9,121,.9),
  candidate("target","B minor",.9,120,.9),candidate("mode-mismatch","A major",.9,120,.9)];
 const ranked=rankCamelotDiscovery({lead,tracks:rows,chosenCode:null,projectKey:key=>resolveSessionKeyMatch("match",lead.key,key)});
 assert.equal(ranked[0]!.id,"native");assert.equal(ranked.find(r=>r.id==="relative")!.harmonic,"tentative");
 assert.match(ranked.find(r=>r.id==="relative")!.keyLabel,/A major · compatibility unverified/);
 assert.equal(ranked.find(r=>r.id==="target")!.harmonic,"adaptable");
 assert.ok(!ranked.some(r=>r.id==="mode-mismatch"));
});

test("every active key-mode projection respects the actual resulting key neighborhood",async()=>{
 const {resolveSessionKeyMatch}=await import("./session-key-matching");
 for(const leadCell of CAMELOT_CELLS)for(const mode of ["camelot","match"] as const){
   const current={...lead,key:leadCell.key};
   const tracks=CAMELOT_CELLS.map(cell=>candidate(cell.code,cell.key,.9,120,.9));
   const neighbors=camelotCompatibleCodes(leadCell.code);
   const rows=rankCamelotDiscovery({lead:current,tracks,chosenCode:null,projectKey:key=>resolveSessionKeyMatch(mode,current.key,key)});
   for(const r of rows){
    const expected=resolveSessionKeyMatch(mode,current.key,r.key);
    assert.equal(r.projectedKey,expected.targetKey);
    assert.equal(r.projectedSemitones,expected.semitones);
    const compatible=neighbors.includes(camelotCodeForKey(expected.targetKey)!);
    if(r.harmonic==="supported")assert.ok(compatible&&expected.semitones===0);
    if(r.harmonic==="adaptable")assert.ok(compatible&&Math.abs(expected.semitones!)>0&&Math.abs(expected.semitones!)<=3);
    if(!neighbors.includes(camelotCodeForKey(r.key)!))assert.equal(r.harmonic,"adaptable");
   }
   const expected=tracks.filter(t=>neighbors.includes(camelotCodeForKey(t.key)!)||(()=>{
    const p=resolveSessionKeyMatch(mode,current.key,t.key);return !!p.semitones&&Math.abs(p.semitones)<=3&&neighbors.includes(camelotCodeForKey(p.targetKey)!);
   })());
   assert.equal(rows.length,expected.length,mode+" "+leadCell.key);
 }
});

test("optional vocal or backing audition focus ranks exact role evidence only within the same musical tier",()=>{
 const coverage=(id:string,status:"substantial"|"sparse"|"mixed",fraction:number)=>({stemAssetId:id,sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),status,fraction});
 const low=coverage("low","sparse",.0876),high=coverage("high","substantial",.8926),raw={musicalKey:"A minor",keyConfidence:.9,bpm:120,bpmConfidence:.9,vocalRoleCoverage:high};
 assert.equal(discoverySourceEvidence(raw,{selectedVocalStemId:"old"}).vocalRole,null);assert.equal(discoverySourceEvidence(raw,{selectedVocalStemId:"high",vocalsChanged:true}).vocalRole,null);
 assert.equal(discoverySourceEvidence(raw,{selectedVocalStemId:"high",keptClock:true}).vocalRole,null);assert.deepEqual(discoverySourceEvidence(raw,{selectedVocalStemId:"high"}).vocalRole,high);
 const rows=[{...candidate("low","A minor",.9,120,.9),vocalRole:low},candidate("unknown","A minor",.9,120,.9),{...candidate("high","A minor",.9,120,.9),vocalRole:high},{...candidate("wide","A minor",.9,166,.9),vocalRole:high},{...candidate("outside","C# major",.9,120,.9),vocalRole:high}];
 assert.deepEqual(rankCamelotDiscovery({lead,tracks:rows,chosenCode:null}).map(r=>r.id),["low","unknown","high","wide"]);
 assert.deepEqual(rankCamelotDiscovery({lead,tracks:rows,chosenCode:null,roleFocus:"vocal"}).map(r=>r.id),["high","unknown","low","wide"]);
 assert.deepEqual(rankCamelotDiscovery({lead,tracks:rows,chosenCode:null,roleFocus:"backing"}).map(r=>r.id),["low","unknown","high","wide"]);
 assert.match(rankCamelotDiscovery({lead,tracks:rows,chosenCode:null,roleFocus:"vocal"})[0]!.vocalRoleLabel??"",/89% of active original/);
});

test("independent confident clock disagreement stays discoverable but is not advertised as a close fit",()=>{
 const mk=(bpm:number)=>({bpm,bpmConfidence:.95,beatConfidence:.95,beatGridMs:Array.from({length:64},(_,i)=>Math.round(i*60000/bpm)),stemAssetId:"exact",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),analysisEngine:"arena-js-stem-analysis",analysisEngineVersion:"test"});
 const raw={musicalKey:"A minor",keyConfidence:.95,bpm:120,bpmConfidence:.90,beatConfidence:.9,isolatedDrumTempo:mk(90)};
 const selected=discoverySourceEvidence(raw,{selectedDrumStemId:"exact"});
 assert.equal(selected.bpm,120); // retain the observed full-mix label, not a guessed replacement tempo
 assert.equal(describeDiscoveryTempo(lead,selected).tempo,"unknown");
 assert.match(describeDiscoveryTempo(lead,selected).label,/120.*90|90.*120/);
 const rows=rankCamelotDiscovery({lead,chosenCode:null,tracks:[{id:"conflict",title:"Conflicting",artist:"",...selected},candidate("close","A minor",.9,121,.9)]});
 assert.deepEqual(rows.map(x=>x.id),["close","conflict"]); // never hide the creative option
 assert.equal(describeDiscoveryTempo(selected,lead).tempo,"unknown");
 const historical=discoverySourceEvidence(raw,{selectedDrumStemId:"old"});
 assert.equal(describeDiscoveryTempo(lead,historical).tempo,"close");
 const manual=discoverySourceEvidence(raw,{selectedDrumStemId:"exact",manualBpm:120});
 assert.equal(describeDiscoveryTempo(lead,manual).tempo,"close");
 assert.match(describeDiscoveryTempo(lead,manual).label,/\(set\)/);
 const invalid=discoverySourceEvidence({...raw,isolatedDrumTempo:{...mk(90),beatGridMs:[0,1000]}},{selectedDrumStemId:"exact"});
 assert.equal(describeDiscoveryTempo(lead,invalid).tempo,"close");
 const sameFamily=discoverySourceEvidence({...raw,bpm:60,isolatedDrumTempo:mk(120)},{selectedDrumStemId:"exact"});
 assert.equal(describeDiscoveryTempo(lead,sameFamily).tempo,"unknown");
 assert.match(describeDiscoveryTempo(lead,sameFamily).label,/half|double|meter/i);
 const weakHalf=discoverySourceEvidence({...raw,bpm:60,bpmConfidence:.3,isolatedDrumTempo:mk(120)},{selectedDrumStemId:"exact"});
 assert.equal(describeDiscoveryTempo(lead,weakHalf).tempo,"close");
 assert.equal(weakHalf.tempoSource,"isolated-drums"); // previously verified resolver remains respected
});


import {completeDiscoveryVocalPitch,expectedDiscoveryVocalPitchFrames,type DiscoveryVocalPitchEvidence} from "./discovery-vocal-pitch";
import {LOCAL_VOCAL_ANALYSIS_ENGINE,LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION} from "../types/vocal-analysis";
test("explicit pitch activity reorders only measured positions with unchanged key/tempo and role tiers",()=>{
 const fixture=(id:string,frames:number,frameCount:number,voicedFrames:number,bpm=120)=>{
  const target={trackId:id,sourceId:id,sourceChecksumSha256:"a".repeat(64),stemAssetId:id+"-V",stemChecksumSha256:"b".repeat(64),separationJobId:id+"-job",frames};
  const e:DiscoveryVocalPitchEvidence={role:"vocals",sourceId:id,sourceChecksumSha256:"a".repeat(64),stemAssetId:target.stemAssetId,stemChecksumSha256:"b".repeat(64),separationJobId:id+"-job",analysisId:id+"-analysis",frames,frameCount,voicedFrames,analysisEngine:LOCAL_VOCAL_ANALYSIS_ENGINE,analysisEngineVersion:LOCAL_VOCAL_ANALYSIS_ENGINE_VERSION};
  return {id,title:id,artist:"",key:"A minor",keyConfidence:.9,bpm,bpmConfidence:.9,vocalPitchTarget:target,vocalPitch:e};
 };
 // Exact full normalized frame counts/voiced counts measured from existing
 // authorized source banks. Key/tempo held fixed deliberately for sort-only test;
 // no claim of actual cross-track musical compatibility.
 const fixtureA=fixture("A",7555072,5722,1946),fixtureB=fixture("B",7402496,5606,3580),fixtureC=fixture("C",10614575,8040,4949),fixtureD=fixture("D",12736512,9647,133);
 const unknown={...fixtureA,id:"unknown",vocalPitch:null};
 const later={...fixtureB,id:"later",bpm:145};
 const rows=[fixtureD,unknown,fixtureA,fixtureB,fixtureC,later];
 const lead={key:"A minor",keyConfidence:.9,bpm:120,bpmConfidence:.9};
 const rank=(direction:"off"|"more"|"less")=>rankCamelotDiscovery({lead,tracks:rows,chosenCode:null,roleFocus:"vocal",vocalPitchDirection:direction});
 assert.deepEqual(rank("off").map(x=>x.id),["D","unknown","A","B","C","later"]);
 assert.deepEqual(rank("more").map(x=>x.id),["B","unknown","C","A","D","later"]);
 assert.deepEqual(rank("less").map(x=>x.id),["D","unknown","A","C","B","later"]);
 assert.match(rank("more")[0]!.vocalPitchLabel??"",/64%/);
 for(const row of [fixtureA,fixtureB,fixtureC,fixtureD])assert.equal(expectedDiscoveryVocalPitchFrames(row.vocalPitch.frames),row.vocalPitch.frameCount);
 const e=fixtureA.vocalPitch;const valid={...e,minIndex:0,maxIndex:e.frameCount-1,validRows:true};
 assert.ok(completeDiscoveryVocalPitch(valid,fixtureA.vocalPitchTarget));
 assert.equal(completeDiscoveryVocalPitch(valid,{...fixtureA.vocalPitchTarget,sourceChecksumSha256:"c".repeat(64)}),null);
 for(const x of [{...valid,maxIndex:1},{...valid,validRows:false},{...valid,frameCount:1},{...valid,analysisEngineVersion:"old"},{...valid,role:"other" as any},{...valid,stemAssetId:"stale"},{...valid,voicedFrames:99999}])assert.equal(completeDiscoveryVocalPitch(x,fixtureA.vocalPitchTarget),null);
});
