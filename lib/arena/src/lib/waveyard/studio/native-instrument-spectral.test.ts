import test from "node:test";
import assert from "node:assert/strict";
import {FUSED_INSTRUMENT_SPECTRAL_MODE as mode,fusedInstrumentSpectralEligible,instrumentSpectraAccepted,instrumentSpectralTransferAccepted} from "./native-instrument-spectral-geometry";
import {prepareWholeRoleSource,donorClipTempoMap,createPersistedClipTempoMap,parsePersistedClipTempoMap,makeLocalTempoMapWindow,renderLocalTempoMapRange,preparedRoleModeMatchesStem} from "./local-tempo-map";
import {protectedSpectralClockStretch} from "../elastic-spectral-clock";
import {resampleBuffer} from "../elastic";
import {renderNativeRoleTrack,type NativeRolePcm} from "./native-lead-role-render";
import type {NativeRolePlacement} from "./native-lead-role-clock";
import type {SpectralQuarter} from "./protected-spectral-clock-geometry";
const row={checked:12,beforeCosineP10:.76,afterCosineP10:.95,beforePeakShareP10:.60,afterPeakShareP10:.94};
const proof=():SpectralQuarter[]=>Array.from({length:4},()=>({...row,channels:[{...row},{...row}]}));
test("pitch-aware spectral transform requires complete independent quarter evidence, not combined-channel score alone",()=>{
 assert(instrumentSpectraAccepted(proof()));const bad=proof();bad[1]!.channels[1]!.afterCosineP10=.60;assert(!instrumentSpectraAccepted(bad));
 const noWin=proof();for(const q of noWin){q.beforeCosineP10=.95;q.beforePeakShareP10=.94;}assert(!instrumentSpectraAccepted(noWin));
 const missing=proof();missing[3]!.checked=3;assert(!instrumentSpectraAccepted(missing));
});
test("timing must be retained or improved, with independent onset-transfer correlation",()=>{
 const t={matched:19,heldout:9,beforeMedianMs:0,afterMedianMs:0,beforeP90Ms:0,afterP90Ms:0,beforeCorrelation:.625,afterCorrelation:.709};
 assert(instrumentSpectralTransferAccepted(t));assert(!instrumentSpectralTransferAccepted({...t,afterP90Ms:40}));assert(!instrumentSpectralTransferAccepted({...t,afterCorrelation:.61}));assert(!instrumentSpectralTransferAccepted({...t,heldout:2}));
});
test("exact transformed Instruments persist through full and late-range render, with one pitch operation",()=>{
 const sr=44100,n=sr*2+17,ratio=.8264,pitch=1,entry=2205,frames=Math.round(n*ratio),source=Float32Array.from({length:n*2},(_,i)=>.12*Math.sin(2*Math.PI*330*Math.floor(i/2)/sr));
 assert(fusedInstrumentSpectralEligible(ratio,pitch));assert(!fusedInstrumentSpectralEligible(ratio,0));assert(!fusedInstrumentSpectralEligible(.75,-4));assert(preparedRoleModeMatchesStem(mode,"other"));assert(!preparedRoleModeMatchesStem(mode,"vocals"));
 const src:NativeRolePcm={role:"other",sourceId:"B",sourceChecksumSha256:"b".repeat(64),stemChecksumSha256:"4".repeat(64),sampleRate:sr,pcm:source};
 const p:NativeRolePlacement={role:"other",native:false,sourceId:src.sourceId,sourceChecksumSha256:src.sourceChecksumSha256,stemChecksumSha256:src.stemChecksumSha256,durationRatio:ratio,pitchSemitones:pitch,renderMode:mode,entryFrame:entry,preparedSourceFrames:n,preparedOutputFrames:frames,passes:[{timelineStartFrame:entry,durationFrames:frames,sourceOffsetFrame:0,sourceDurationFrames:n,tempoMap:donorClipTempoMap(n/44.1,frames/44.1,ratio)}]};
 const expanded=protectedSpectralClockStretch(source,ratio*2**(pitch/12),sr).pcm,prepared=prepareWholeRoleSource(source,ratio,pitch,mode);assert.deepEqual(prepared,resampleBuffer(expanded,expanded.length/2,frames));
 const rendered=renderNativeRoleTrack(p,src,entry+frames),timelineStartMs=Math.round(entry/44.1),durationMs=Math.round((entry+frames)/44.1)-timelineStartMs;
 const saved=createPersistedClipTempoMap({clipId:"other",remixTrackId:"other",stemAssetId:"other",sourceAssetId:"B",sourceChecksumSha256:src.sourceChecksumSha256,stemChecksumSha256:src.stemChecksumSha256,sourceOffsetMs:0,timelineStartMs,durationMs,sessionTempoBpm:98,baseStretchRatio:ratio,map:{...p.passes[0]!.tempoMap!,uniformStretchRatio:ratio,preparedRole:{sourceFrames:n,preparedFrames:frames,timelineStartFrame:entry,clipFrames:frames,pitchSemitones:pitch,taper:true,renderMode:mode}}});assert(saved);
 const reopened=parsePersistedClipTempoMap(JSON.parse(JSON.stringify(saved)));assert(reopened);assert.equal(reopened.preparedRole!.renderMode,mode);
 const w=makeLocalTempoMapWindow(reopened,sr,400,500,pitch);assert(w);assert.deepEqual(renderLocalTempoMapRange(source,sr,w,pitch),rendered.slice((entry+w.cropStartFrame)*2,(entry+w.cropEndFrame)*2));
 assert.equal(parsePersistedClipTempoMap({...saved,preparedRole:{...saved.preparedRole!,pitchSemitones:0}}),null);
});
