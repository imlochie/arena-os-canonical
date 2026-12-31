import test from "node:test";import assert from "node:assert/strict";
import {donorClipTempoMap,createPersistedClipTempoMap,parseSavedClipTimingMaps} from "./local-tempo-map";
import {chooseStructuralVocalOutro,verifyStructuralVocalOutroAudio,verifyStructuralVocalOutroBacking} from "./native-structural-vocal-outro";
import {validateStructuralVocalOutro,structuralVocalOutroGeometry,structuralVocalOutroBackingGain} from "./native-structural-vocal-outro-geometry";
import {renderNativeRoleTrack} from "./native-lead-role-render";
import type {NativeRoleClockPlan,NativeRolePlacement} from "./native-lead-role-clock";
import type {NativeRolePcm} from "./native-lead-role-render";
const SR=44100,S=45*SR,cut=30*SR,F=S+cut;
const pass=(at:number,n:number)=>({timelineStartFrame:at,durationFrames:n,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:donorClipTempoMap(n/44.1,n/44.1,1)});
const voice:NativeRolePlacement={role:"vocals",native:false,sourceId:"voice",sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:"b".repeat(64),preparedSourceFrames:S,preparedOutputFrames:S,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[pass(0,S),pass(S,cut)]};
const bed:NativeRolePlacement[]=(["drums","bass","other"] as const).map((role,i)=>({role,native:true,sourceId:"lead",sourceChecksumSha256:"c".repeat(64),stemChecksumSha256:String(i+1).repeat(64),preparedSourceFrames:F,preparedOutputFrames:F,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:F,sourceOffsetFrame:0,sourceDurationFrames:F,tempoMap:null}]}));
const plan:NativeRoleClockPlan={leadSourceId:"lead",durationFrames:F,masterBpm:120,roles:[voice,...bed]};
const selected:NativeRolePcm[]=plan.roles.map(r=>{const pcm=new Float32Array(r.preparedSourceFrames*2);for(let i=0;i<pcm.length/2;i++){const x=r.role==="vocals"?i>=15*SR&&i<=16*SR?0:.35*Math.sin(i/30):.09*Math.sin(i/17);pcm[i*2]=pcm[i*2+1]=x;}return {role:r.role,sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,sampleRate:SR,pcm};});
test("structural partial outro validates actual quiet boundary, active bed, intact first pass and exact crop",()=>{
 assert.equal(structuralVocalOutroGeometry({...plan,durationFrames:301*SR}),null);
 const x=chooseStructuralVocalOutro(plan,selected);assert(x);const p=x.proof,v=x.plan.roles[0]!;
 assert.equal(p.version,"structural-vocal-outro-v1");assert.equal(p.backingGain,undefined);
 // The source-relative local veto can reject an otherwise exact quiet
 // candidate; allowing it is NOT a new acoustic witness.
 let vetoed=0;
 assert.equal(chooseStructuralVocalOutro(plan,selected,()=>{vetoed++;return false;}),null);
 assert.ok(vetoed>0);
 assert(validateStructuralVocalOutro(x.plan));assert(p.tailFrames>=8*SR&&p.tailFrames<=60*SR);assert.equal(p.oldPreparedCutFrame,cut);
 assert.deepEqual(v.passes[0],voice.passes[0]);assert.deepEqual(x.plan.roles.slice(1),bed);
 assert(verifyStructuralVocalOutroBacking(x.plan,selected));
 assert(verifyStructuralVocalOutroAudio(v,F,selected[0]!.pcm,selected[0]!.pcm,p));
 const before=renderNativeRoleTrack(voice,selected[0]!,F),after=renderNativeRoleTrack(v,selected[0]!,F);
 const prefix=(v.passes[1]!.timelineStartFrame+v.passes[1]!.durationFrames-354)*2;
 assert.equal(Buffer.compare(Buffer.from(before.buffer,0,prefix*4),Buffer.from(after.buffer,0,prefix*4)),0);
 assert(after.subarray((F-p.tailFrames)*2).every(z=>z===0));
 const invalid={...x.plan,nativeStructuralVocalOutro:{...p,activeBackingFrames:0}};assert.equal(validateStructuralVocalOutro(invalid),false);
 assert.equal(validateStructuralVocalOutro({...x.plan,roles:[v,{...bed[0]!,native:false},...bed.slice(1)]}),false);
 const quiet=selected.map(r=>r.role==="drums"?{...r,pcm:new Float32Array(r.pcm.length)}:r);
 assert.equal(verifyStructuralVocalOutroBacking(x.plan,quiet),false);
 assert.equal(chooseStructuralVocalOutro(plan,quiet),null);
 const wrong=selected.map(r=>r.role==="vocals"?{...r,stemChecksumSha256:"d".repeat(64)}:r);
 assert.equal(chooseStructuralVocalOutro(plan,wrong),null);
 const alreadySafe=selected[0]!.pcm.slice();alreadySafe.fill(0,(cut-4410)*2,(cut+4410)*2);
 assert.equal(chooseStructuralVocalOutro(plan,[{...selected[0]!,pcm:alreadySafe},...selected.slice(1)]),null);
 const hash="e".repeat(64),maps=x.plan.roles.flatMap((r,i)=>r.passes.map((pass,j)=>{const id="clip-"+i+"-"+j;
   const mark=createPersistedClipTempoMap({clipId:id,remixTrackId:"track-"+i,stemAssetId:"stem-"+i,sourceAssetId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,timelineStartMs:Math.round(pass.timelineStartFrame/44.1),durationMs:Math.round((pass.timelineStartFrame+pass.durationFrames)/44.1)-Math.round(pass.timelineStartFrame/44.1),sourceOffsetMs:0,sessionTempoBpm:120,baseStretchRatio:1,map:{...donorClipTempoMap(pass.durationFrames/44.1,pass.durationFrames/44.1,1)!,uniformStretchRatio:1,preparedRole:{sourceFrames:r.preparedSourceFrames,preparedFrames:r.preparedOutputFrames,timelineStartFrame:pass.timelineStartFrame,clipFrames:pass.durationFrames,pitchSemitones:0,taper:!r.native,structuralVocalOutroSha256:hash}}});assert(mark);return mark;}));
 const ids=maps.map(m=>m.clipId),live=new Set(ids),snapshot={plan:x.plan,sha256:hash,ids};
 assert(parseSavedClipTimingMaps(maps,live,undefined,undefined,undefined,snapshot));
 assert(parseSavedClipTimingMaps(maps,new Set([ids[0]!]),undefined,undefined,undefined,snapshot));
 assert.equal(parseSavedClipTimingMaps(maps.slice(0,-1),new Set([ids[0]!]),undefined,undefined,undefined,snapshot),null);
 assert.equal(parseSavedClipTimingMaps(maps,live),null);
 assert.equal(parseSavedClipTimingMaps(maps.slice(1),live,undefined,undefined,undefined,snapshot),null);
 assert.equal(parseSavedClipTimingMaps(maps,live,undefined,undefined,undefined,{...snapshot,plan:invalid}),null);
 assert.equal(parseSavedClipTimingMaps(maps,live,undefined,undefined,undefined,{...snapshot,sha256:"f".repeat(64)}),null);
});

test("fixed native group attenuation gets a distinct source-bound structural proof; no simulated unity",()=>{
 const gain=.501187,groupBalance:NonNullable<NativeRoleClockPlan["groupBalance"]>={status:"applied",anchorSourceId:voice.sourceId,fittedRoles:["drums","bass","other"],volume:{vocals:1,drums:gain,bass:gain,other:gain},appliedDifferenceDb:-6,reason:"Generated fixed native group fixture."};
 const attenuated={...plan,groupBalance};
 assert.equal(structuralVocalOutroBackingGain(attenuated),gain);
 const x=chooseStructuralVocalOutro(attenuated,selected);assert(x);
 assert.equal(x.proof.version,"structural-vocal-outro-v2");assert.equal(x.proof.backingGain,gain);
 assert.deepEqual(x.plan.groupBalance,groupBalance);assert.deepEqual(x.plan.roles.slice(1),bed);assert.deepEqual(x.plan.roles[0]!.passes[0],voice.passes[0]);
 assert(validateStructuralVocalOutro(x.plan));assert(verifyStructuralVocalOutroBacking(x.plan,selected));
 assert.equal(validateStructuralVocalOutro({...x.plan,nativeStructuralVocalOutro:{...x.proof,backingGain:.7}}),false);
 assert.equal(validateStructuralVocalOutro({...x.plan,groupBalance:undefined}),false);
 assert.equal(validateStructuralVocalOutro({...x.plan,nativeStructuralVocalOutro:{...x.proof,version:"structural-vocal-outro-v1"} as any}),false);
 assert.equal(structuralVocalOutroGeometry({...attenuated,groupBalance:{...groupBalance,anchorSourceId:"wrong"}}),null);
 assert.equal(structuralVocalOutroGeometry({...attenuated,groupBalance:{...groupBalance,volume:{...groupBalance.volume,vocals:.9}}}),null);
 assert.equal(structuralVocalOutroGeometry({...attenuated,groupBalance:{...groupBalance,volume:{...groupBalance.volume,drums:.7}}}),null);
 assert.equal(structuralVocalOutroGeometry({...attenuated,groupBalance:{...groupBalance,appliedDifferenceDb:-4}}),null);
 // This original Drum lane is above -40dB at unity but below it at the
 // actual fixed gain; the exact same source/role receipt must not pass.
 const drum=selected.find(r=>r.role==="drums")!,quietDrum=Float32Array.from(drum.pcm,x=>x*.20);
 const thinner=selected.map(r=>r===drum?{...r,pcm:quietDrum}:r);
 assert(chooseStructuralVocalOutro(plan,thinner),"generated unity control");
 assert.equal(chooseStructuralVocalOutro(attenuated,thinner),null);
 assert.equal(verifyStructuralVocalOutroBacking(x.plan,thinner),false);
});

// Early source rests can all be plausible while the original native ending
// still lacks sufficient backing. Never spend an unbounded spectral/backing
// search to jump past these failed candidates to a later arrangement.
test("structural partial outro fails closed after its fixed expensive-candidate budget",()=>{
 const native=selected.slice(1).map(r=>{if(r.role!=="drums")return r;const pcm=r.pcm.slice();pcm.fill(0,(F-4*SR)*2);return {...r,pcm};});
 const lateRest=selected[0]!.pcm.slice();lateRest.fill(0,14*SR*2,16*SR*2);
 const later=[{...selected[0]!,pcm:lateRest},...native];
 const proof=chooseStructuralVocalOutro(plan,later);assert(proof);assert(proof.proof.tailFrames>Math.round(10560*44.1));
 const extended=lateRest.slice();extended.fill(0,16*SR*2,23*SR*2);
 assert.equal(chooseStructuralVocalOutro(plan,[{...selected[0]!,pcm:extended},...native]),null);
});
