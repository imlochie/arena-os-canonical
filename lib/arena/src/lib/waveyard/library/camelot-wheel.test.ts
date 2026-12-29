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
