import assert from "node:assert/strict";
import test from "node:test";
import {boundDiscoveryDrumTexture,completeDiscoveryDrumBank,describeDiscoveryDrumTexture,discoveryDrumTextureDistance,discoveryDrumTextureFromMetadata,type DiscoveryDrumTextureEvidence} from "./discovery-drum-texture";
import {discoverySourceEvidence,rankCamelotDiscovery} from "./camelot-wheel";
const band=(rate:number,rmsDb:number,activeFraction=.15)=>({eventsPerSecond:rate,rmsDb,peakDb:rmsDb+12,activeFraction});
const profile=(id:string,low=1.5,body=1.2,high=1.4,delta=0):DiscoveryDrumTextureEvidence=>{
 const full={low:band(low,-18+delta),body:band(body,-28+delta),high:band(high,-34+delta)};
 return {version:"selected-drums-texture-v1",role:"drums",stemAssetId:id,sourceId:"source-"+id,sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),separationJobId:"job-"+id,engine:"mdx",bankModel:"stems_4",model:"kuielab_b_drums",modelVersion:"fixture",sampleRate:44100,channels:2,frames:60*44100,full,quarters:Array.from({length:4},()=>structuredClone(full))};
};
const e=profile("drums");
const metadata=JSON.stringify({sourceChecksumSha256:e.sourceChecksumSha256,engine:e.engine,model:e.bankModel,outputCount:4,stems:["vocals","bass","drums","other"],drumTextureProfile:e});
const input={metadata,sourceId:e.sourceId,sourceChecksumSha256:e.sourceChecksumSha256,stemAssetId:e.stemAssetId,stemChecksumSha256:e.stemChecksumSha256,separationJobId:e.separationJobId,engine:e.engine,bankModel:e.bankModel,model:e.model,modelVersion:e.modelVersion,fileSizeBytes:44+e.frames*4,durationSeconds:60,sampleRate:44100,channels:2,format:"wav",codec:"pcm_s16le"};
test("drum texture receipt binds canonical selected source, exact job, engine, model and PCM geometry",()=>{
 assert.deepEqual(discoveryDrumTextureFromMetadata(input),e);
 for(const patch of [{sourceId:"old"},{separationJobId:"old"},{modelVersion:"old"},{stemChecksumSha256:"c".repeat(64)},{sourceChecksumSha256:"c".repeat(64)},{bankModel:"deep_4s"},{fileSizeBytes:input.fileSizeBytes+4},{sampleRate:48000},{channels:1},{format:"mp3"}])
  assert.equal(discoveryDrumTextureFromMetadata({...input,...patch}),null);
 assert.equal(discoveryDrumTextureFromMetadata({...input,metadata:JSON.stringify({...JSON.parse(metadata),stems:["drums"],outputCount:1})}),null);
 assert.equal(boundDiscoveryDrumTexture(e,"stale"),null);
 assert.equal(boundDiscoveryDrumTexture(e,"drums",{sourceId:"stale"}),null);
 assert.equal(boundDiscoveryDrumTexture(e,"drums",{frames:e.frames-1}),null);
 assert.deepEqual(boundDiscoveryDrumTexture(e,"drums"),e);
 const roles=["vocals","drums","bass","other"].map(stemType=>({stemType,engine:"mdx"}));
 assert(completeDiscoveryDrumBank(roles));
 assert(!completeDiscoveryDrumBank(roles.slice(0,3)));
 assert(!completeDiscoveryDrumBank([...roles,{stemType:"guitar",engine:"demucs"}]));
});
test("texture contrast is relative and ignores silent low-evidence bands",()=>{
 const near=profile("near",1.4,1.2,1.5,5),gainOnly=profile("gain-only",1.5,1.2,1.4,5),contrast=profile("contrast",.4,1.2,1.4);
 assert.equal(describeDiscoveryDrumTexture(e,near).relation,"closer","uniform gain is not a texture improvement");
 assert.equal(discoveryDrumTextureDistance(e,gainOnly),0,"uniform gain leaves relative texture unchanged");
  assert.ok(discoveryDrumTextureDistance(e,contrast)!>0);
 assert.equal(describeDiscoveryDrumTexture(e,contrast).relation,"contrasting");
 const sparse=profile("sparse");sparse.full.low={...sparse.full.low,peakDb:-60,rmsDb:-80};
 assert.equal(describeDiscoveryDrumTexture(e,sparse).relation,"unknown");
 const uncertain=profile("unstable");uncertain.quarters[1]!.body={...uncertain.quarters[1]!.body,peakDb:-65};uncertain.quarters[2]!.body={...uncertain.quarters[2]!.body,peakDb:-65};
 assert.equal(describeDiscoveryDrumTexture(e,uncertain).relation,"unknown");
 assert.equal(describeDiscoveryDrumTexture(null,near).relation,"unknown");
});
test("continuous distance distinguishes quarter texture even when whole-track averages match",()=>{
 const lead=profile("lead"),sameAverage=profile("same-average"),changedQuarter=profile("changed-quarter");
 const vary=(target:DiscoveryDrumTextureEvidence,quarter:number,rate:number)=>{
  target.quarters[quarter]!.low={...target.quarters[quarter]!.low,eventsPerSecond:rate};
 };
 vary(lead,0,2.4);vary(lead,1,.6);
 vary(sameAverage,0,2.4);vary(sameAverage,1,.6);
 vary(changedQuarter,0,.6);vary(changedQuarter,1,2.4);
 assert.deepEqual(sameAverage.full,changedQuarter.full);
 assert.notEqual(discoveryDrumTextureDistance(lead,sameAverage),discoveryDrumTextureDistance(lead,changedQuarter));
 assert.equal(discoveryDrumTextureDistance(null,sameAverage),null);
});
test("continuous distance breaks old broad-category ties without changing musical tiers",()=>{
 const nearer=profile("nearer-but-contrasting",.95,1.2,1.4),farther=profile("farther",.4,1.2,1.4);
 assert.equal(describeDiscoveryDrumTexture(e,nearer).relation,"contrasting");
 assert.equal(describeDiscoveryDrumTexture(e,farther).relation,"contrasting");
 const rows=[farther,nearer].map((drumTexture,id)=>({id:String(id),title:String(id),artist:"",key:"A minor",keyConfidence:.9,bpm:120,bpmConfidence:.9,drumTexture}));
 const legacyOrder=[...rows].sort((a,b)=>{
  const x=describeDiscoveryDrumTexture(e,a.drumTexture).relation,y=describeDiscoveryDrumTexture(e,b.drumTexture).relation;
  return x===y?0:x==="closer"?-1:1;
 }).map(x=>x.drumTexture.stemAssetId);
 const current=rankCamelotDiscovery({lead:{key:"A minor",keyConfidence:.9,bpm:120,bpmConfidence:.9,drumTexture:e},tracks:rows,chosenCode:null,roleFocus:"drums"});
 assert.deepEqual(legacyOrder,["farther","nearer-but-contrasting"]);
 assert.deepEqual(current.map(x=>x.drumTexture.stemAssetId),["nearer-but-contrasting","farther"]);
 assert.deepEqual(current.map(x=>x.tempo),["close","close"]);
 assert.deepEqual(current.map(x=>x.harmonic),["supported","supported"]);
});
test("explicit drum focus ranks closer measured source texture inside existing musical tier; unknown active bank leaves order unchanged",()=>{
 const raw={musicalKey:"A minor",keyConfidence:.9,bpm:120,bpmConfidence:.9,drumTextureProfile:e};
 assert.deepEqual(discoverySourceEvidence(raw,{selectedDrumStemId:"drums"}).drumTexture,e);
 for(const patch of [{selectedDrumStemId:"historical"},{selectedDrumStemId:"drums",drumsChanged:true},{selectedDrumStemId:"drums",keptClock:true}])
  assert.equal(discoverySourceEvidence(raw,patch).drumTexture,null);
 const lead={key:"A minor",keyConfidence:.9,bpm:120,bpmConfidence:.9,drumTexture:e};
 const candidate=(id:string,bpm=120,drumTexture:DiscoveryDrumTextureEvidence|null=null,key="A minor")=>({id,title:id,artist:"",key,keyConfidence:.9,bpm,bpmConfidence:.9,drumTexture});
 const rows=[candidate("contrast",120,profile("contrast",.4,1.2,1.4)),candidate("unknown"),candidate("near",120,profile("near",1.4,1.2,1.5)),candidate("faster",142,profile("fast")),candidate("outside",120,e,"C# major")];
 assert.deepEqual(rankCamelotDiscovery({lead,tracks:rows,chosenCode:null}).map(r=>r.id),["contrast","unknown","near","faster"]);
 const focused=rankCamelotDiscovery({lead,tracks:rows,chosenCode:null,roleFocus:"drums"});
  assert.deepEqual(focused.map(r=>r.id),["near","contrast","unknown","faster"]);
 assert.deepEqual(focused.slice(0,3).map(r=>r.drumTextureRelation),["closer","contrasting","unknown"]);
 assert.match(focused[0]!.drumTextureLabel??"",/events\/s.*relative to strongest band/);
 assert.deepEqual(rankCamelotDiscovery({lead:{...lead,drumTexture:null},tracks:rows,chosenCode:null,roleFocus:"drums"}).map(r=>r.id),["contrast","unknown","near","faster"]);
  const contrast=rankCamelotDiscovery({lead,tracks:rows,chosenCode:null,roleFocus:"drums",drumTextureDirection:"contrast"});
  assert.deepEqual(contrast.map(r=>r.id),["contrast","near","unknown","faster"]);
  const none=rankCamelotDiscovery({lead,tracks:rows,chosenCode:null,roleFocus:"drums",drumTextureDirection:"none"});
  assert.deepEqual(none.map(r=>r.id),["contrast","unknown","near","faster"]);
});

test("default contextual ordering changes with exact selected drum source, never changes compatibility tiers",()=>{
 const a=profile("lead-a",1.5,1.2,1.4),b=profile("lead-b",.4,1.2,1.4);
 const lead={key:"A minor",keyConfidence:.9,bpm:120,bpmConfidence:.9,drumTexture:a};
 const candidate=(id:string,drumTexture:DiscoveryDrumTextureEvidence|null,bpm=120,key="A minor",contextualDrumTextureEligible:boolean|undefined=true)=>({id,title:id,artist:"",key,keyConfidence:.9,bpm,bpmConfidence:.9,drumTexture,contextualDrumTextureEligible});
 const aNear=profile("a-near",1.4,1.2,1.5),bNear=profile("b-near",.42,1.2,1.4);
 const broken={...aNear,stemChecksumSha256:"invalid"};
 const stale=boundDiscoveryDrumTexture(aNear,"not-current",{sourceId:aNear.sourceId});
 const wrongSource=boundDiscoveryDrumTexture(aNear,aNear.stemAssetId,{sourceId:"not-source"});
 const rows=[candidate("unknown",null),candidate("b",bNear),candidate("invalid",broken),candidate("stale",stale),candidate("wrong-source",wrongSource),candidate("partial-identity",aNear,120,"A minor",false),{...candidate("unconfirmed-identity",aNear),contextualDrumTextureEligible:undefined},candidate("a",aNear),candidate("different-tier",aNear,150),candidate("outside",aNear,120,"C# major")];
 const args:{lead:typeof lead&{manualTempo?:boolean};tracks:typeof rows;chosenCode:string|null;contextualDrumTexture:boolean;roleFocus?:"any"|"drums"|"vocal"|"backing"}={lead,tracks:rows,chosenCode:null,contextualDrumTexture:true};
 const rank=(patch:Partial<typeof args>={})=>rankCamelotDiscovery({...args,...patch});
 const base=rankCamelotDiscovery({lead,tracks:rows,chosenCode:null});
 const fixedOrder=base.map(r=>r.id);
 const rankedA=rank(),rankedB=rank({...args,lead:{...lead,drumTexture:b}});
  assert.deepEqual(rankedA.map(r=>r.id),["a","b","unknown","invalid","stale","wrong-source","partial-identity","unconfirmed-identity","different-tier"]);
  assert.deepEqual(rankedB.map(r=>r.id),["b","a","unknown","invalid","stale","wrong-source","partial-identity","unconfirmed-identity","different-tier"]);
 for(const result of [rankedA,rankedB]){
  assert.deepEqual([...result.map(r=>r.id)].sort(),[...fixedOrder].sort());
  for(const row of result){const original=base.find(r=>r.id===row.id)!;assert.equal(row.tempo,original.tempo);assert.equal(row.harmonic,original.harmonic);assert.equal(row.keyLabel,original.keyLabel);assert.equal(row.tempoLabel,original.tempoLabel);}
 }
  assert.match(rankedA[0]!.contextualTextureLabel??"",/distance .*lower is closer/);
  assert.ok(rankedA.find(r=>r.id==="b")!.contextualTextureDistance!>rankedA[0]!.contextualTextureDistance!);
 assert.equal(rankedA.find(r=>r.id==="unknown")!.contextualTextureLabel,undefined);
 assert.equal(rankedA.find(r=>r.id==="invalid")!.contextualTextureLabel,undefined);
 assert.equal(rankedA.find(r=>r.id==="partial-identity")!.contextualTextureLabel,undefined);
 assert.equal(rankedA.find(r=>r.id==="unconfirmed-identity")!.contextualTextureLabel,undefined);
 const matchOnly=(result:ReturnType<typeof rank>)=>result.map(r=>r.id);
 assert.deepEqual(matchOnly(rank({contextualDrumTexture:false})),fixedOrder);
 assert.deepEqual(matchOnly(rank({lead:{...lead,drumTexture:{...a,stemChecksumSha256:"bad"}}})),fixedOrder);
 assert.deepEqual(matchOnly(rank({lead:{...lead,manualTempo:true}})),fixedOrder);
 assert.deepEqual(matchOnly(rank({roleFocus:"vocal"})),fixedOrder);
 assert.deepEqual(matchOnly(rank({roleFocus:"backing"})),fixedOrder);
 assert.deepEqual(matchOnly(rank({roleFocus:"drums"})),rankCamelotDiscovery({lead,tracks:rows,chosenCode:null,roleFocus:"drums"}).map(r=>r.id));
 assert.deepEqual(matchOnly(rank({chosenCode:"8A"})),rankCamelotDiscovery({lead,tracks:rows,chosenCode:"8A"}).map(r=>r.id));
});
