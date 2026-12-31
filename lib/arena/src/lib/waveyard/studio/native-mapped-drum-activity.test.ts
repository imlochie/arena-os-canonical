import test from "node:test";
import assert from "node:assert/strict";
import {inspectMappedDrumSourceActivity,mappedDrumSourceActivityNotice} from "./native-drum-role-contrast";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const SR=44100,sha=(c:string)=>c.repeat(64);
const pcm=(sourceId:string,frames:number,level:number):NativeRolePcm=>{
 const p=new Float32Array(frames*2);
 for(let i=0;i<p.length;i+=2){p[i]=level;p[i+1]=-level;}
 return {sourceId,sourceChecksumSha256:sha(sourceId),stemChecksumSha256:sha(sourceId==="a"?"c":"d"),sampleRate:44100,role:"drums",pcm:p};
};
function fixture({ratio=1,entry=0,nSeconds=48,dSeconds=48}={}){
 const n=pcm("a",nSeconds*SR,.08),d=pcm("b",dSeconds*SR,.001);
 const nf=n.pcm.length/2,df=d.pcm.length/2,out=Math.round(df*ratio),duration=Math.max(nf,out+entry);
 const role=(r:NativeRolePlacement["role"]):NativeRolePlacement=>r==="drums"?{
  role:r,native:false,sourceId:"b",sourceChecksumSha256:sha("b"),stemChecksumSha256:sha("d"),preparedSourceFrames:df,preparedOutputFrames:out,durationRatio:ratio,pitchSemitones:0,entryFrame:entry,
  passes:[{timelineStartFrame:entry,durationFrames:out,sourceOffsetFrame:0,sourceDurationFrames:df,tempoMap:{points:[{sourceMs:0,outputMs:0},{sourceMs:df/88.2,outputMs:out/88.2},{sourceMs:df/44.1,outputMs:out/44.1}],baselineFit:{matchedBeats:0,comparedBeats:1,meanErrorMs:0},correctedFit:{matchedBeats:0,comparedBeats:1,meanErrorMs:0},entryShiftMs:0,maximumRateDeviationPercent:0}}]
 }:{role:r,native:true,sourceId:"a",sourceChecksumSha256:sha("a"),stemChecksumSha256:sha("c"),preparedSourceFrames:nf,preparedOutputFrames:nf,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:nf,sourceOffsetFrame:0,sourceDurationFrames:nf,tempoMap:null}]};
 const plan:NativeRoleClockPlan={leadSourceId:"a",durationFrames:duration,masterBpm:120,roles:[role("vocals"),role("drums"),role("bass"),role("other")]};
 return {plan,n,d,inspect:()=>inspectMappedDrumSourceActivity(plan,n,d,sha("c"))};
}
const fill=(p:NativeRolePcm,a:number,b:number,x:number)=>p.pcm.fill(x,a*SR*2,b*SR*2);
test("sustained source contrast is stereo power, exactly 12 seconds or longer, and protects audible short events",()=>{
 const f=fixture();fill(f.d,0,8,.08);fill(f.d,24,48,.08);fill(f.d,12,12.02,.04);
 const result=f.inspect();assert(result);assert.equal(result.windows,12);assert.equal(result.runs.length,1);
 const r=result.runs[0]!;assert.deepEqual([r.startFrame/SR,r.endFrame/SR,r.windows],[8,24,4]);assert(r.contrastDb[0]>12);assert(r.protectedSourceBlocks>0);
 const notice=mappedDrumSourceActivityNotice(result)!;assert.match(notice,/8–24s/);assert.match(notice,/not a listening, silence or compatibility verdict/);assert.match(notice,/selected roles stay unchanged/);
});
test("dense donor, quiet native and disconnected two-window runs make no notice",()=>{
 const f=fixture();assert.equal(mappedDrumSourceActivityNotice(f.inspect()!),null);fill(f.d,0,48,.08);assert.equal(mappedDrumSourceActivityNotice(f.inspect()!),null);
 fill(f.d,0,8,.001);fill(f.d,12,20,.001);assert.equal(mappedDrumSourceActivityNotice(f.inspect()!),null);
 fill(f.n,0,48,.001);fill(f.d,0,48,0);assert.equal(mappedDrumSourceActivityNotice(f.inspect()!),null);
});
test("uniform nonunity donor, unequal lengths, nonaligned entry and complete overlap only",()=>{
 const f=fixture({ratio:1.25,entry:SR*3,nSeconds:48,dSeconds:52});fill(f.d,0,4,.08);
 const result=f.inspect()!;assert(result);assert.equal(result.windows,11);assert.deepEqual([result.runs[0]!.startFrame/SR,result.runs[0]!.endFrame/SR],[8,48]);
});
test("identity and unsupported geometry fail closed",()=>{
 const f=fixture();const d=f.plan.roles[1]!;assert.equal(inspectMappedDrumSourceActivity(f.plan,f.n,f.d,sha("e")),null);
 f.d.stemChecksumSha256=sha("e");assert.equal(f.inspect(),null);f.d.stemChecksumSha256=sha("d");
 d.pitchSemitones=1;assert.equal(f.inspect(),null);d.pitchSemitones=0;
 d.warpPoints=[];assert.equal(f.inspect(),null);delete d.warpPoints;
 d.passes[0]!.tempoMap!.points[1]!.outputMs+=20;assert.equal(f.inspect(),null);d.passes[0]!.tempoMap!.points[1]!.outputMs-=20;
 d.passes[0]!.durationFrames--;assert.equal(f.inspect(),null);d.passes[0]!.durationFrames++;
 f.plan.nativeDrumLeadIn={version:"native-rhythm-intro-v1",lanes:[]};assert.equal(f.inspect(),null);delete f.plan.nativeDrumLeadIn;
 f.plan.roles[2]!.native=false;assert.equal(f.inspect(),null);
});

test("source and stem aliases and out-of-scope uniform ratios are unverified",()=>{
 const f=fixture(),d=f.plan.roles[1]!;
 f.d.sourceChecksumSha256=d.sourceChecksumSha256=f.n.sourceChecksumSha256;assert.equal(f.inspect(),null);
 f.d.sourceChecksumSha256=d.sourceChecksumSha256=sha("b");
 f.d.stemChecksumSha256=d.stemChecksumSha256=f.n.stemChecksumSha256;assert.equal(f.inspect(),null);
 for(const ratio of [.74,1.34])assert.equal(fixture({ratio}).inspect(),null);
});
