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
};
export type DiscoveryTrack = DiscoveryEvidence & { id: string; title: string; artist: string };
export type DiscoveryTempo = "close" | "half-double" | "adapt" | "wide" | "unknown";
export type DiscoveryKey = "supported" | "tentative" | "unknown";
export type DiscoveryCandidate<T extends DiscoveryTrack> = T & {
  tempo: DiscoveryTempo;
  harmonic: DiscoveryKey;
  tempoLabel: string;
  keyLabel: string;
};

export const hasDiscoveryConfidence = (value: number | null | undefined): boolean =>
  typeof value === "number" && Number.isFinite(value) && value >= 0.5 && value <= 1;
const validBpm = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 40 && value <= 300;

export function describeDiscoveryTempo(lead: DiscoveryEvidence, candidate: DiscoveryEvidence): { tempo: DiscoveryTempo; label: string } {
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
}): DiscoveryCandidate<T>[] {
  const currentCode = camelotCodeForKey(input.lead.key);
  const supportedLead = currentCode !== null && hasDiscoveryConfidence(input.lead.keyConfidence);
  const focus = input.chosenCode ?? (supportedLead ? currentCode : null);
  const neighbors = new Set(camelotCompatibleCodes(focus));
  type Ranked = { row: DiscoveryCandidate<T>; tier: number; keyOrder: number; index: number };
  const result: Ranked[] = [];
  for (const [index, track] of input.tracks.entries()) {
    if (track.id === input.currentTrackId) continue;
    const code = camelotCodeForKey(track.key);
    // A user-selected wheel neighborhood is strict. In the automatic
    // shortlist, an unknown key is exploratory rather than silently lost.
    if (input.chosenCode !== null && (code === null || !neighbors.has(code))) continue;
    if (focus !== null && code !== null && !neighbors.has(code) && hasDiscoveryConfidence(track.keyConfidence)) continue;
    const harmonic: DiscoveryKey = code !== null && neighbors.has(code)
      ? hasDiscoveryConfidence(track.keyConfidence) && (input.chosenCode !== null || supportedLead)
        ? "supported" : "tentative"
      : code !== null && !hasDiscoveryConfidence(track.keyConfidence) ? "tentative" : "unknown";
    const keyLabel = harmonic === "supported"
      ? input.chosenCode !== null ? "Chosen key neighborhood" : "Supported key neighborhood"
      : harmonic === "tentative" ? "Key estimate uncertain" : "Key relationship unknown";
    const { tempo, label: tempoLabel } = describeDiscoveryTempo(input.lead, track);
    // A verified key alone does not justify a large rate change. A supported
    // near/half-double pace with an unknown key is an audition candidate,
    // not less useful than a distant track mislabeled as a perfect match.
    const tier = tempo === "wide" ? 7
      : harmonic === "supported" ? ({ close: 0, "half-double": 1, adapt: 2, unknown: 4 } as const)[tempo]
      : ({ close: 3, "half-double": 3, adapt: 5, unknown: 6 } as const)[tempo];
    result.push({ row: { ...track, tempo, harmonic, tempoLabel, keyLabel }, tier,
      keyOrder: focus !== null && code === focus ? 0 : code !== null ? 1 : 2, index });
  }
  return result.sort((a, b) => a.tier - b.tier || a.keyOrder - b.keyOrder || a.index - b.index).map(x => x.row);
}

/** A not-yet-playing queue/library row must not borrow its original key or
 * tempo for an independently assembled backing. The active decks supply
 * their actual resolved reference separately. */
export function discoverySourceEvidence(
  analysis: (Partial<LiveTempoAnalysisInput> & {musicalKey?:string|null;keyConfidence?:number|null}) | null | undefined,
  input: {manualBpm?:number;backingChanged?:boolean;drumsChanged?:boolean;keptClock?:boolean;selectedDrumStemId?:string|null} = {},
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
  return {key:keyAvailable?analysis?.musicalKey??null:null,
    keyConfidence:keyAvailable?analysis?.keyConfidence??null:null,
    bpm:tempoAvailable?(manual?input.manualBpm!:selected?.bpm??null):null,
    bpmConfidence:tempoAvailable?(manual?1:selected?.bpmConfidence??null):null,
    manualTempo:manual,
    tempoSource:!manual?selected?.evidenceSource:undefined};
}
