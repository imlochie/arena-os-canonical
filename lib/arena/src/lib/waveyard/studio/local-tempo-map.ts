import {validateNativeStructuredRhythm} from "./native-structured-rhythm-geometry";
import {structuralOutroSavedMapsMatch} from "./native-structural-vocal-outro-geometry";
import type {NativeRoleClockPlan} from "./native-lead-role-clock";
import {FUSED_INSTRUMENT_SPECTRAL_MODE,fusedInstrumentSpectralEligible} from "./native-instrument-spectral-geometry";
import {TRIPLET_DRUM_LEVEL_MODE,tripletDrumLevelEligible,prepareTripletDrumLevel} from "./native-triplet-drum-prepare";
import {parseKeptLeadReplayReceipt,replayKeptLeadClip,type KeptLeadReplayReceipt} from "../library/kept-lead-replay";
import {parseSelectedVocalQuietReplayReceipt,type SelectedVocalQuietReplayReceipt} from "./native-selected-vocal-quiet-replay-geometry";
import {replaySelectedVocalQuietClip} from "./native-selected-vocal-quiet-replay";
import {parseQuietPhraseRotation,reconstructQuietPhraseRotation,type QuietPhraseRotation} from "./native-quiet-phrase-rotation";
import { pitchShift, timeStretch, timeStretchDrumAttacks,timeStretchMappedDrumAttacks, resampleBuffer, type TimeStretchMapPoint } from "../elastic";
import { SOURCE_DURATION_ROUNDING_TOLERANCE_MS } from "../types/clip-editing";
import {restoreBassSourceEnvelope} from "./native-bass-source-envelope";

/** Exact prepared role extent. UI milliseconds are only an editable projection;
 * this is a checksum-bound whole-source transform and sample-clock crop. */
import {DRUM_SOURCE_ATTACK_GAIN_MODE,drumSourceAttackGainEligible,restoreDrumSourceAttackGain,drumSourceAttackGainAccepted} from "./native-drum-source-attack-gain";
import {DRUM_ATTACK_RENDER_MODE,DRUM_SELECTIVE_HIGH_ATTACK_MODE,isDrumAttackRenderMode,drumAttackTransformEligible} from "./native-drum-attack-proof";
import {prepareSelectiveHighDrumAttacks} from "./drum-selective-high-attack-render";
import {VARIABLE_DRUM_RENDER_MODE,validVariableClockPoints} from "./variable-drum-geometry";
import {FUSED_VOCAL_RENDER_MODE,fusedVocalTransformEligible} from "./fused-vocal-geometry";
import {VOCAL_INTENSITY_CLOCK_MODE,vocalIntensityClockEligible} from "./native-vocal-intensity-geometry";
import {restoreVocalIntensityEnvelope} from "./native-vocal-intensity-envelope";
import {protectedSpectralClockStretch} from "../elastic-spectral-clock";
import {PROTECTED_SPECTRAL_CLOCK_MODE,protectedSpectralClockEligible} from "./protected-spectral-clock-geometry";
export type PreparedRoleRenderMode = typeof FUSED_INSTRUMENT_SPECTRAL_MODE | typeof TRIPLET_DRUM_LEVEL_MODE | typeof VOCAL_INTENSITY_CLOCK_MODE | typeof PROTECTED_SPECTRAL_CLOCK_MODE | typeof FUSED_VOCAL_RENDER_MODE | "fused-bass-v1" | "bass-source-envelope-v1" | "bass-source-envelope-v2" | typeof DRUM_ATTACK_RENDER_MODE | typeof DRUM_SELECTIVE_HIGH_ATTACK_MODE | typeof DRUM_SOURCE_ATTACK_GAIN_MODE | typeof VARIABLE_DRUM_RENDER_MODE;
/** Limited to the independently tested near-unity combined stretch domain.
 * Absent mode is the original legacy transform, including older saves. */
export function bassSourceEnvelopeEligible(ratio:number,pitch:number):boolean{return Number.isFinite(ratio)&&ratio>=.75&&ratio<=1.33&&ratio!==1&&pitch===0;}
export function fusedBassTransformEligible(ratio:number,pitch:number):boolean{
  const fused=ratio*2**(pitch/12);
  return Number.isFinite(ratio)&&ratio>=.75&&ratio<=1.33&&Number.isInteger(pitch)&&pitch!==0&&Math.abs(pitch)<=4&&fused>=.94&&fused<=1.08;
}

export type PreparedRoleExtent = {
  sourceFrames:number;
  preparedFrames:number;
  timelineStartFrame:number;
  clipFrames:number;
  pitchSemitones:number;
  taper:boolean;
  renderMode?:PreparedRoleRenderMode;
  warpPoints?:TimeStretchMapPoint[];
  quietPhraseRotation?:QuietPhraseRotation;
  /** Exact accepted common host clock, not a constant tempo transform. */
  keptReplay?:{receipt:KeptLeadReplayReceipt;receiptSha256:string;clipId:string};
  /** Accepted explicit quiet arrangement, including exact vocal cycle, release
   * and effect geometry. The display anchors are not an affine render map. */
  selectedVocalQuietReplay?:{receipt:SelectedVocalQuietReplayReceipt;receiptSha256:string;clipId:string};
  /** An exact crop of the already prepared parent clip, not a new stretch. */
  draftSlice?:{startFrame:number;parentClipFrames:number};
  /** Exact source-frame origin of a new native backing repeat with its own edge taper. */
  nativeRepeatStartFrame?:number;
  /** Source-bound structural vocal outro initial-plan fingerprint. */
  structuralVocalOutroSha256?:string;
  /** Exact accepted structured Bass preparation plan, not historical generic fused Bass. */
  structuredBassPreparationSha256?:string;
};

export type LocalTempoMap = {
  points: Array<{ sourceMs: number; outputMs: number }>;
  baselineFit: { matchedBeats: number; comparedBeats: number; meanErrorMs: number };
  correctedFit: { matchedBeats: number; comparedBeats: number; meanErrorMs: number };
  maximumRateDeviationPercent: number;
  /** Deliberately wider correction only for a measured full-track source grid. */
  rateMode?: "measured-full-track" | "kept-lead-replay" | "selected-vocal-quiet-replay";
  /** A persisted whole vocal that the Instant preview stretched uniformly,
   * without WSOLA's explicit anchor interpolation. Bound to the exact ratio. */
  uniformStretchRatio?: number;
  preparedRole?: PreparedRoleExtent;
  entryShiftMs: number;
};

/**
 * Build a donor's OWN source span. A vocal's measured warp only describes
 * that phrase, not the remainder of a drum/bass recording. Beyond it, carry
 * the planned constant tempo without inventing more measured beat matches.
 */
export function donorClipTempoMap(
  availableSourceMs: number,
  availableTimelineMs: number,
  stretchRatio: number,
  phraseMap?: LocalTempoMap,
): LocalTempoMap | null {
  if (![availableSourceMs, availableTimelineMs, stretchRatio].every((n) => Number.isFinite(n) && n > 0)) return null;
  const points = [{ sourceMs: 0, outputMs: 0 }];
  const candidates = [...(phraseMap?.points.slice(1) ?? [])];
  const last = candidates.at(-1) ?? points[0]!;
  if (last.sourceMs < availableSourceMs) candidates.push({
    sourceMs: availableSourceMs,
    outputMs: last.outputMs + (availableSourceMs - last.sourceMs) * stretchRatio,
  });
  for (const candidate of candidates) {
    const previous = points.at(-1)!;
    if (candidate.sourceMs <= previous.sourceMs || candidate.outputMs <= previous.outputMs) return null;
    const fraction = Math.min(1,
      (availableSourceMs - previous.sourceMs) / (candidate.sourceMs - previous.sourceMs),
      (availableTimelineMs - previous.outputMs) / (candidate.outputMs - previous.outputMs));
    if (fraction <= 0) break;
    points.push({
      sourceMs: previous.sourceMs + fraction * (candidate.sourceMs - previous.sourceMs),
      outputMs: previous.outputMs + fraction * (candidate.outputMs - previous.outputMs),
    });
    if (fraction < 1) break;
  }
  if (points.length < 2) return null;
  if (points.length === 2) points.splice(1, 0, {
    sourceMs: points[1]!.sourceMs / 2, outputMs: points[1]!.outputMs / 2,
  });
  return {
    points,
    baselineFit: { matchedBeats: 0, comparedBeats: 1, meanErrorMs: 0 },
    correctedFit: { matchedBeats: 0, comparedBeats: 1, meanErrorMs: 0 },
    maximumRateDeviationPercent: phraseMap?.maximumRateDeviationPercent ?? 0,
    ...(phraseMap?.rateMode ? {rateMode:phraseMap.rateMode} : {}),
    entryShiftMs: 0,
  };
}

/** Preserve the exact complete preview performance, not the integer UI clip
 * duration. A fractional final frame changes the anchored WSOLA search.
 * A genuinely cropped or extended clip still requires donorClipTempoMap. */
export function completeInstantVocalTempoMap(
  availableSourceMs:number, sourceSpanMs:number, durationMs:number, ratio:number,
  phraseMap?:LocalTempoMap,
):LocalTempoMap|null {
  if (![availableSourceMs,sourceSpanMs,durationMs,ratio].every(n=>Number.isFinite(n)&&n>0)
    || sourceSpanMs>availableSourceMs) return null;
  if (phraseMap) {
    const end=phraseMap.points.at(-1);
    if (!end || end.sourceMs!==sourceSpanMs || Math.abs(end.outputMs-durationMs)>1) return null;
    // entryShift was already applied to the persisted clip position.
    return parseLocalTempoMap({...phraseMap,entryShiftMs:0},ratio);
  }
  const output=sourceSpanMs*ratio;
  if (Math.abs(output-durationMs)>1) return null;
  const map=donorClipTempoMap(sourceSpanMs,output,ratio);
  return map?{...map,uniformStretchRatio:ratio}:null;
}

/**
 * A map is bound to the exact editable clip and source bytes it was measured
 * against. It lives in the version's mashupPlan JSON, not in a second clip
 * persistence system.
 */
export type PersistedClipTempoMap = LocalTempoMap & {
  format: "waveyard-clip-tempo-map-v1";
  clipId: string;
  remixTrackId: string;
  stemAssetId: string;
  sourceAssetId: string;
  sourceChecksumSha256: string;
  stemChecksumSha256: string;
  sourceOffsetMs: number;
  timelineStartMs: number;
  durationMs: number;
  sessionTempoBpm: number;
  baseStretchRatio: number;
};

export type ClipTempoMapIdentity = {
  clipId: string;
  remixTrackId: string;
  stemAssetId: string;
  sourceAssetId: string;
  sourceChecksumSha256: string;
  stemChecksumSha256: string;
  sourceOffsetMs: number;
  timelineStartMs: number;
  durationMs: number;
  sessionTempoBpm: number;
  stemDurationMs: number;
  /** True only for the integer-seconds database catalog, never decoded PCM. */
  stemDurationIsRounded?: boolean;
};

export type LocalTempoMapRenderWindow = {
  /** Source frames relative to the map's clip source start; end is exclusive. */
  inputStartFrame: number;
  inputEndFrame: number;
  /** Output frames relative to the map's clip output start; end is exclusive. */
  outputStartFrame: number;
  outputEndFrame: number;
  renderMap: TimeStretchMapPoint[];
  cropStartFrame: number;
  cropEndFrame: number;
  uniformStretchRatio?: number;
  preparedRole?: PreparedRoleExtent;
};

const FORMAT = "waveyard-clip-tempo-map-v1" as const;
const MAX_MAP_POINTS = 512;
const MAX_SOURCE_SPAN_MS = 60 * 60 * 1_000;
const MAX_RATE_DEVIATION_PERCENT = 1.5;
export const FULL_TRACK_MEASURED_RATE_DEVIATION_PERCENT = 4;
const TIMING_TOLERANCE_MS = 1;
const SHA256 = /^[a-f0-9]{64}$/i;

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function fit(raw: unknown) {
  const value = record(raw);
  if (!value
    || !Number.isSafeInteger(value.matchedBeats)
    || !Number.isSafeInteger(value.comparedBeats)
    || !finite(value.meanErrorMs)
    || (value.matchedBeats as number) < 0
    || (value.comparedBeats as number) < 1
    || (value.matchedBeats as number) > (value.comparedBeats as number)
    || (value.meanErrorMs as number) < 0) return null;
  return {
    matchedBeats: value.matchedBeats as number,
    comparedBeats: value.comparedBeats as number,
    meanErrorMs: value.meanErrorMs as number,
  };
}

/** The accepted alternate lead has its own clock contract. It never
 * borrows the generic local-phrase rate bounds or uniform prepared mode. */
function keptRoleFields(receipt:KeptLeadReplayReceipt,clipId:string,receiptSha256:string){
 const c=receipt.clips.find(x=>x.clipId===clipId);if(!c||!SHA256.test(receiptSha256))return null;
 const first=c.geometry.points[0]!;
 const points=c.geometry.points.map(p=>({sourceMs:(p.sourceFrame-first.sourceFrame)/44.1,outputMs:(p.outputFrame-first.outputFrame)/44.1}));
 const last=points.at(-1)!;if(points.length<2||last.sourceMs<=0||last.outputMs<=0)return null;
 const ratio=last.outputMs/last.sourceMs;
 const deviations=points.slice(1).map((p,i)=>Math.abs((p.outputMs-points[i]!.outputMs)/(p.sourceMs-points[i]!.sourceMs)/ratio-1)*100);
 const fit={matchedBeats:0,comparedBeats:1,meanErrorMs:0};
 const map:LocalTempoMap={points,rateMode:"kept-lead-replay",baselineFit:fit,correctedFit:fit,
  maximumRateDeviationPercent:Math.max(...deviations),entryShiftMs:0,
  preparedRole:{sourceFrames:c.sourceFrames,preparedFrames:c.geometry.clipFrames,timelineStartFrame:c.geometry.timelineStartFrame,
   clipFrames:c.geometry.clipFrames,pitchSemitones:c.pitchSemitones,taper:false,keptReplay:{receipt,receiptSha256,clipId}}};
 return {c,map,ratio,sourceOffsetMs:Math.round(first.sourceFrame/44.1)};
}
function parseKeptRoleMap(value:Record<string,unknown>,baseStretchRatio:number):LocalTempoMap|null{
 const p=record(value.preparedRole),k=record(p?.keptReplay);
 if(!finite(baseStretchRatio)||baseStretchRatio<=0||!p||!k||typeof k.clipId!=="string"||typeof k.receiptSha256!=="string"||value.uniformStretchRatio!==undefined)return null;
 const receipt=parseKeptLeadReplayReceipt(k.receipt);if(!receipt)return null;
 const f=keptRoleFields(receipt,k.clipId,k.receiptSha256);if(!f||Math.abs(f.ratio-baseStretchRatio)>1e-10)return null;
 const expected=f.map.preparedRole!;
 // Match every exact sample coordinate and explicit transform; a draft
 // slice, new pitch or unrelated render mode cannot reuse this receipt.
 if(p.sourceFrames!==expected.sourceFrames||p.preparedFrames!==expected.preparedFrames||p.timelineStartFrame!==expected.timelineStartFrame||
  p.clipFrames!==expected.clipFrames||p.pitchSemitones!==expected.pitchSemitones||p.taper!==false||
  p.renderMode!==undefined||p.warpPoints!==undefined||p.quietPhraseRotation!==undefined||p.nativeRepeatStartFrame!==undefined||p.draftSlice!==undefined||p.selectedVocalQuietReplay!==undefined||
  value.entryShiftMs!==0||value.maximumRateDeviationPercent!==f.map.maximumRateDeviationPercent||
  JSON.stringify(value.points)!==JSON.stringify(f.map.points)||JSON.stringify(fit(value.baselineFit))!==JSON.stringify(f.map.baselineFit)||
  JSON.stringify(fit(value.correctedFit))!==JSON.stringify(f.map.correctedFit))return null;
 return f.map;
}

export function createKeptLeadClipTempoMap(input:{receipt:KeptLeadReplayReceipt;receiptSha256:string;clipId:string;remixTrackId:string;sessionTempoBpm:number}):PersistedClipTempoMap|null{
 const r=parseKeptLeadReplayReceipt(input.receipt);if(!r)return null;
 const f=keptRoleFields(r,input.clipId,input.receiptSha256);if(!f)return null;
 const p=f.map.preparedRole!,timelineStartMs=Math.round(p.timelineStartFrame/44.1);
 return parsePersistedClipTempoMap({...f.map,format:FORMAT,clipId:input.clipId,remixTrackId:input.remixTrackId,
  stemAssetId:f.c.stemAssetId,sourceAssetId:f.c.sourceAssetId,sourceChecksumSha256:f.c.sourceChecksum,stemChecksumSha256:f.c.stemChecksum,
  sourceOffsetMs:f.sourceOffsetMs,timelineStartMs,durationMs:Math.round((p.timelineStartFrame+p.clipFrames)/44.1)-timelineStartMs,
  sessionTempoBpm:input.sessionTempoBpm,baseStretchRatio:f.ratio});
}

/** Exact replay receipts hold the real source/compaction/echo geometry.
 * Endpoints below exist only for the read-only source/timeline display and
 * clip extent validation, never as a substitute for the actual renderer. */
function selectedQuietRoleFields(receipt:SelectedVocalQuietReplayReceipt,clipId:string,receiptSha256:string){
 const c=receipt.clips.find(x=>x.clipId===clipId);if(!c||!SHA256.test(receiptSha256))return null;
 const sourceSpan=c.sourceViewEndFrame-c.sourceViewStartFrame;
 if(sourceSpan<=0||sourceSpan>c.sourceFrames)return null;
 const points=[{sourceMs:0,outputMs:0},{sourceMs:sourceSpan/44.1,outputMs:c.clipFrames/44.1}];
 const ratio=c.clipFrames/sourceSpan,fit={matchedBeats:0,comparedBeats:1,meanErrorMs:0};
 if(!finite(ratio)||ratio<=0)return null;
 const map:LocalTempoMap={points,rateMode:"selected-vocal-quiet-replay",baselineFit:fit,correctedFit:fit,
  maximumRateDeviationPercent:0,entryShiftMs:0,preparedRole:{sourceFrames:c.sourceFrames,preparedFrames:c.clipFrames,
   timelineStartFrame:c.timelineStartFrame,clipFrames:c.clipFrames,pitchSemitones:0,taper:false,
   selectedVocalQuietReplay:{receipt,receiptSha256,clipId}}};
 return {c,map,ratio,sourceOffsetMs:Math.round(c.sourceViewStartFrame/44.1)};
}
function parseSelectedQuietRoleMap(value:Record<string,unknown>,baseStretchRatio:number):LocalTempoMap|null{
 const p=record(value.preparedRole),k=record(p?.selectedVocalQuietReplay);
 if(!p||!k||typeof k.clipId!=="string"||typeof k.receiptSha256!=="string"||value.uniformStretchRatio!==undefined)return null;
 const receipt=parseSelectedVocalQuietReplayReceipt(k.receipt);if(!receipt)return null;
 const f=selectedQuietRoleFields(receipt,k.clipId,k.receiptSha256);if(!f||!finite(baseStretchRatio)||Math.abs(f.ratio-baseStretchRatio)>1e-10)return null;
 const expected=f.map.preparedRole!;
 if(p.sourceFrames!==expected.sourceFrames||p.preparedFrames!==expected.preparedFrames||p.timelineStartFrame!==expected.timelineStartFrame||
  p.clipFrames!==expected.clipFrames||p.pitchSemitones!==0||p.taper!==false||p.renderMode!==undefined||p.warpPoints!==undefined||
  p.quietPhraseRotation!==undefined||p.nativeRepeatStartFrame!==undefined||p.draftSlice!==undefined||p.keptReplay!==undefined||
  value.entryShiftMs!==0||value.maximumRateDeviationPercent!==0||JSON.stringify(value.points)!==JSON.stringify(f.map.points)||
  JSON.stringify(fit(value.baselineFit))!==JSON.stringify(f.map.baselineFit)||JSON.stringify(fit(value.correctedFit))!==JSON.stringify(f.map.correctedFit))return null;
 return f.map;
}
export function createSelectedVocalQuietClipTempoMap(input:{receipt:SelectedVocalQuietReplayReceipt;receiptSha256:string;clipId:string;remixTrackId:string;sessionTempoBpm:number}):PersistedClipTempoMap|null{
 const r=parseSelectedVocalQuietReplayReceipt(input.receipt);if(!r)return null;
 const f=selectedQuietRoleFields(r,input.clipId,input.receiptSha256);if(!f)return null;
 const p=f.map.preparedRole!,timelineStartMs=Math.round(p.timelineStartFrame/44.1);
 return parsePersistedClipTempoMap({...f.map,format:FORMAT,clipId:input.clipId,remixTrackId:input.remixTrackId,stemAssetId:f.c.stemAssetId,
  sourceAssetId:f.c.sourceId,sourceChecksumSha256:f.c.sourceChecksumSha256,stemChecksumSha256:f.c.stemChecksumSha256,
  sourceOffsetMs:f.sourceOffsetMs,timelineStartMs,durationMs:Math.round((p.timelineStartFrame+p.clipFrames)/44.1)-timelineStartMs,
  sessionTempoBpm:input.sessionTempoBpm,baseStretchRatio:f.ratio});
}

export function parseLocalTempoMap(raw: unknown, baseStretchRatio: number): LocalTempoMap | null {
  const value = record(raw);
  if(value?.rateMode==="kept-lead-replay")return parseKeptRoleMap(value,baseStretchRatio);
  if(value?.rateMode==="selected-vocal-quiet-replay")return parseSelectedQuietRoleMap(value,baseStretchRatio);
  // Neither accepted replay may hide inside a legacy/optional preparation.
  if(record(value?.preparedRole)?.keptReplay!==undefined||record(value?.preparedRole)?.selectedVocalQuietReplay!==undefined)return null;
  const rateBound = value?.rateMode === "measured-full-track" ? FULL_TRACK_MEASURED_RATE_DEVIATION_PERCENT : MAX_RATE_DEVIATION_PERCENT;
  if (!value || (value.rateMode !== undefined && value.rateMode !== "measured-full-track") || !Array.isArray(value.points) || value.points.length < 3 || value.points.length > MAX_MAP_POINTS
    || !finite(baseStretchRatio) || baseStretchRatio < 0.1 || baseStretchRatio > 10
    || !finite(value.maximumRateDeviationPercent) || value.maximumRateDeviationPercent < 0
    || value.maximumRateDeviationPercent > rateBound + 0.001
    || !finite(value.entryShiftMs) || Math.abs(value.entryShiftMs) > 60_000) return null;

  const points: LocalTempoMap["points"] = [];
  let previousSource = -1;
  let previousOutput = -1;
  for (const rawPoint of value.points) {
    const point = record(rawPoint);
    if (!point || !finite(point.sourceMs) || !finite(point.outputMs)
      || point.sourceMs < 0 || point.outputMs < 0
      || point.sourceMs <= previousSource || point.outputMs <= previousOutput
      || point.sourceMs > MAX_SOURCE_SPAN_MS || point.outputMs > MAX_SOURCE_SPAN_MS) return null;
    points.push({ sourceMs: point.sourceMs, outputMs: point.outputMs });
    previousSource = point.sourceMs;
    previousOutput = point.outputMs;
  }
  if (points[0]!.sourceMs !== 0 || points[0]!.outputMs !== 0) return null;
  const last = points.at(-1)!;
  if (last.sourceMs <= 0 || last.outputMs <= 0) return null;

  let actualMaximumDeviation = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const current = points[index]!;
    const segmentRate = (current.outputMs - previous.outputMs) / (current.sourceMs - previous.sourceMs);
    const deviationPercent = Math.abs(segmentRate / baseStretchRatio - 1) * 100;
    if (!Number.isFinite(segmentRate) || segmentRate <= 0
      || deviationPercent > rateBound + 0.001) return null;
    actualMaximumDeviation = Math.max(actualMaximumDeviation, deviationPercent);
  }
  if (value.maximumRateDeviationPercent + 0.001 < actualMaximumDeviation) return null;
  const uniformStretchRatio=value.uniformStretchRatio;
  if(uniformStretchRatio!==undefined&&(!finite(uniformStretchRatio)
    ||Math.abs(uniformStretchRatio-baseStretchRatio)>1e-10
    ||value.rateMode!==undefined||value.maximumRateDeviationPercent!==0
    ||points.some(p=>Math.abs(p.outputMs-p.sourceMs*uniformStretchRatio)>1e-5)))return null;
  const rawPrepared=value.preparedRole;
  let preparedRole:PreparedRoleExtent|undefined;
  if(rawPrepared!==undefined){
    const p=record(rawPrepared);
    if(!p||uniformStretchRatio===undefined||uniformStretchRatio<.75||uniformStretchRatio>1.33||
      !Number.isSafeInteger(p.sourceFrames)||!Number.isSafeInteger(p.preparedFrames)||
      !Number.isSafeInteger(p.timelineStartFrame)||!Number.isSafeInteger(p.clipFrames)||
      !Number.isSafeInteger(p.pitchSemitones)||typeof p.taper!=="boolean")return null;
    const sourceFrames=p.sourceFrames as number,preparedFrames=p.preparedFrames as number,
      timelineStartFrame=p.timelineStartFrame as number,clipFrames=p.clipFrames as number,pitchSemitones=p.pitchSemitones as number;
    if(sourceFrames<=0||sourceFrames>44100*900||preparedFrames!==Math.round(sourceFrames*uniformStretchRatio)
      ||timelineStartFrame<0||clipFrames<=0||clipFrames>preparedFrames||timelineStartFrame+clipFrames>44100*900
      ||Math.abs(pitchSemitones)>4||Math.abs(last.outputMs*44.1-clipFrames)>1
      ||last.sourceMs*44.1>sourceFrames+1||(!p.taper&&(uniformStretchRatio!==1||pitchSemitones!==0||clipFrames!==sourceFrames)))return null;
    const repeatStart=p.nativeRepeatStartFrame;
    if(repeatStart!==undefined&&(!Number.isSafeInteger(repeatStart)||!(typeof repeatStart==="number"&&repeatStart>0)||
      repeatStart+clipFrames>sourceFrames||uniformStretchRatio!==1||pitchSemitones!==0||!p.taper||
      p.draftSlice!==undefined||p.renderMode!==undefined||p.warpPoints!==undefined||p.quietPhraseRotation!==undefined||p.keptReplay!==undefined))return null;
    const rawSlice=p.draftSlice; let draftSlice:PreparedRoleExtent["draftSlice"];
    if(rawSlice!==undefined){
      const q=record(rawSlice);
      if(!q||!p.taper||p.renderMode!==undefined&&p.renderMode!==FUSED_VOCAL_RENDER_MODE&&p.renderMode!==VOCAL_INTENSITY_CLOCK_MODE||!Number.isSafeInteger(q.startFrame)||!Number.isSafeInteger(q.parentClipFrames))return null;
      const startFrame=q.startFrame as number,parentClipFrames=q.parentClipFrames as number;
      if(startFrame<0||parentClipFrames<=clipFrames||parentClipFrames>preparedFrames||startFrame+clipFrames>parentClipFrames)return null;
      draftSlice={startFrame,parentClipFrames};
    }
    const quietPhraseRotation=p.quietPhraseRotation===undefined?undefined:parseQuietPhraseRotation(p.quietPhraseRotation,preparedFrames);
    // A local phrase placement is one whole uniform vocal preparation. It
    // cannot be combined with an unrelated DSP mode or variable warp. Exact
    // prepared parent slices may continue to crop the same rotated audio.
    if(p.quietPhraseRotation!==undefined&&(!quietPhraseRotation||p.renderMode!==undefined||p.warpPoints!==undefined||!p.taper||pitchSemitones!==0||(draftSlice?draftSlice.parentClipFrames!==preparedFrames:clipFrames!==preparedFrames)||sourceFrames<44100*45||sourceFrames>44100*300))return null;
    const warpPoints=p.warpPoints as TimeStretchMapPoint[]|undefined;
    if(p.renderMode===VARIABLE_DRUM_RENDER_MODE?(!p.taper||pitchSemitones!==0||!warpPoints||!validVariableClockPoints(warpPoints,sourceFrames,preparedFrames)):warpPoints!==undefined)return null;
    if(p.renderMode!==undefined&&p.renderMode!==VARIABLE_DRUM_RENDER_MODE&&(!p.taper||!(p.renderMode==="fused-bass-v1"?fusedBassTransformEligible(uniformStretchRatio,pitchSemitones):(p.renderMode==="bass-source-envelope-v1"||p.renderMode==="bass-source-envelope-v2")?bassSourceEnvelopeEligible(uniformStretchRatio,pitchSemitones):p.renderMode===FUSED_INSTRUMENT_SPECTRAL_MODE?fusedInstrumentSpectralEligible(uniformStretchRatio,pitchSemitones):p.renderMode===FUSED_VOCAL_RENDER_MODE?fusedVocalTransformEligible(uniformStretchRatio,pitchSemitones):p.renderMode===VOCAL_INTENSITY_CLOCK_MODE?vocalIntensityClockEligible(uniformStretchRatio,pitchSemitones)&&sourceFrames>=44100*45&&sourceFrames<=44100*300:p.renderMode===PROTECTED_SPECTRAL_CLOCK_MODE?protectedSpectralClockEligible(uniformStretchRatio,pitchSemitones):(p.renderMode===TRIPLET_DRUM_LEVEL_MODE&&tripletDrumLevelEligible(uniformStretchRatio,pitchSemitones)||isDrumAttackRenderMode(p.renderMode)&&drumAttackTransformEligible(uniformStretchRatio,pitchSemitones)&&(p.renderMode!==DRUM_SELECTIVE_HIGH_ATTACK_MODE||sourceFrames>=44100*45&&sourceFrames<=44100*360)||p.renderMode===DRUM_SOURCE_ATTACK_GAIN_MODE&&drumSourceAttackGainEligible(uniformStretchRatio,pitchSemitones)&&sourceFrames>=44100*45&&sourceFrames<=44100*360))))return null;
    const structural=p.structuralVocalOutroSha256;
    if(structural!==undefined&&(typeof structural!=="string"||!/^[a-f0-9]{64}$/.test(structural)||p.renderMode!==undefined||p.warpPoints!==undefined||p.quietPhraseRotation!==undefined||p.draftSlice!==undefined||p.nativeRepeatStartFrame!==undefined||pitchSemitones!==0))return null;
    const structuredBass=p.structuredBassPreparationSha256;
    if(structuredBass!==undefined&&(typeof structuredBass!=="string"||!/^[a-f0-9]{64}$/.test(structuredBass)||p.renderMode!=="fused-bass-v1"||structural!==undefined||p.draftSlice!==undefined||p.nativeRepeatStartFrame!==undefined||p.warpPoints!==undefined||p.quietPhraseRotation!==undefined||sourceFrames<44100*45||sourceFrames>44100*300))return null;
    preparedRole={sourceFrames,preparedFrames,timelineStartFrame,clipFrames,pitchSemitones,taper:p.taper,...(typeof structural==="string"?{structuralVocalOutroSha256:structural}:{}),...(typeof structuredBass==="string"?{structuredBassPreparationSha256:structuredBass}:{}),
      ...(typeof repeatStart==="number"?{nativeRepeatStartFrame:repeatStart}:{}),...(draftSlice?{draftSlice}:{}),...(quietPhraseRotation?{quietPhraseRotation}:{}),
      ...(p.renderMode==="fused-bass-v1"||p.renderMode==="bass-source-envelope-v1"||p.renderMode==="bass-source-envelope-v2"||p.renderMode===FUSED_INSTRUMENT_SPECTRAL_MODE||p.renderMode===FUSED_VOCAL_RENDER_MODE||p.renderMode===TRIPLET_DRUM_LEVEL_MODE||isDrumAttackRenderMode(p.renderMode)||p.renderMode===DRUM_SOURCE_ATTACK_GAIN_MODE||p.renderMode===VARIABLE_DRUM_RENDER_MODE||p.renderMode===PROTECTED_SPECTRAL_CLOCK_MODE||p.renderMode===VOCAL_INTENSITY_CLOCK_MODE?{renderMode:p.renderMode}:{}),...(warpPoints?{warpPoints:warpPoints.map(x=>({inputFrame:x.inputFrame,outputFrame:x.outputFrame}))}:{})};
  }
  const baselineFit = fit(value.baselineFit);
  const correctedFit = fit(value.correctedFit);
  if (!baselineFit || !correctedFit) return null;

  return {
    points,
    baselineFit,
    correctedFit,
    maximumRateDeviationPercent: value.maximumRateDeviationPercent,
    ...(value.rateMode === "measured-full-track" ? {rateMode: value.rateMode} : {}),
    ...(uniformStretchRatio!==undefined?{uniformStretchRatio}:{}),
    ...(preparedRole?{preparedRole}:{}),
    entryShiftMs: value.entryShiftMs,
  };
}

export function parsePersistedClipTempoMap(raw: unknown): PersistedClipTempoMap | null {
  const value = record(raw);
  if (!value || value.format !== FORMAT) return null;
  const baseStretchRatio = value.baseStretchRatio;
  const map = parseLocalTempoMap(value, typeof baseStretchRatio === "number" ? baseStretchRatio : Number.NaN);
  if (!map
    || !["clipId", "remixTrackId", "stemAssetId", "sourceAssetId"].every((key) =>
      typeof value[key] === "string" && (value[key] as string).length > 0)
    || typeof value.sourceChecksumSha256 !== "string" || !SHA256.test(value.sourceChecksumSha256)
    || typeof value.stemChecksumSha256 !== "string" || !SHA256.test(value.stemChecksumSha256)
    || !finite(value.sourceOffsetMs) || value.sourceOffsetMs < 0
    || !finite(value.timelineStartMs) || value.timelineStartMs < 0
    || !finite(value.durationMs) || value.durationMs <= 0
    || !finite(value.sessionTempoBpm) || value.sessionTempoBpm < 20 || value.sessionTempoBpm > 300
    || !finite(value.baseStretchRatio) || (map.preparedRole?.selectedVocalQuietReplay?value.baseStretchRatio<=0:value.baseStretchRatio < 0.1 || value.baseStretchRatio > 10)
    || Math.abs(map.points.at(-1)!.outputMs - value.durationMs) > TIMING_TOLERANCE_MS
    || (map.preparedRole && (!map.preparedRole.keptReplay&&!map.preparedRole.selectedVocalQuietReplay&&value.sourceOffsetMs!==0
       ||Math.round(map.preparedRole.timelineStartFrame/44.1)!==value.timelineStartMs
       ||Math.round((map.preparedRole.timelineStartFrame+map.preparedRole.clipFrames)/44.1)-value.timelineStartMs!==value.durationMs))) return null;
  const kept=map.preparedRole?.keptReplay;
  if(kept){
    const f=keptRoleFields(kept.receipt,kept.clipId,kept.receiptSha256);
    if(!f||value.clipId!==f.c.clipId||value.stemAssetId!==f.c.stemAssetId||value.sourceAssetId!==f.c.sourceAssetId||
      value.sourceChecksumSha256!==f.c.sourceChecksum||value.stemChecksumSha256!==f.c.stemChecksum||value.sourceOffsetMs!==f.sourceOffsetMs)return null;
  }

  const quietReplay=map.preparedRole?.selectedVocalQuietReplay;
  if(quietReplay){
    const f=selectedQuietRoleFields(quietReplay.receipt,quietReplay.clipId,quietReplay.receiptSha256);
    if(!f||value.clipId!==f.c.clipId||value.stemAssetId!==f.c.stemAssetId||value.sourceAssetId!==f.c.sourceId||
      value.sourceChecksumSha256!==f.c.sourceChecksumSha256||value.stemChecksumSha256!==f.c.stemChecksumSha256||value.sourceOffsetMs!==f.sourceOffsetMs)return null;
  }
  return {
    ...map,
    format: FORMAT,
    clipId: value.clipId as string,
    remixTrackId: value.remixTrackId as string,
    stemAssetId: value.stemAssetId as string,
    sourceAssetId: value.sourceAssetId as string,
    sourceChecksumSha256: value.sourceChecksumSha256,
    stemChecksumSha256: value.stemChecksumSha256,
    sourceOffsetMs: value.sourceOffsetMs,
    timelineStartMs: value.timelineStartMs,
    durationMs: value.durationMs,
    sessionTempoBpm: value.sessionTempoBpm,
    baseStretchRatio: value.baseStretchRatio,
  };
}

/** Prepared role maps are an audio contract, not optional suggestions. An
 * invalid or competing prepared binding must not disappear during parsing
 * and expose a different raw/constant-tempo clip. Old non-prepared maps keep
 * their historic permissive parsing; explicit deletions are not resurrected. */
export function parseSavedClipTimingMaps(raw:unknown,liveClipIds:ReadonlySet<string>,requiredKeptLeadClipIds?:unknown,requiredSelectedVocalQuietClipIds?:unknown,quietSnapshot?:{receipt:unknown;receiptSha256:unknown},structuralSnapshot?:{plan:unknown;sha256:unknown;ids:unknown;bassSha256?:unknown;bassClipId?:unknown}):Map<string,PersistedClipTempoMap>|null {
  const maps=new Map<string,PersistedClipTempoMap>();
  if(requiredKeptLeadClipIds!==undefined&&(!Array.isArray(requiredKeptLeadClipIds)||requiredKeptLeadClipIds.length>12||
    requiredKeptLeadClipIds.some(id=>typeof id!=="string"||!id)||new Set(requiredKeptLeadClipIds).size!==requiredKeptLeadClipIds.length))return null;
  const required=(requiredKeptLeadClipIds as string[]|undefined??[]).filter(id=>liveClipIds.has(id));
  if(requiredSelectedVocalQuietClipIds!==undefined&&(!Array.isArray(requiredSelectedVocalQuietClipIds)||requiredSelectedVocalQuietClipIds.length>24||
    requiredSelectedVocalQuietClipIds.some(id=>typeof id!=="string"||!id)||new Set(requiredSelectedVocalQuietClipIds).size!==requiredSelectedVocalQuietClipIds.length))return null;
  const requiredQuiet=(requiredSelectedVocalQuietClipIds as string[]|undefined??[]).filter(id=>liveClipIds.has(id));
  const snapshotClaimsQuiet=quietSnapshot!==undefined&&(quietSnapshot.receipt!==undefined||quietSnapshot.receiptSha256!==undefined||requiredSelectedVocalQuietClipIds!==undefined);
  const snapshotQuiet=snapshotClaimsQuiet?parseSelectedVocalQuietReplayReceipt(quietSnapshot!.receipt):null;
  if(snapshotClaimsQuiet&&(!snapshotQuiet||typeof quietSnapshot!.receiptSha256!=="string"||!/^[a-f0-9]{64}$/.test(quietSnapshot!.receiptSha256 as string)||
    JSON.stringify(snapshotQuiet.clips.map(c=>c.clipId))!==JSON.stringify(requiredSelectedVocalQuietClipIds)))return null;
  const structuralPlan=record(structuralSnapshot?.plan),claimsStructural=structuralPlan?.nativeStructuralVocalOutro!==undefined||structuralSnapshot?.sha256!==undefined||structuralSnapshot?.ids!==undefined;
  if(claimsStructural&&(!structuralPlan||typeof structuralSnapshot?.sha256!=="string"||!Array.isArray(structuralSnapshot?.ids)))return null;
  const claimsStructuredBass=structuralPlan?.nativeStructuredBassPreparation!==undefined||structuralSnapshot?.bassSha256!==undefined||structuralSnapshot?.bassClipId!==undefined;
  if(raw===undefined)return required.length||requiredQuiet.length||claimsStructural||claimsStructuredBass?null:maps;
  if(!Array.isArray(raw))return null;
  const seen=new Set<string>(),prepared=new Set<string>();
  for(const candidate of raw){
    const r=record(candidate),id=r?.clipId;
    const claimsPrepared=!!r&&Object.prototype.hasOwnProperty.call(r,"preparedRole");
    if(claimsPrepared&&(typeof id!=="string"||!id))return null;
    if(typeof id!=="string"||!liveClipIds.has(id))continue;
    if(seen.has(id)&&(claimsPrepared||prepared.has(id)))return null;
    seen.add(id);
    if(claimsPrepared)prepared.add(id);
    const map=parsePersistedClipTempoMap(candidate);
    if(claimsPrepared&&!map?.preparedRole)return null;
    if(map&&!maps.has(id))maps.set(id,map);
  }
  if(required.some(id=>!maps.get(id)?.preparedRole?.keptReplay))return null;
  const kept=[...maps.values()].flatMap(m=>m.preparedRole?.keptReplay?[m.preparedRole.keptReplay]:[]);
  if(kept.length){
    const first=kept[0]!;
    if(kept.some(k=>k.receiptSha256!==first.receiptSha256)||
      first.receipt.clips.some(c=>liveClipIds.has(c.clipId)&&!maps.get(c.clipId)?.preparedRole?.keptReplay))return null;
  }
  if(requiredQuiet.some(id=>!maps.get(id)?.preparedRole?.selectedVocalQuietReplay))return null;
  const quiet=[...maps.values()].flatMap(m=>m.preparedRole?.selectedVocalQuietReplay?[m.preparedRole.selectedVocalQuietReplay]:[]);
  if(quiet.length){
    const first=quiet[0]!;
    if(quietSnapshot&&(!snapshotQuiet||first.receiptSha256!==quietSnapshot.receiptSha256||
      JSON.stringify(first.receipt)!==JSON.stringify(snapshotQuiet)))return null;
    if(quiet.some(k=>k.receiptSha256!==first.receiptSha256)||
      first.receipt.clips.some(c=>liveClipIds.has(c.clipId)&&!maps.get(c.clipId)?.preparedRole?.selectedVocalQuietReplay))return null;
  }
  const structuralMarkers=raw.some(x=>record(record(x)?.preparedRole)?.structuralVocalOutroSha256!==undefined);
  if(claimsStructural||structuralMarkers){
    try{
      if(!claimsStructural)return null;
      const ids=structuralSnapshot!.ids as string[],all:PersistedClipTempoMap[]=[];
      if(ids.length!==5||new Set(ids).size!==5)return null;
      // Even a single prepared-range request must check the whole saved
      // structural receipt, not let an altered/missing sibling map hide.
      for(const id of ids){
        const hits=raw.filter(x=>record(x)?.clipId===id);
        if(hits.length!==1)return null;
        const parsed=parsePersistedClipTempoMap(hits[0]);if(!parsed)return null;all.push(parsed);
      }
      if(raw.some(x=>record(record(x)?.preparedRole)?.structuralVocalOutroSha256!==undefined&&!ids.includes(record(x)?.clipId as string)))return null;
      if(!structuralOutroSavedMapsMatch(structuralPlan as unknown as NativeRoleClockPlan,structuralSnapshot!.sha256 as string,ids,all,new Set(ids)))return null;
    }catch{return null;}
  }
  const bassMarkers=raw.filter(x=>record(record(x)?.preparedRole)?.structuredBassPreparationSha256!==undefined);
  if(claimsStructuredBass||bassMarkers.length){
    try{
      if(!claimsStructuredBass||!structuralPlan||!structuralPlan.nativeStructuredBassPreparation||typeof structuralSnapshot?.bassSha256!=="string"||
        !/^[a-f0-9]{64}$/.test(structuralSnapshot.bassSha256)||typeof structuralSnapshot.bassClipId!=="string"||
        bassMarkers.length!==1||record(bassMarkers[0])?.clipId!==structuralSnapshot.bassClipId||
        raw.filter(x=>record(x)?.clipId===structuralSnapshot.bassClipId).length!==1)return null;
      const plan=structuralPlan as unknown as NativeRoleClockPlan;
      const map=parsePersistedClipTempoMap(bassMarkers[0]),r=plan.roles.find(x=>x.role==="bass"),p=map?.preparedRole,pass=r?.passes[0];
      if(!validateNativeStructuredRhythm(plan)||!map||!p||!r||!pass||p.structuredBassPreparationSha256!==structuralSnapshot.bassSha256||
        r.native||r.renderMode!=="fused-bass-v1"||p.renderMode!==r.renderMode||map.sourceAssetId!==r.sourceId||
        map.sourceChecksumSha256!==r.sourceChecksumSha256||map.stemChecksumSha256!==r.stemChecksumSha256||
        map.uniformStretchRatio!==r.durationRatio||p.sourceFrames!==r.preparedSourceFrames||p.preparedFrames!==r.preparedOutputFrames||
        p.timelineStartFrame!==pass.timelineStartFrame||p.clipFrames!==pass.durationFrames||p.pitchSemitones!==r.pitchSemitones||!p.taper||map.sourceOffsetMs!==0)return null;
    }catch{return null;}
  }
  return maps;
}

export function clipTempoMapMatches(
  map: PersistedClipTempoMap,
  identity: ClipTempoMapIdentity,
): boolean {
  const sourceSpan = map.preparedRole ? map.preparedRole.sourceFrames/44.1 : map.points.at(-1)!.sourceMs;
  const outputSpan = map.points.at(-1)!.outputMs;
  return map.clipId === identity.clipId
    && map.remixTrackId === identity.remixTrackId
    && map.stemAssetId === identity.stemAssetId
    && map.sourceAssetId === identity.sourceAssetId
    && map.sourceChecksumSha256 === identity.sourceChecksumSha256
    && map.stemChecksumSha256 === identity.stemChecksumSha256
    && map.sourceOffsetMs === identity.sourceOffsetMs
    && map.timelineStartMs === identity.timelineStartMs
    && map.durationMs === identity.durationMs
    && map.sessionTempoBpm === identity.sessionTempoBpm
    && Math.abs(outputSpan - identity.durationMs) <= TIMING_TOLERANCE_MS
    && (map.preparedRole?.keptReplay||map.preparedRole?.selectedVocalQuietReplay?sourceSpan:map.sourceOffsetMs + sourceSpan) <= identity.stemDurationMs + (identity.stemDurationIsRounded ? SOURCE_DURATION_ROUNDING_TOLERANCE_MS : TIMING_TOLERANCE_MS);
}

export function localTempoSourceAtOutputMs(map: LocalTempoMap, outputMs: number): number {
  const points = map.points;
  if (outputMs <= points[0]!.outputMs) return points[0]!.sourceMs;
  if (outputMs >= points.at(-1)!.outputMs) return points.at(-1)!.sourceMs;
  let low = 0;
  let high = points.length - 1;
  while (low + 1 < high) {
    const middle = (low + high) >>> 1;
    if (points[middle]!.outputMs <= outputMs) low = middle;
    else high = middle;
  }
  const left = points[low]!;
  const right = points[high]!;
  const fraction = (outputMs - left.outputMs) / (right.outputMs - left.outputMs);
  return left.sourceMs + fraction * (right.sourceMs - left.sourceMs);
}

/** Build a bounded WSOLA window, including context so each preview chunk has
 * the same neighboring waveform evidence as the full-clip export. */
export function makeLocalTempoMapWindow(
  map: LocalTempoMap,
  sampleRate: number,
  outputStartMs: number,
  outputDurationMs: number,
  contextMs = 100,
): LocalTempoMapRenderWindow | null {
  if (!Number.isSafeInteger(sampleRate) || sampleRate < 8_000 || sampleRate > 192_000
    || !finite(outputStartMs) || !finite(outputDurationMs) || outputStartMs < 0 || outputDurationMs <= 0
    || !finite(contextMs) || contextMs < 0 || contextMs > 2_000) return null;
  if(map.preparedRole){
    const p=map.preparedRole;
    if(sampleRate!==44100||!p.keptReplay&&!p.selectedVocalQuietReplay&&map.uniformStretchRatio===undefined)return null;
    const start=Math.min(p.clipFrames,Math.round(outputStartMs*44.1));
    const projectedDuration=Math.round((p.timelineStartFrame+p.clipFrames)/44.1)-Math.round(p.timelineStartFrame/44.1);
    const requestedEnd=outputStartMs+outputDurationMs;
    const end=requestedEnd>=projectedDuration&&requestedEnd>=p.clipFrames/44.1-1?p.clipFrames:
      Math.min(p.clipFrames,Math.round(requestedEnd*44.1));
    if(end<=start)return null;
    if(p.keptReplay||p.selectedVocalQuietReplay)return {inputStartFrame:0,inputEndFrame:p.sourceFrames,outputStartFrame:start,outputEndFrame:end,
      renderMap:[{inputFrame:0,outputFrame:0},{inputFrame:p.sourceFrames,outputFrame:p.preparedFrames}],
      cropStartFrame:start,cropEndFrame:end,preparedRole:p};
    if(!p.taper)return {inputStartFrame:start,inputEndFrame:end,outputStartFrame:start,outputEndFrame:end,
      renderMap:[{inputFrame:0,outputFrame:0},{inputFrame:end-start,outputFrame:end-start}],
      cropStartFrame:0,cropEndFrame:end-start,uniformStretchRatio:1};
    return {inputStartFrame:0,inputEndFrame:p.sourceFrames,outputStartFrame:start,outputEndFrame:end,
      renderMap:[{inputFrame:0,outputFrame:0},{inputFrame:p.sourceFrames,outputFrame:p.preparedFrames}],
      cropStartFrame:start,cropEndFrame:end,uniformStretchRatio:map.uniformStretchRatio,preparedRole:p};
  }
  const totalOutputFrames = Math.round(map.points.at(-1)!.outputMs * sampleRate / 1_000);
  const outputStartFrame = Math.max(0, Math.min(totalOutputFrames, Math.round(outputStartMs * sampleRate / 1_000)));
  const outputEndFrame = Math.max(outputStartFrame, Math.min(
    totalOutputFrames,
    Math.round((outputStartMs + outputDurationMs) * sampleRate / 1_000),
  ));
  if (outputEndFrame <= outputStartFrame) return null;

  const contextFrames = Math.round(contextMs * sampleRate / 1_000);
  const windowOutputStart = Math.max(0, outputStartFrame - contextFrames);
  const windowOutputEnd = Math.min(totalOutputFrames, outputEndFrame + contextFrames);
  const mapAtFrame = (frame: number) => localTempoSourceAtOutputMs(map, frame * 1_000 / sampleRate);
  const inputStartFrame = Math.max(0, Math.round(mapAtFrame(windowOutputStart) * sampleRate / 1_000));
  // At the complete map endpoint, round the measured source endpoint
  // directly. Inverting an already-rounded output frame can move the
  // source boundary by one sample and alter WSOLA on a cropped repeat.
  const inputEndFrame = Math.round((windowOutputEnd===totalOutputFrames
    ?map.points.at(-1)!.sourceMs:mapAtFrame(windowOutputEnd))*sampleRate/1_000);
  if (inputEndFrame <= inputStartFrame) return null;

  const anchors = [
    { outputFrame: windowOutputStart, inputFrame: inputStartFrame },
    ...map.points.slice(1, -1).flatMap((point) => {
      const pointOutputFrame = Math.round(point.outputMs * sampleRate / 1_000);
      if (pointOutputFrame <= windowOutputStart || pointOutputFrame >= windowOutputEnd) return [];
      return [{
        outputFrame: pointOutputFrame,
        inputFrame: Math.round(point.sourceMs * sampleRate / 1_000),
      }];
    }),
    { outputFrame: windowOutputEnd, inputFrame: inputEndFrame },
  ];
  const renderMap: TimeStretchMapPoint[] = [];
  for (const anchor of anchors) {
    const point = {
      outputFrame: anchor.outputFrame - windowOutputStart,
      inputFrame: anchor.inputFrame - inputStartFrame,
    };
    const previous = renderMap.at(-1);
    if (previous && (point.outputFrame <= previous.outputFrame || point.inputFrame <= previous.inputFrame)) continue;
    renderMap.push(point);
  }
  const inputFrames = inputEndFrame - inputStartFrame;
  const outputFrames = windowOutputEnd - windowOutputStart;
  if (renderMap.length < 2) return null;
  const previous = renderMap.at(-2)!;
  if (outputFrames <= previous.outputFrame || inputFrames <= previous.inputFrame) return null;
  renderMap[0] = { outputFrame: 0, inputFrame: 0 };
  renderMap[renderMap.length - 1] = { outputFrame: outputFrames, inputFrame: inputFrames };

  return {
    inputStartFrame,
    inputEndFrame,
    outputStartFrame,
    outputEndFrame,
    renderMap,
    cropStartFrame: outputStartFrame - windowOutputStart,
    cropEndFrame: outputEndFrame - windowOutputStart,
    ...(map.uniformStretchRatio!==undefined&&windowOutputStart===0&&windowOutputEnd===totalOutputFrames
      ?{uniformStretchRatio:map.uniformStretchRatio}:{}),
  };
}

/** Reconcile a legacy whole uniform tempo map's integer-millisecond endpoint
 * with the verified decoded source. Only a sub-millisecond source shortfall is
 * permitted. Render the actual samples; leave timeline-end padding to the
 * arrangement mixer. Never stretch or synthesize an extra tail to fill it.
 */
export function reconcileRoundedUniformSourceEnd(
  window:LocalTempoMapRenderWindow, actualInputFrames:number, sampleRate:number,
): LocalTempoMapRenderWindow|null {
  const ratio=window.uniformStretchRatio;
  if(ratio===undefined || window.inputStartFrame!==0 || window.outputStartFrame!==0
    || window.cropStartFrame!==0 || window.cropEndFrame!==window.renderMap.at(-1)?.outputFrame
    || !Number.isSafeInteger(actualInputFrames) || actualInputFrames<=0
    || actualInputFrames>window.inputEndFrame || window.inputEndFrame-actualInputFrames>Math.round(sampleRate/1000))return null;
  const out=Math.round(actualInputFrames*ratio);
  if(out<=0||out>window.cropEndFrame || window.cropEndFrame-out>Math.ceil(sampleRate*ratio/1000)+2)return null;
  return {...window,inputEndFrame:actualInputFrames,outputEndFrame:out,cropEndFrame:out,
    renderMap:[{outputFrame:0,inputFrame:0},{outputFrame:out,inputFrame:actualInputFrames}]};
}

/** Apply a previously bounded source window and return only its requested
 * output frames. The caller owns WAV decode/range access; both browser preview
 * and the export worker use this exact renderer. */
export function renderLocalTempoMapRange(
  sourceWindow: Float32Array,
  sampleRate: number,
  window: LocalTempoMapRenderWindow,
  explicitPitchSemitones = 0,
): Float32Array | null {
  if(window.preparedRole){
    const p=window.preparedRole;
    if(p.keptReplay){
      const k=p.keptReplay,c=k.receipt.clips.find(x=>x.clipId===k.clipId);
      if(!c||sampleRate!==44100||explicitPitchSemitones!==p.pitchSemitones||sourceWindow.length!==p.sourceFrames*2)return null;
      return replayKeptLeadClip(k.receipt,k.clipId,{sourceAssetId:c.sourceAssetId,stemAssetId:c.stemAssetId,
        sourceChecksum:c.sourceChecksum,stemChecksum:c.stemChecksum,pcm:sourceWindow},window.cropStartFrame,window.cropEndFrame);
    }
    if(p.selectedVocalQuietReplay){
      const k=p.selectedVocalQuietReplay,c=k.receipt.clips.find(x=>x.clipId===k.clipId);
      if(!c||sampleRate!==44100||explicitPitchSemitones!==0||sourceWindow.length!==p.sourceFrames*2)return null;
      return replaySelectedVocalQuietClip(k.receipt,k.clipId,{sourceId:c.sourceId,stemAssetId:c.stemAssetId,
        sourceChecksumSha256:c.sourceChecksumSha256,stemChecksumSha256:c.stemChecksumSha256,pcm:sourceWindow},window.cropStartFrame,window.cropEndFrame);
    }
    if(sampleRate!==44100||window.uniformStretchRatio===undefined||explicitPitchSemitones!==p.pitchSemitones
      ||sourceWindow.length!==p.sourceFrames*2)return null;
    const prepared=prepareWholeRoleSource(sourceWindow,window.uniformStretchRatio,p.pitchSemitones,p.renderMode,p.warpPoints,p.quietPhraseRotation);
    return cropPreparedRole(prepared,p,window.cropStartFrame,window.cropEndFrame);
  }
  const inputFrames = window.inputEndFrame - window.inputStartFrame;
  const outputFrames = window.renderMap.at(-1)!.outputFrame;
  if (sourceWindow.length !== inputFrames * 2 || inputFrames <= 0 || outputFrames <= 0) return null;
  // Never turn a formerly uniform render into a different anchored WSOLA
  // performance merely because the saved UI timeline rounded the endpoint.
  // Bounded preview chunks still use their contextual anchors.
  const stretched=window.uniformStretchRatio===undefined
    ?timeStretch(sourceWindow,outputFrames/inputFrames,sampleRate,window.renderMap)
    :timeStretch(sourceWindow,window.uniformStretchRatio,sampleRate);
  const from = window.cropStartFrame * 2;
  const to = window.cropEndFrame * 2;
  if (from < 0 || to <= from || to-stretched.length>(window.uniformStretchRatio===undefined?0:4))return null;
  // Apply the same length-preserving pitch transform as the Instant Mashups
  // preview, before cropping the rendered window. Export uses the whole clip.
  const pitched = explicitPitchSemitones === 0 ? stretched : pitchShift(stretched, explicitPitchSemitones, sampleRate);
  if(to<=pitched.length)return pitched.slice(from,to);
  // Only the sub-frame disagreement between rounded source and output clocks
  // is padded; never fabricate missing musical audio.
  const rounded=new Float32Array(to-from);
  rounded.set(pitched.subarray(from));return rounded;
}

export function renderLocalTempoMapWhole(
  source: Float32Array,
  sampleRate: number,
  map: LocalTempoMap,
): Float32Array | null {
  const window = makeLocalTempoMapWindow(map, sampleRate, 0, map.points.at(-1)!.outputMs, 0);
  if (!window || window.inputStartFrame !== 0 || window.inputEndFrame * 2 > source.length) return null;
  return renderLocalTempoMapRange(
    source.subarray(0, window.inputEndFrame * 2),
    sampleRate,
    window,
  );
}

export function createPersistedClipTempoMap(input: {
  clipId: string;
  remixTrackId: string;
  stemAssetId: string;
  sourceAssetId: string;
  sourceChecksumSha256: string;
  stemChecksumSha256: string;
  sourceOffsetMs: number;
  timelineStartMs: number;
  durationMs: number;
  sessionTempoBpm: number;
  baseStretchRatio: number;
  map: LocalTempoMap;
}): PersistedClipTempoMap | null {
  return parsePersistedClipTempoMap({
    ...input.map,
    format: FORMAT,
    clipId: input.clipId,
    remixTrackId: input.remixTrackId,
    stemAssetId: input.stemAssetId,
    sourceAssetId: input.sourceAssetId,
    sourceChecksumSha256: input.sourceChecksumSha256,
    stemChecksumSha256: input.stemChecksumSha256,
    sourceOffsetMs: input.sourceOffsetMs,
    timelineStartMs: input.timelineStartMs,
    durationMs: input.durationMs,
    sessionTempoBpm: input.sessionTempoBpm,
    baseStretchRatio: input.baseStretchRatio,
  });
}


/** Prepare once, then use the same sample positions for every repeat/crop. */
export function prepareWholeRoleSource(source:Float32Array,ratio:number,pitch:number,mode?:PreparedRoleRenderMode,warpPoints?:readonly TimeStretchMapPoint[],quietPhraseRotation?:QuietPhraseRotation):Float32Array{
  if(quietPhraseRotation!==undefined){if(mode!==undefined||warpPoints!==undefined||pitch!==0||source.length/2<44100*45||source.length/2>44100*300)throw Error("Invalid local vocal phrase transform.");const base=ratio===1?source:timeStretch(source,ratio,44100);const shifted=reconstructQuietPhraseRotation(source,base,ratio,quietPhraseRotation);if(!shifted)throw Error("The saved local vocal phrase boundaries are no longer verified quiet.");return shifted;}
  if(mode===VOCAL_INTENSITY_CLOCK_MODE){if(warpPoints!==undefined||!vocalIntensityClockEligible(ratio,pitch)||source.length/2<44100*45||source.length/2>44100*300)throw Error("Invalid vocal intensity clock transform.");const result=restoreVocalIntensityEnvelope(source,protectedSpectralClockStretch(source,ratio,44100).pcm,ratio);if(!result)throw Error("Vocal intensity envelope could not be reconstructed.");return result;}
  if(mode===FUSED_INSTRUMENT_SPECTRAL_MODE){if(warpPoints!==undefined||!fusedInstrumentSpectralEligible(ratio,pitch))throw Error("Invalid fused Instruments spectral transform.");const frames=Math.round(source.length/2*ratio),expanded=protectedSpectralClockStretch(source,ratio*2**(pitch/12),44100).pcm;return resampleBuffer(expanded,expanded.length/2,frames);}
  if(mode===PROTECTED_SPECTRAL_CLOCK_MODE){if(warpPoints!==undefined||!protectedSpectralClockEligible(ratio,pitch))throw Error("Invalid protected spectral role transform.");return protectedSpectralClockStretch(source,ratio,44100).pcm;}
  if(mode===VARIABLE_DRUM_RENDER_MODE){if(pitch!==0||!warpPoints||!validVariableClockPoints(warpPoints,source.length/2,Math.round(source.length/2*ratio)))throw Error("Invalid verified variable drum map.");return timeStretchMappedDrumAttacks(source,ratio,44100,warpPoints);}
  if(warpPoints!==undefined)throw Error("Unexpected variable drum map.");
  if(mode===TRIPLET_DRUM_LEVEL_MODE){if(!tripletDrumLevelEligible(ratio,pitch))throw Error("Invalid triplet drum level preparation.");return prepareTripletDrumLevel(source,ratio).pcm;}
  if(mode===DRUM_SOURCE_ATTACK_GAIN_MODE){if(!drumSourceAttackGainEligible(ratio,pitch))throw Error("Invalid source attack gain transform.");const result=restoreDrumSourceAttackGain(source,timeStretch(source,ratio,44100),ratio);if(!result||!drumSourceAttackGainAccepted(result.evidence))throw Error("Source attack gain could not be reconstructed.");return result.pcm;}
  if(mode===DRUM_ATTACK_RENDER_MODE){if(!drumAttackTransformEligible(ratio,pitch))throw Error("Invalid drum attack transform.");return timeStretchDrumAttacks(source,ratio,44100);}
  if(mode===DRUM_SELECTIVE_HIGH_ATTACK_MODE){if(!drumAttackTransformEligible(ratio,pitch))throw Error("Invalid selective high drum attack transform.");return prepareSelectiveHighDrumAttacks(source,ratio).pcm;}
  if(mode===FUSED_VOCAL_RENDER_MODE){if(!fusedVocalTransformEligible(ratio,pitch)||source.length<2||source.length%2)throw Error("Invalid fused vocal transform.");const frames=Math.round(source.length/2*ratio),expanded=timeStretch(source,ratio*2**(pitch/12),44100);return resampleBuffer(expanded,expanded.length/2,frames);}
  if(mode==="bass-source-envelope-v1"||mode==="bass-source-envelope-v2"){if(!bassSourceEnvelopeEligible(ratio,pitch))throw Error("Invalid bass source-envelope transform.");return restoreBassSourceEnvelope(source,timeStretch(source,ratio,44100,undefined,"bass"),ratio,mode==="bass-source-envelope-v2"?"v2":"v1");}
  if(mode!==undefined){
    if(mode!=="fused-bass-v1"||!fusedBassTransformEligible(ratio,pitch)||source.length<2||source.length%2)
      throw Error("Invalid fused bass transform.");
    const frames=Math.round(source.length/2*ratio);
    // One coherent WSOLA search, then the same sinc resampler used by the
    // legacy pitch shift. Exact original source span and planned output frames.
    const expanded=timeStretch(source,ratio*2**(pitch/12),44100,undefined,"bass");
    return resampleBuffer(expanded,expanded.length/2,frames);
  }
  const stretched=ratio===1?source:timeStretch(source,ratio,44100);
  return pitch===0?stretched:pitchShift(stretched,pitch,44100);
}
/** Map clip-relative preview ranges to the exact whole prepared source.
 * The browser still schedules the returned range relative to its own clip. */
export function preparedRoleSourceRange(p:PreparedRoleExtent,start:number,end:number):{from:number;to:number}|null{
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>p.clipFrames||
    !Number.isSafeInteger(p.preparedFrames)||!Number.isSafeInteger(p.clipFrames)||p.clipFrames>p.preparedFrames)return null;
  if(p.nativeRepeatStartFrame!==undefined){
    const at=p.nativeRepeatStartFrame;
    if(!Number.isSafeInteger(at)||at<=0||at+p.clipFrames>p.preparedFrames||p.sourceFrames!==p.preparedFrames||p.pitchSemitones!==0||!p.taper||p.draftSlice||p.renderMode!==undefined||p.warpPoints||p.quietPhraseRotation||p.keptReplay||p.selectedVocalQuietReplay)return null;
    return {from:at+start,to:at+end};
  }
  const at=p.draftSlice?.startFrame??0,parent=p.draftSlice?.parentClipFrames??p.clipFrames;
  if(!Number.isSafeInteger(at)||!Number.isSafeInteger(parent)||at<0||parent>p.preparedFrames||at+p.clipFrames>parent||
    p.draftSlice&&(!p.taper||p.renderMode!==undefined&&p.renderMode!==FUSED_VOCAL_RENDER_MODE&&p.renderMode!==VOCAL_INTENSITY_CLOCK_MODE||parent<=p.clipFrames))return null;
  return {from:at+start,to:at+end};
}
export function cropPreparedRole(prepared:Float32Array,p:PreparedRoleExtent,start:number,end:number):Float32Array|null{
  const range=preparedRoleSourceRange(p,start,end);
  if(!range||prepared.length!==p.preparedFrames*2)return null;
  return taperPreparedRoleRange(prepared.slice(range.from*2,range.to*2),p,start,end);
}
/** Apply the exact whole-clip edge gain to an already bounded, owned range.
 * Disk-backed preview ranges must use the same frame origin as the mixer. */
export function taperPreparedRoleRange(out:Float32Array,p:PreparedRoleExtent,start:number,end:number):Float32Array|null{
  const range=preparedRoleSourceRange(p,start,end);
  if(!range||out.length!==(end-start)*2)return null;
  if(p.taper)for(let i=0;i<out.length;i+=2){
    const at=p.nativeRepeatStartFrame===undefined?range.from+i/2:start+i/2,parent=p.draftSlice?.parentClipFrames??p.clipFrames;
    const g=Math.max(0,Math.min(1,at/(.008*44100),(parent-1-at)/(.008*44100)));
    out[i]=out[i]!*g;out[i+1]=out[i+1]!*g;
  }
  return out;
}

/** Persisted preparation versions may only reconstruct the intended role. */
export function preparedRoleModeMatchesStem(mode:PreparedRoleRenderMode|undefined,role:string):boolean{
  if(mode===undefined)return true;
  if(mode===FUSED_INSTRUMENT_SPECTRAL_MODE)return role==="other";
  if(mode===PROTECTED_SPECTRAL_CLOCK_MODE)return role==="bass"||role==="other";
  if(mode===TRIPLET_DRUM_LEVEL_MODE||isDrumAttackRenderMode(mode)||mode===DRUM_SOURCE_ATTACK_GAIN_MODE||mode===VARIABLE_DRUM_RENDER_MODE)return role==="drums";
  if(mode===FUSED_VOCAL_RENDER_MODE||mode===VOCAL_INTENSITY_CLOCK_MODE)return role==="vocals";
  return (mode==="fused-bass-v1"||mode==="bass-source-envelope-v1"||mode==="bass-source-envelope-v2")&&role==="bass";
}
