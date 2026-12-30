import test from "node:test";
import assert from "node:assert/strict";
import {repeatedDrumPlacement,validateNativeRepeatedDrumPocket,repeatedDrumQuietEdges,type RepeatedDrumPocketProof} from "./native-repeated-drum-pocket-geometry";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
const total=44100*120,source=44100*100,sha=(x:string)=>x.repeat(64);
function fixture(){
 const lead={sourceId:"lead",sourceChecksumSha256:sha("a"),drumChecksumSha256:sha("b"),frames:total,selectedBpm:120,rawDoubleBpm:240,drumDoubleBpm:240,rawBands:[240,240],drumBands:[240]};
 const donor={sourceId:"donor",sourceChecksumSha256:sha("c"),drumChecksumSha256:sha("d"),frames:source,selectedBpm:95.7,rawDoubleBpm:192,drumDoubleBpm:192,rawBands:[192,192],drumBands:[192]};
 const native=(role:"bass"|"other"|"vocals"):NativeRolePlacement=>({role,sourceId:"lead",sourceChecksumSha256:lead.sourceChecksumSha256,stemChecksumSha256:sha("e"),preparedSourceFrames:total,preparedOutputFrames:total,native:true,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:total,sourceOffsetFrame:0,sourceDurationFrames:total,tempoMap:null}]});
 const d:NativeRolePlacement={role:"drums",sourceId:"donor",sourceChecksumSha256:donor.sourceChecksumSha256,stemChecksumSha256:donor.drumChecksumSha256,preparedSourceFrames:source,preparedOutputFrames:Math.round(source*.8),native:false,durationRatio:.8,pitchSemitones:0,entryFrame:0,passes:[]};
 const entryFrame=8820,gapFrames=4410,placement=repeatedDrumPlacement(d,total,.8,entryFrame,gapFrames)!;
 const phase=(a:number,b:number,rep=false)=>({train:a,heldout:b,trainWindows:rep?4:10,heldoutWindows:rep?3:9});
 const proof:RepeatedDrumPocketProof={version:"repeated-drum-pocket-v1",lead,donor,previousRatio:.7975,ratio:.8,entryFrame,gapFrames,transfer:{matched:20,heldout:10,beforeMedianMs:50,afterMedianMs:10,beforeP90Ms:100,afterP90Ms:15,beforeCorrelation:.5,afterCorrelation:.7},sourceFirst:phase(.55,.5),sourceRepeat:phase(.4,.4,true),beforeFirst:phase(.05,.08),beforeRepeat:phase(.1,.1,true),afterFirst:phase(.65,.6),afterRepeat:phase(.45,.4,true)};
 const plan:NativeRoleClockPlan&{nativeRepeatedDrumPocket:RepeatedDrumPocketProof}={leadSourceId:"lead",masterBpm:120,durationFrames:total,roles:[native("vocals"),placement,native("bass"),native("other")],nativeRepeatedDrumPocket:proof};
 return plan;
}
test("constant donor keeps an entire first drum performance and one exact repeating prefix",()=>{
 const p=fixture();assert.ok(validateNativeRepeatedDrumPocket(p));const d=p.roles[1]!;
 assert.equal(d.passes[0]!.sourceDurationFrames,source);assert.equal(d.passes[1]!.timelineStartFrame,d.entryFrame+d.preparedOutputFrames+d.restartGapFrames!);
 assert.equal(d.passes[1]!.timelineStartFrame+d.passes[1]!.durationFrames,total);
});
test("rejects unbound timing, unsupported witness, and weak actual repeat evidence",()=>{
 const p=fixture();assert.ok(!validateNativeRepeatedDrumPocket({...p,nativeRepeatedDrumPocket:{...p.nativeRepeatedDrumPocket,lead:{...p.nativeRepeatedDrumPocket.lead,rawBands:[240]}}} as typeof p));
 assert.ok(!validateNativeRepeatedDrumPocket({...p,nativeRepeatedDrumPocket:{...p.nativeRepeatedDrumPocket,afterRepeat:{...p.nativeRepeatedDrumPocket.afterRepeat,heldout:.18}}} as typeof p));
 assert.ok(!validateNativeRepeatedDrumPocket({...p,roles:p.roles.map(r=>r.role==="drums"?{...r,restartGapFrames:r.restartGapFrames!+1}:r)}));
 const {nativeRepeatedDrumPocket:_,...without}=p;assert.ok(!validateNativeRepeatedDrumPocket(without));
});
test("restart cannot hide non-quiet donor audio",()=>{
 const x=new Float32Array(44100*2);assert.ok(repeatedDrumQuietEdges(x));x[x.length-200]=.6;assert.ok(!repeatedDrumQuietEdges(x));x[x.length-200]=0;x[3]=.6;assert.ok(!repeatedDrumQuietEdges(x));
});
