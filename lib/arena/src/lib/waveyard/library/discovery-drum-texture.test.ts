import assert from "node:assert/strict";
import test from "node:test";
import {boundDiscoveryDrumTexture,completeDiscoveryDrumBank,describeDiscoveryDrumTexture,discoveryDrumTextureFromMetadata,type DiscoveryDrumTextureEvidence} from "./discovery-drum-texture";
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
 const near=profile("near",1.4,1.2,1.5,5),contrast=profile("contrast",.4,1.2,1.4);
 assert.equal(describeDiscoveryDrumTexture(e,near).relation,"closer","uniform gain is not a texture improvement");
 assert.equal(describeDiscoveryDrumTexture(e,contrast).relation,"contrasting");
 const sparse=profile("sparse");sparse.full.low={...sparse.full.low,peakDb:-60,rmsDb:-80};
 assert.equal(describeDiscoveryDrumTexture(e,sparse).relation,"unknown");
 const uncertain=profile("unstable");uncertain.quarters[1]!.body={...uncertain.quarters[1]!.body,peakDb:-65};uncertain.quarters[2]!.body={...uncertain.quarters[2]!.body,peakDb:-65};
 assert.equal(describeDiscoveryDrumTexture(e,uncertain).relation,"unknown");
 assert.equal(describeDiscoveryDrumTexture(null,near).relation,"unknown");
});
test("drum focus alone ranks closer measured source texture inside existing musical tier; unknown active bank leaves order unchanged",()=>{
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
});
