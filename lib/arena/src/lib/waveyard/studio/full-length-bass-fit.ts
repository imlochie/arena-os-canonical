import { assessBassLine, type BassLineNote, type BassHarmonyChord } from "../types/bass-harmony-fit";
import type { LocalTempoMap } from "./local-tempo-map";

type Pass = {
  timelineStartMs: number; sourceOffsetMs: number; durationMs: number; map: LocalTempoMap;
};
type Score = {
  pitchSemitones: number; contradictionShare: number; supportShare: number;
  judgedMs: number; examinedMs: number; distinctPitches: number; bedChordChanges: number;
};
export type HarmonicSalienceWindow = {startMs:number;endMs:number;relativeChroma:readonly number[]};
type SalienceScore={pitchSemitones:number;first:number;second:number;coveredMs:number;firstMs:number;secondMs:number;mean:number};
export type FullLengthBassFit = {
  status: "measured" | "unavailable";
  pitchSemitones: number;
  reason: string;
  scores: Score[];
  salienceScores?: SalienceScore[];
};

function mapTime(points: LocalTempoMap["points"], sourceMs: number): number {
  for (let i = 1; i < points.length; i++) {
    const right = points[i]!, left = points[i - 1]!;
    if (sourceMs <= right.sourceMs) {
      return left.outputMs + (sourceMs - left.sourceMs) / (right.sourceMs - left.sourceMs)
        * (right.outputMs - left.outputMs);
    }
  }
  return points.at(-1)!.outputMs;
}

/** Score the *placed* isolated bass notes, including every audible repeat.
 * No unverified track key, unplaced source clocks or source-mix chord guesses.
 * The user's chosen bass source stays selected even when evidence abstains.
 */
export function fitFullLengthBass(input: {
  notes: readonly BassLineNote[]; chords: readonly BassHarmonyChord[];
  passes: readonly Pass[]; durationMs: number; backingLoopMs?: number;
  salience?: readonly HarmonicSalienceWindow[];
}): FullLengthBassFit {
  const unavailable = (reason: string): FullLengthBassFit => ({
    status: "unavailable", pitchSemitones: 0, reason, scores: [],
  });
  if (!input.notes.length || !input.chords.length || !input.passes.length
    || !Number.isFinite(input.durationMs) || input.durationMs <= 0) {
    return unavailable("Checksum-current isolated bass notes or retained harmony are unavailable.");
  }
  const notes = input.passes.flatMap(pass => input.notes.flatMap(note => {
    const from = Math.max(0, note.startMs - pass.sourceOffsetMs);
    const to = Math.min(pass.map.points.at(-1)!.sourceMs, note.endMs - pass.sourceOffsetMs);
    if (to <= from) return [];
    const startMs = pass.timelineStartMs + mapTime(pass.map.points, from);
    const endMs = Math.min(pass.timelineStartMs + pass.durationMs, pass.timelineStartMs + mapTime(pass.map.points, to));
    return endMs > startMs ? [{ ...note, startMs, endMs }] : [];
  })).sort((a,b) => a.startMs - b.startMs);
  const stride = input.backingLoopMs ?? input.durationMs;
  if (!Number.isFinite(stride) || stride <= 0 || input.durationMs / stride > 1000) return unavailable("Invalid backing clock.");
  const chords: BassHarmonyChord[] = [];
  for (let at = 0; at < input.durationMs; at += stride) {
    for (const chord of input.chords) {
      const startMs = at + Math.max(0,chord.startMs);
      const endMs = Math.min(at + stride, at + chord.endMs, input.durationMs);
      if (endMs > startMs) chords.push({...chord,startMs,endMs});
    }
  }
  chords.sort((a,b) => a.startMs-b.startMs);
  const scores: Score[] = [];
  for (let pitchSemitones = -4; pitchSemitones <= 4; pitchSemitones++) {
    const assessment = assessBassLine({
      notes: notes.map(note => ({ ...note, midiNote: note.midiNote + pitchSemitones })),
      bedChords: chords, fromMs: 0, toMs: input.durationMs,
    });
    if (assessment.status !== "measured") continue;
    const { contradictionShare,supportShare,judgedMs,examinedMs,distinctPitches,bedChordChanges } = assessment;
    scores.push({pitchSemitones,contradictionShare,supportShare,judgedMs,examinedMs,distinctPitches,bedChordChanges});
  }
  const base = scores.find(s => s.pitchSemitones === 0);
  // A chord label can be ambiguous even while its constituent frequencies
  // are clear. Cross-check the named-chord result against actual measured
  // retained-instrument pitch-class energy over the complete placed line.
  // Require strong coverage and independent agreement in both halves.
  const salienceScores: SalienceScore[] = [];
  const windows: HarmonicSalienceWindow[] = [];
  for(let at=0;at<input.durationMs;at+=stride) for(const w of input.salience??[]){
    const startMs=at+Math.max(0,w.startMs),endMs=Math.min(at+stride,at+w.endMs,input.durationMs);
    if(endMs>startMs && w.relativeChroma.length===12 && w.relativeChroma.every(v=>Number.isFinite(v)&&v>=0&&v<=1))
      windows.push({...w,startMs,endMs});
  }
  for(const score of scores){
    if(!windows.length) break;
    const halves=[{sum:0,ms:0},{sum:0,ms:0}];
    for(const n of notes){
      for(const w of windows){
        if(w.endMs<=n.startMs) continue;
        if(w.startMs>=n.endMs) break;
        const from=Math.max(n.startMs,w.startMs),to=Math.min(n.endMs,w.endMs);
        const pc=((n.midiNote+score.pitchSemitones)%12+12)%12;
        for(let half=0;half<2;half++){
          const ms=Math.max(0,Math.min(to,(half+1)*input.durationMs/2)-Math.max(from,half*input.durationMs/2))*n.confidence;
          halves[half]!.ms+=ms;halves[half]!.sum+=ms*w.relativeChroma[pc]!;
        }
      }
    }
    if(halves.every(h=>h.ms>0)){
      const total=halves[0]!.ms+halves[1]!.ms;
      salienceScores.push({pitchSemitones:score.pitchSemitones,first:halves[0]!.sum/halves[0]!.ms,
        second:halves[1]!.sum/halves[1]!.ms,coveredMs:total,firstMs:halves[0]!.ms,secondMs:halves[1]!.ms,
        mean:(halves[0]!.sum+halves[1]!.sum)/total});
    }
  }
  salienceScores.sort((a,b)=>b.mean-a.mean);
  const spectral=salienceScores[0],spectralRunner=salienceScores[1],spectralBase=salienceScores.find(x=>x.pitchSemitones===0);
  const harmonicBest=scores.find(x=>x.pitchSemitones===spectral?.pitchSemitones);
  if(base && spectral && spectralRunner && spectralBase && harmonicBest
    && spectral.pitchSemitones!==0 && base.judgedMs>=8000 && base.judgedMs>=base.examinedMs*.25
    && base.distinctPitches>=3 && base.bedChordChanges>=3
    && spectral.coveredMs>=base.examinedMs*.75 && spectral.firstMs>=8000 && spectral.secondMs>=8000
    && spectral.first-spectralBase.first>=.20 && spectral.second-spectralBase.second>=.20
    && spectral.mean-spectralRunner.mean>=.025
    && salienceScores.every(x=>x.first<=spectral.first+.005&&x.second<=spectral.second+.005)
    && base.contradictionShare>=.30 && base.contradictionShare-harmonicBest.contradictionShare>=.15
    && harmonicBest.contradictionShare<=.35 && harmonicBest.supportShare-base.supportShare>=.1){
    return {status:"measured",pitchSemitones:spectral.pitchSemitones,
      reason:"Retained-instrument pitch-class energy across both halves corroborates the named-chord improvement; the selected bass alone is transposed.",scores,salienceScores};
  }
  if (!base || base.judgedMs < 8000 || base.judgedMs < base.examinedMs * .5
    || base.distinctPitches < 3 || base.bedChordChanges < 3) {
    return { ...unavailable("Named chord coverage is insufficient and no strong independent spectral corroboration justifies a full-track transpose."), scores, salienceScores };
  }
  scores.sort((a,b) => a.contradictionShare-b.contradictionShare
    || b.supportShare-a.supportShare || Math.abs(a.pitchSemitones)-Math.abs(b.pitchSemitones));
  const best = scores[0]!;
  const next = scores[1];
  if (best.pitchSemitones === 0 || base.contradictionShare < .30
    || base.contradictionShare-best.contradictionShare < .15
    || best.supportShare-base.supportShare < .10 || best.contradictionShare > .35
    || !next || next.contradictionShare-best.contradictionShare < .04) {
    return { status:"measured",pitchSemitones:0, reason:"No distinct, substantial harmonic improvement justifies transposing the selected bass. Keep its original pitch.",scores,salienceScores };
  }
  return {status:"measured",pitchSemitones:best.pitchSemitones,
    reason:"The placed bass shows substantially fewer unresolved contradictions against the retained named chords at this shift. Pitch only; vocal and drum timing are unchanged.",scores,salienceScores};
}
