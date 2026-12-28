import assert from "node:assert/strict";
import test from "node:test";
import {inspectTimeStretchChoices,timeStretch} from "../../lib/arena/src/lib/waveyard/elastic";
import {planSharedUniformStretch,replaySharedUniformStretch,type SourceRole} from "./shared-stretch";
const sr=16000;
function controls(){
 const drums=new Float32Array(sr*3*2),bass=new Float32Array(drums.length),other=new Float32Array(drums.length);
 // Nonmusical sine packets with different phases/frequencies, same onset
 // clock. Shared choices should avoid independent sample-clock disagreement.
 for(let i=0;i<sr*3;i++){
  const t=i/sr,step=t%.37,env=step<.18?Math.min(1,step/.004,(.18-step)/.01):0;
  drums[i*2]=drums[i*2+1]=.4*env*Math.exp(-step*80)*Math.sin(2*Math.PI*1300*t);
  bass[i*2]=bass[i*2+1]=.3*env*Math.sin(2*Math.PI*41*t);
  other[i*2]=.2*env*Math.sin(2*Math.PI*433*t);other[i*2+1]=-.15*env*Math.sin(2*Math.PI*433*t);
 }
 return [{role:"drums",bankId:"same bank",pcm:drums},{role:"bass",bankId:"same bank",pcm:bass},{role:"other",bankId:"same bank",pcm:other}] as SourceRole[];
}
const cmp=(a:Float32Array,b:Float32Array)=>assert.deepEqual(Buffer.from(a.buffer,a.byteOffset,a.byteLength),Buffer.from(b.buffer,b.byteOffset,b.byteLength));
test("shared replay exactly reproduces actual guide on both stretch signs",()=>{
 const lanes=controls();
 for(const ratio of [.94,1.06])for(const l of lanes){
  const p=planSharedUniformStretch(lanes,l.role,ratio,sr);assert(p);
  const pcm=replaySharedUniformStretch(l,p);assert(pcm);
  cmp(pcm,timeStretch(l.pcm,ratio,sr));assert.equal(pcm.length,Math.round(l.pcm.length/2*ratio)*2);
 }
});
test("shared choices apply a single linear time operator across all roles",()=>{
 const lanes=controls(),plan=planSharedUniformStretch(lanes,"drums",1.06,sr);assert(plan);
 const rendered=lanes.map(l=>replaySharedUniformStretch(l,plan)!);
 const summed=new Float32Array(lanes[0].pcm.length);for(let i=0;i<summed.length;i++)summed[i]=lanes.reduce((a,l)=>a+l.pcm[i]!,0);
 const common=replaySharedUniformStretch({role:"other",bankId:"same bank",pcm:summed},plan)!;
 let maxErr=0;for(let i=0;i<common.length;i++)maxErr=Math.max(maxErr,Math.abs(common[i]-rendered.reduce((a,l)=>a+l[i]!,0)));
 assert(maxErr<2e-7);
 const traces=lanes.map(l=>inspectTimeStretchChoices(l.pcm,1.06,sr).choices);
 const differences=traces[0].map((c,i)=>Math.max(...traces.map(x=>x[i].inputFrame))-Math.min(...traces.map(x=>x[i].inputFrame)));
 assert(Math.max(...differences)>sr*.015);
 // Same-source different role samples never need manual summed playback.
});
test("identity exact; other source or invalid geometry cannot replay",()=>{
 const lanes=controls(),p=planSharedUniformStretch(lanes,"drums",1,sr);assert(p);
 for(const l of lanes)cmp(replaySharedUniformStretch(l,p)!,l.pcm);
 assert.equal(planSharedUniformStretch([{...lanes[0],bankId:"another"},...lanes.slice(1)],"drums",1.06,sr),null);
 assert.equal(replaySharedUniformStretch({...lanes[0],bankId:"another"},p),null);
 const q=planSharedUniformStretch(lanes,"drums",1.06,sr)!;q.choices[2].inputFrame+=sr;assert.equal(replaySharedUniformStretch(lanes[0],q),null);
});
test("quiet guide and duplicate role refuse",()=>{
 const lanes=controls();lanes[0].pcm.fill(0);
 assert.equal(planSharedUniformStretch(lanes,"drums",1.06,sr),null);
 assert.equal(planSharedUniformStretch([lanes[1],lanes[1]],"bass",1.06,sr),null);
});
import {consensusPlan} from "./consensus-stretch";
test("consensus shares one valid clock across all roles and reports evidence conflicts",()=>{
 const lanes=controls(),r=consensusPlan(lanes,1.06,sr);assert(r);
 assert(r.activeBassHops>0);assert(r.conflictedTransients>=0);
 for(const l of lanes){const out=replaySharedUniformStretch(l,r.plan);assert(out);assert.equal(out.length,r.plan.outputFrames*2);}
});
import {compareGroupQuality,type RoleEvidence} from "./compare-group-quality";
test("coherence is insufficient: level, pitch, attack and weak evidence veto",()=>{
 const source:RoleEvidence[]=["drums","bass","other"].map(role=>({role,metrics:{activeWindows:100,p90AbsDb:.4,lostOver3dB:0,over3dB:0},tonal:role==="bass"?{tonalSourceWindows:40,p10SpectralCosine:.99,stronglyChangedWindows:0}:null,attacks:{attempted:100,matched:90,p90AbsMs:10,over20ms:2}}));
 assert.equal(compareGroupQuality(source,structuredClone(source)).eligibleForListeningTrial,true);
 for(const change of ["pitch","level","coverage","timing","weak"]){
  const x=structuredClone(source);
  if(change==="pitch")x[1].tonal!.p10SpectralCosine=.8;
  if(change==="level")x[0].metrics.lostOver3dB=4;
  if(change==="coverage")x[2].attacks.matched=50;
  if(change==="timing")x[0].attacks.p90AbsMs=30;
  if(change==="weak")x[2].attacks.attempted=5;
  assert.equal(compareGroupQuality(source,x).eligibleForListeningTrial,false,change);
 }
});
