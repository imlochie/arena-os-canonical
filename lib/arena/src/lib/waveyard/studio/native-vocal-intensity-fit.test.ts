import test from "node:test";
import assert from "node:assert/strict";
import {fitNativeVocalIntensity} from "./native-vocal-intensity-fit";
import {VOCAL_INTENSITY_CLOCK_MODE,validateNativeVocalIntensityPlan} from "./native-vocal-intensity-geometry";
import {renderNativeRoleTrack,renderNativeRoleMix,type NativeRolePcm} from "./native-lead-role-render";
import {donorClipTempoMap,createPersistedClipTempoMap,parsePersistedClipTempoMap,makeLocalTempoMapWindow,renderLocalTempoMapRange,preparedRoleModeMatchesStem} from "./local-tempo-map";
import type {NativeRoleClockPlan,NativeRolePlacement,NativePhysicalRole} from "./native-lead-role-clock";
const SR=44100,ratio=1.14,S=48*SR,F=Math.round(S*ratio),sha=(x:string)=>x.repeat(64);
import {makeVocalIntensityDiagnostic} from "./native-vocal-intensity-fixture";

function fixture(seed:number){
 const voice:NativeRolePlacement={role:"vocals",sourceId:"donor",sourceChecksumSha256:sha("a"),stemChecksumSha256:sha("b"),preparedSourceFrames:S,preparedOutputFrames:F,native:false,durationRatio:ratio,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:F,sourceOffsetFrame:0,sourceDurationFrames:S,tempoMap:donorClipTempoMap(S/44.1,F/44.1,ratio)}]};
 const leadRoles=["drums","bass","other"] as const;
 const roles:NativeRolePlacement[]=[voice,...leadRoles.map((role,i)=>({role,sourceId:"lead",sourceChecksumSha256:sha("c"),stemChecksumSha256:sha("def"[i]!),preparedSourceFrames:F,preparedOutputFrames:F,native:true,durationRatio:1,pitchSemitones:0,entryFrame:0,passes:[{timelineStartFrame:0,durationFrames:F,sourceOffsetFrame:0,sourceDurationFrames:F,tempoMap:null}]}))];
 const plan:NativeRoleClockPlan={leadSourceId:"lead",durationFrames:F,masterBpm:100,roles};
 const selected:NativeRolePcm[]=roles.map((r,i)=>{const pcm=i===0?makeVocalIntensityDiagnostic(seed,S):new Float32Array(F*2);if(i)for(let f=0;f<F;f++){const x=.025*Math.sin((67+i*103)*2*Math.PI*f/SR);pcm[f*2]=x;pcm[f*2+1]=x;}return {sourceId:r.sourceId,sourceChecksumSha256:r.sourceChecksumSha256,stemChecksumSha256:r.stemChecksumSha256,role:r.role as NativePhysicalRole,sampleRate:44100,pcm};});
 return {plan,selected,voice};
}
test("actual native vocal preparation chooses independently verified source intensity and pitch without disturbing backing or exact saved clip ranges",()=>{
 const {plan,selected,voice}=fixture(13),fitted=fitNativeVocalIntensity(plan,selected);
 assert.ok(fitted.nativeVocalIntensity);assert.ok(validateNativeVocalIntensityPlan(fitted));
 const proof=fitted.nativeVocalIntensity;console.log("native vocal source proof",JSON.stringify({timing:proof.candidateTiming,gaps:[proof.sourceGaps,proof.beforePreservedGaps,proof.afterPreservedGaps],pitch:proof.pitch}));
 assert.deepEqual(fitted.roles.slice(1),plan.roles.slice(1));const v=fitted.roles[0]!;assert.equal(v.renderMode,VOCAL_INTENSITY_CLOCK_MODE);
 assert.deepEqual({...v,renderMode:undefined},{...voice,renderMode:undefined});
 const render=renderNativeRoleMix(fitted,selected);assert.equal(render.mix.pcm.length,F*2);
 for(const role of ["drums","bass","other"] as const)assert.deepEqual(render.tracks[role],selected.find(s=>s.role===role)!.pcm);
 const persisted=createPersistedClipTempoMap({clipId:"voice",remixTrackId:"track",stemAssetId:"stem",sourceAssetId:v.sourceId,sourceChecksumSha256:v.sourceChecksumSha256,stemChecksumSha256:v.stemChecksumSha256,sourceOffsetMs:0,timelineStartMs:0,durationMs:Math.round(F/44.1),sessionTempoBpm:100,baseStretchRatio:ratio,
 map:{...v.passes[0]!.tempoMap!,uniformStretchRatio:ratio,preparedRole:{sourceFrames:S,preparedFrames:F,timelineStartFrame:0,clipFrames:F,pitchSemitones:0,taper:true,renderMode:VOCAL_INTENSITY_CLOCK_MODE}}});
 assert.ok(persisted);const reopened=parsePersistedClipTempoMap(JSON.parse(JSON.stringify(persisted)));assert.deepEqual(persisted,reopened);
 for(const [start,duration] of [[0,F/44.1],[35000,1500]]){const w=makeLocalTempoMapWindow(reopened!,SR,start!,duration!,0);assert.ok(w);const out=renderLocalTempoMapRange(selected[0]!.pcm,SR,w,0);assert.deepEqual(out,render.tracks.vocals.subarray(w.cropStartFrame*2,w.cropEndFrame*2));}
 assert.equal(preparedRoleModeMatchesStem(VOCAL_INTENSITY_CLOCK_MODE,"bass"),false);
 assert.equal(validateNativeVocalIntensityPlan({...fitted,nativeVocalIntensity:{...proof,lostPreviouslyPreservedGaps:1}}),false);
 const wrong={...fitted,roles:fitted.roles.map(r=>r.role==="vocals"?{...r,stemChecksumSha256:sha("c")}:r)};assert.equal(validateNativeVocalIntensityPlan(wrong),false);
});
