import {boundDiscoveryVocalPitch,type DiscoveryVocalPitchDirection,type DiscoveryVocalPitchEvidence,type DiscoveryVocalPitchTarget} from "./discovery-vocal-pitch";
export {boundDiscoveryVocalPitch,type DiscoveryVocalPitchDirection,type DiscoveryVocalPitchEvidence,type DiscoveryVocalPitchTarget} from "./discovery-vocal-pitch";
import {boundDiscoveryVocalRole,type DiscoveryVocalRoleEvidence} from "./discovery-vocal-role";
import {boundDiscoveryDrumTexture,describeDiscoveryDrumTexture,discoveryDrumTextureDistance,type DiscoveryDrumTextureEvidence,type DrumTextureRelation} from "./discovery-drum-texture";
export {boundDiscoveryDrumTexture,discoveryDrumTextureComparable} from "./discovery-drum-texture";
import { normaliseMusicalKey, type MusicalKey } from "../types/musical-key";
import { bindIsolatedDrumTempoToStem, isHalfDoubleTempoPair, liveStemTempoStretchRatio, selectLiveTempoAnalysis, tempoCompatibility, type LiveTempoAnalysisInput } from "./session-logic";

export type CamelotMode = "A" | "B";
export type CamelotCell = {
  code: `${number}${CamelotMode}`;
  number: number;
  mode: CamelotMode;
  key: MusicalKey;
};

const MAJOR_TONICS = ["B", "F#", "C#", "G#", "D#", "A#", "F", "C", "G", "D", "A", "E"] as const;
const MINOR_TONICS = ["G#", "D#", "A#", "F", "C", "G", "D", "A", "E", "B", "F#", "C#"] as const;

export const CAMELOT_CELLS: CamelotCell[] = Array.from({ length: 12 }, (_, index) => {
  const number = index + 1;
  const major = `${MAJOR_TONICS[index]} major` as MusicalKey;
  const minor = `${MINOR_TONICS[index]} minor` as MusicalKey;
  return [
    { code: `${number}A` as const, number, mode: "A" as const, key: minor },
    { code: `${number}B` as const, number, mode: "B" as const, key: major },
  ];
}).flat();

const CODE_BY_KEY = new Map(CAMELOT_CELLS.map(({ key, code }) => [key, code]));

export function camelotCodeForKey(value: unknown): CamelotCell["code"] | null {
  const key = normaliseMusicalKey(value);
  return key === null ? null : CODE_BY_KEY.get(key) ?? null;
}

/** Same Camelot slot, its two neighbors, and its relative major/minor. */
export function camelotCompatibleCodes(code: string | null): CamelotCell["code"][] {
  if (code === null || !/^(?:[1-9]|1[0-2])[AB]$/.test(code)) return [];
  const number = Number(code.slice(0, -1));
  const mode = code.slice(-1) as CamelotMode;
  const relativeMode: CamelotMode = mode === "A" ? "B" : "A";
  const previous = ((number + 10) % 12) + 1;
  const next = (number % 12) + 1;
  return [
    code as CamelotCell["code"],
    `${number}${relativeMode}` as CamelotCell["code"],
    `${previous}${mode}` as CamelotCell["code"],
    `${next}${mode}` as CamelotCell["code"],
  ];
}


export type DiscoveryEvidence = {
  key: string | null;
  keyConfidence?: number | null;
  bpm?: number | null;
  bpmConfidence?: number | null;
  manualTempo?: boolean;
  tempoSource?: "isolated-drums" | "full-mix";
  /** Independently confident, exact selected drum and full-mix estimates disagree. */
  tempoConflict?: DiscoveryTempoConflict;
  vocalRole?: DiscoveryVocalRoleEvidence | null;
  drumTexture?: DiscoveryDrumTextureEvidence | null;
};
export type DiscoveryTempoConflict = { mixedBpm:number; isolatedBpm:number; relation:"half-double"|"disagree" };
export type DiscoveryDrumTextureTarget={trackId:string;stemId:string;identity:{sourceId?:string|null;stemChecksumSha256?:string;separationJobId?:string;frames?:number};requireCurrentBank?:boolean};
export type DiscoveryTrack = DiscoveryEvidence & { id: string; title: string; artist: string; drumTextureTarget?:DiscoveryDrumTextureTarget; contextualDrumTextureEligible?:boolean; vocalPitchTarget?:DiscoveryVocalPitchTarget; vocalPitch?:DiscoveryVocalPitchEvidence|null };
export type DiscoveryTempo = "close" | "half-double" | "adapt" | "wide" | "unknown";
export type DiscoveryRoleFocus = "any" | "vocal" | "backing" | "drums";
export type DiscoveryDrumTextureDirection="closer"|"contrast"|"none";
export type DiscoveryKey = "supported" | "adaptable" | "tentative" | "unknown";
export type DiscoveryKeyProjection = { semitones: number | null; targetKey: MusicalKey | null };
export type DiscoveryCandidate<T extends DiscoveryTrack> = T & {
  tempo: DiscoveryTempo;
  harmonic: DiscoveryKey;
  tempoLabel: string;
  keyLabel: string;
  vocalRoleLabel?: string;
  vocalPitchLabel?: string;
  drumTextureLabel?: string;
  drumTextureRelation?: DrumTextureRelation;
  /** A descriptive source-role tie-break, separate from key/tempo fit. */
  contextualTextureLabel?: string;
  /** Normalized, source-time texture distance; not a musical quality score. */
  contextualTextureDistance?: number;
  projectedKey?: MusicalKey;
  projectedSemitones?: number;
};

export const hasDiscoveryConfidence = (value: number | null | undefined): boolean =>
  typeof value === "number" && Number.isFinite(value) && value >= 0.5 && value <= 1;
const validBpm = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 40 && value <= 300;

export function describeDiscoveryTempo(lead: DiscoveryEvidence, candidate: DiscoveryEvidence): { tempo: DiscoveryTempo; label: string } {
  const conflict=lead.tempoConflict??candidate.tempoConflict;
  if(conflict){
    const mixed=Math.round(conflict.mixedBpm*10)/10,drums=Math.round(conflict.isolatedBpm*10)/10;
    return {tempo:"unknown",label:`${lead.tempoConflict?"Current rhythm: ":""}${conflict.relation==="half-double"?"Half/double meter uncertain":"Tempo estimates disagree"} (${mixed} vs ${drums} BPM) · audition`};
  }
  if (!validBpm(lead.bpm) || !validBpm(candidate.bpm)
    || !hasDiscoveryConfidence(lead.bpmConfidence) || !hasDiscoveryConfidence(candidate.bpmConfidence)) {
    return { tempo: "unknown", label: "Tempo uncertain" };
  }
  const bpm = `${Math.round(candidate.bpm * 10) / 10} BPM${candidate.manualTempo ? " (set)" : candidate.tempoSource==="isolated-drums" ? " (measured drums)" : ""}`;
  if (isHalfDoubleTempoPair(lead.bpm, candidate.bpm)) return { tempo: "half-double", label: `${bpm} · half/double pulse, audition` };
  if (tempoCompatibility(lead.bpm, candidate.bpm).compatible && Math.abs(candidate.bpm/lead.bpm-1)<=.05) return { tempo: "close", label: `${bpm} · close tempo` };
  if (liveStemTempoStretchRatio(lead.bpm, candidate.bpm) !== null) return { tempo: "adapt", label: `${bpm} · tempo adaptation` };
  return { tempo: "wide", label: `${bpm} · larger tempo change` };
}

/**
 * Rank a browsable shortlist, not a new alignment or automated mashup.
 * A chosen Camelot cell is an explicit filter, never proof of compatibility
 * with the current playback. The default uses the current reference only if
 * its key is supported; otherwise keep rhythm-first discovery available.
 * Unknown candidate keys remain discoverable in the default search.
 */
export function rankCamelotDiscovery<T extends DiscoveryTrack>(input: {
  lead: DiscoveryEvidence; tracks: readonly T[]; currentTrackId?: string;
  chosenCode: string | null;
  roleFocus?: DiscoveryRoleFocus;
  /** Caller has the complete identity of the currently selected audible drum role. */
  contextualDrumTexture?: boolean;
  drumTextureDirection?:DiscoveryDrumTextureDirection;
  vocalPitchDirection?:DiscoveryVocalPitchDirection;
  /** Actual active player key resolver, supplied only when correction is enabled and available. */
  projectKey?: (sourceKey: string) => DiscoveryKeyProjection;
}): DiscoveryCandidate<T>[] {
  const currentCode = camelotCodeForKey(input.lead.key);
  const supportedLead = currentCode !== null && hasDiscoveryConfidence(input.lead.keyConfidence);
  const focus = input.chosenCode ?? (supportedLead ? currentCode : null);
  const neighbors = new Set(camelotCompatibleCodes(focus));
  const wantsTexture=input.roleFocus==="drums"||input.contextualDrumTexture===true&&(input.roleFocus===undefined||input.roleFocus==="any");
  const contextualReference=wantsTexture&&input.chosenCode===null
    &&(input.roleFocus==="drums"||!input.lead.manualTempo)
    ? boundDiscoveryDrumTexture(input.lead.drumTexture,input.lead.drumTexture?.stemAssetId):null;
  type Ranked = { row: DiscoveryCandidate<T>; tier: number; keyOrder: number; roleOrder: number; contextOrder:number; index: number };
  const result: Ranked[] = [];
  for (const [index, track] of input.tracks.entries()) {
    if (track.id === input.currentTrackId) continue;
    const code = camelotCodeForKey(track.key);
    // A user-selected wheel neighborhood is strict. In the automatic
    // shortlist, an unknown key is exploratory rather than silently lost.
    if (input.chosenCode !== null && (code === null || !neighbors.has(code))) continue;
    const sourceSupported = code !== null && hasDiscoveryConfidence(track.keyConfidence);
    const sourceNeighbor = code !== null && neighbors.has(code);
    // Manual wheel browsing is deliberately a filter on the original key.
    // Only the actual enabled player mode may provide an audition projection.
    // A mode cannot change major into minor, nor guarantee a chord sequence.
    const projection = input.chosenCode === null && supportedLead && sourceSupported && track.key
      ? input.projectKey?.(track.key) : undefined;
    const targetCode = projection ? camelotCodeForKey(projection.targetKey) : null;
    const projectedShift = projection?.semitones;
    const validProjection = targetCode !== null && typeof projectedShift === "number"
      && Number.isInteger(projectedShift) && Math.abs(projectedShift) <= 6;
    const targetNeighbor = validProjection && neighbors.has(targetCode!);
    const boundedAdaptation = targetNeighbor && projectedShift !== 0 && Math.abs(projectedShift!) <= 3;
    // Do not widen automatic discovery merely because key correction exists.
    // At most three semitones is a useful conservative exploration candidate.
    // A native neighbor shifted out of the neighborhood remains visible but
    // must no longer be called a supported match.
    if (focus !== null && sourceSupported && !sourceNeighbor && !boundedAdaptation) continue;
    const harmonic: DiscoveryKey = boundedAdaptation ? "adaptable"
      : sourceNeighbor && sourceSupported && (input.chosenCode !== null || supportedLead)
        ? projection && (!validProjection || !targetNeighbor || projectedShift !== 0) ? "tentative" : "supported"
        : (sourceNeighbor || (code !== null && !sourceSupported)) ? "tentative" : "unknown";
    const pitchLabel = validProjection
      ? `${projectedShift! > 0 ? "+" : ""}${projectedShift} st → ${projection!.targetKey}` : null;
    const keyLabel = harmonic === "adaptable"
      ? `Key mode: ${pitchLabel} · audition`
      : harmonic === "supported"
        ? input.chosenCode !== null ? "Chosen key neighborhood" : "Supported key neighborhood"
        : harmonic === "tentative"
          ? projection ? pitchLabel ? `Key mode: ${pitchLabel} · compatibility unverified` : "Key correction unverified"
            : "Key estimate uncertain"
          : "Key relationship unknown";
    const { tempo, label: tempoLabel } = describeDiscoveryTempo(input.lead, track);
    // Native supported candidates still win. A bounded pitch adaptation is
    // not equal to a native fit, and cannot justify a large rate change.
    const tier = tempo === "wide" ? 7
      : harmonic === "supported" ? ({ close: 0, "half-double": 1, adapt: 2, unknown: 4 } as const)[tempo]
      : harmonic === "adaptable" ? ({close:2.5,"half-double":3.5,adapt:5.5,unknown:6.5} as const)[tempo]
      : ({ close: 3, "half-double": 3, adapt: 5, unknown: 6 } as const)[tempo];
    const role=track.vocalRole;
    // A role preference is an audition hint within the same key/tempo tier;
    // it never widens the wheel, hides sparse/unknown sources or changes playback.
    const drumTexture=input.roleFocus==="drums"?describeDiscoveryDrumTexture(input.lead.drumTexture,track.drumTexture):null;
    const roleOrder=input.roleFocus==="drums"?0:input.roleFocus==="vocal"?(role?.status==="substantial"?0:role?.status==="sparse"?2:1):input.roleFocus==="backing"?(role?.status==="sparse"?0:role?.status==="substantial"?2:1):0;
    const contextualCandidate=contextualReference&&(input.roleFocus==="drums"||track.contextualDrumTextureEligible===true)
      ?boundDiscoveryDrumTexture(track.drumTexture,track.drumTexture?.stemAssetId):null;
    const contextualTextureDistance=contextualCandidate?discoveryDrumTextureDistance(contextualReference,contextualCandidate):null;
    const contextualTextureLabel=contextualTextureDistance===null?undefined:
      `Measured source-texture distance ${contextualTextureDistance.toFixed(2)} / 1.00 · lower is closer`;
    const textureDirection=input.drumTextureDirection??"closer";
    const contextOrder=textureDirection==="none"?0:contextualTextureDistance===null?2:textureDirection==="contrast"?1-contextualTextureDistance:contextualTextureDistance;
    const vocalRoleLabel=role?`${role.status==="sparse"?"Sparse":role.status==="substantial"?"Substantial":"Mixed"} vocal-role signal (${Math.round(role.fraction*100)}% of active original windows)`:undefined;
    result.push({ row: { ...track, tempo, harmonic, tempoLabel, keyLabel,...(vocalRoleLabel?{vocalRoleLabel}:{}),...(drumTexture?{drumTextureLabel:drumTexture.label,drumTextureRelation:drumTexture.relation}:{}),...(contextualTextureLabel?{contextualTextureLabel,contextualTextureDistance:contextualTextureDistance!}:{}),
      ...(validProjection ? {projectedKey:projection!.targetKey!,projectedSemitones:projectedShift!}: {}) }, tier,
      keyOrder: focus !== null && (validProjection ? targetCode : code) === focus ? 0 : code !== null ? 1 : 2, roleOrder, contextOrder,index });
  }
  result.sort((a, b) => a.tier - b.tier || a.keyOrder - b.keyOrder || a.roleOrder - b.roleOrder || a.contextOrder - b.contextOrder || a.index - b.index);
  const direction=input.vocalPitchDirection??"off";
  if(direction!=="off"&&input.chosenCode===null&&(input.roleFocus==="vocal"||input.roleFocus==="backing")){
   // Unknown slots do not move; only independently measured candidates in an
   // identical existing tier/key/role/context group may exchange positions.
   for(let i=0;i<result.length;){
    let j=i+1;const a=result[i]!;
    while(j<result.length&&result[j]!.tier===a.tier&&result[j]!.keyOrder===a.keyOrder&&result[j]!.roleOrder===a.roleOrder&&result[j]!.contextOrder===a.contextOrder)j++;
    const measured:{slot:number;item:Ranked;fraction:number}[]=[];
    for(let k=i;k<j;k++){const item=result[k]!,e=boundDiscoveryVocalPitch(item.row.vocalPitch,item.row.vocalPitchTarget);if(e){const fraction=e.voicedFrames/e.frameCount;item.row.vocalPitchLabel=`Measured pitched Vocal activity ${Math.round(fraction*100)}%`;measured.push({slot:k,item,fraction});}}
    const sorted=[...measured].sort((x,y)=>(direction==="more"?y.fraction-x.fraction:x.fraction-y.fraction)||x.slot-y.slot);
    measured.forEach((x,k)=>{result[x.slot]=sorted[k]!.item;});i=j;
   }
  }
  return result.map(x=>x.row);
}

/** A strong independent isolated drum estimate can contradict an already
 * confident mixed estimate even when the live playback resolver reasonably
 * keeps its current master. Discovery must not turn that conflict into a
 * confident recommendation. Reuse the actual isolated validator and previous
 * selected-tempo rules; never infer a missing tempo or alter the player clock. */
export function discoveryTempoConflict(analysis:Partial<LiveTempoAnalysisInput>|null|undefined,selectedDrumStemId:string|null|undefined):DiscoveryTempoConflict|undefined{
  if(!analysis||!validBpm(analysis.bpm)||!hasDiscoveryConfidence(analysis.bpmConfidence))return undefined;
  const isolated=bindIsolatedDrumTempoToStem({bpm:null,isolatedDrumTempo:analysis.isolatedDrumTempo},selectedDrumStemId).isolatedDrumTempo;
  if(!isolated||!(/^[a-f0-9]{64}$/.test(isolated.sourceChecksumSha256)&&/^[a-f0-9]{64}$/.test(isolated.stemChecksumSha256))||isolated.sourceChecksumSha256===isolated.stemChecksumSha256)return undefined;
  const checked=selectLiveTempoAnalysis({bpm:null,isolatedDrumTempo:isolated});
  if(checked.evidenceSource!=="isolated-drums"||!validBpm(checked.bpm)||!hasDiscoveryConfidence(checked.bpmConfidence)||Math.abs(checked.bpm-analysis.bpm)/analysis.bpm<=.04)return undefined;
  return {mixedBpm:analysis.bpm,isolatedBpm:checked.bpm,relation:isHalfDoubleTempoPair(analysis.bpm,checked.bpm)?"half-double":"disagree"};
}

/** A not-yet-playing queue/library row must not borrow its original key or
 * tempo for an independently assembled backing. The active decks supply
 * their actual resolved reference separately. */
export function discoverySourceEvidence(
  analysis: (Partial<LiveTempoAnalysisInput> & {musicalKey?:string|null;keyConfidence?:number|null;vocalRoleCoverage?:DiscoveryVocalRoleEvidence|null;drumTextureProfile?:DiscoveryDrumTextureEvidence|null}) | null | undefined,
  input: {manualBpm?:number;backingChanged?:boolean;drumsChanged?:boolean;keptClock?:boolean;selectedDrumStemId?:string|null;selectedVocalStemId?:string|null;vocalsChanged?:boolean;selectedDrumTextureStemId?:string|null} = {},
): DiscoveryEvidence {
  const keyAvailable=!input.backingChanged&&!input.keptClock;
  const tempoAvailable=!input.drumsChanged&&!input.keptClock;
  const manual=tempoAvailable&&validBpm(input.manualBpm);
  // Use the same conservative choice as the active deck, not a second
  // catalogue heuristic. The exact selected drum ID is mandatory: a
  // valid but historical separation is not evidence for the next bank.
  const selected=tempoAvailable&&analysis
    ? selectLiveTempoAnalysis(bindIsolatedDrumTempoToStem({
      bpm:analysis.bpm??null,bpmConfidence:analysis.bpmConfidence,
      beatConfidence:analysis.beatConfidence,beatGridMs:analysis.beatGridMs,
      isolatedDrumTempo:analysis.isolatedDrumTempo,
    },input.selectedDrumStemId))
    : null;
  const tempoConflict=tempoAvailable&&!manual?discoveryTempoConflict(analysis,input.selectedDrumStemId):undefined;
  return {key:keyAvailable?analysis?.musicalKey??null:null,
    keyConfidence:keyAvailable?analysis?.keyConfidence??null:null,
    bpm:tempoAvailable?(manual?input.manualBpm!:selected?.bpm??null):null,
    bpmConfidence:tempoAvailable?(manual?1:tempoConflict?null:selected?.bpmConfidence??null):null,
    manualTempo:manual,
    ...(tempoConflict?{tempoConflict}:{}),
    tempoSource:!manual?selected?.evidenceSource:undefined,
    vocalRole:input.vocalsChanged||input.keptClock?null:boundDiscoveryVocalRole(analysis?.vocalRoleCoverage,input.selectedVocalStemId),
    drumTexture:input.drumsChanged||input.keptClock?null:boundDiscoveryDrumTexture(analysis?.drumTextureProfile,input.selectedDrumTextureStemId!==undefined?input.selectedDrumTextureStemId:input.selectedDrumStemId)};
}
