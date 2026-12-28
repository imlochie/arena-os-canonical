import type { MashupSegment } from "./mashup";
import type { LocalTempoMap } from "./local-tempo-map";

export type MeasuredVocalPause = {
  /** Absolute source offsets bracketing the measured quiet region. */
  startMs: number;
  endMs: number;
  /** Peak RMS on the cut neighbourhood relative to active vocal energy. */
  relativeLevelDb: number;
};
export type PhrasePauseEdit = {
  segments: [MashupSegment, MashupSegment];
  sourceCutMs: number;
  mappedNaturalPauseMs: number;
  addedPauseMs: number;
  originalEndMs: number;
  editedEndMs: number;
};

/** Non-destructively add a small amount of space inside an evidenced pause.
 * Do not stretch a quiet gap like a sung syllable. Preserve every source
 * sample in order and preserve all rates outside the inserted silence.
 * This is an audition/creative edit, not proof of automatic fit quality.
 * Caller must validate the source checksum and independently measure the pause.
 * Never apply if a donor layer must remain glued to this vocal.
 */
export function extendMeasuredPhrasePause(input: {
  segment: MashupSegment;
  pause: MeasuredVocalPause;
  extraMs: number;
  /** Optional verified quiet sample inside the measured region; otherwise use midpoint. */
  preferredSourceCutMs?: number;
  leadDurationMs: number;
  independentVocal: boolean;
}): PhrasePauseEdit | null {
  const { segment: s, pause, extraMs, leadDurationMs } = input;
  const map = s.localTempoMap;
  if (!input.independentVocal || (s.stemType && s.stemType !== "vocals") || s.sourceRole === "instrumental" || !map || map.preparedRole!==undefined || map.uniformStretchRatio!==undefined
    || !Number.isInteger(extraMs) || extraMs < 10 || extraMs > 100
    || ![pause.startMs,pause.endMs,pause.relativeLevelDb,leadDurationMs,s.vocalsFromMs,s.vocalsToMs,s.mashupStartMs,s.mashupEndMs].every(Number.isFinite)
    || pause.endMs - pause.startMs < 120 || pause.relativeLevelDb > -24
    || pause.startMs <= s.vocalsFromMs || pause.endMs >= s.vocalsToMs
    || s.mashupEndMs + extraMs > leadDurationMs) return null;
  const pts = map.points;
  if (pts.length < 2 || pts[0]!.sourceMs !== 0 || pts[0]!.outputMs !== 0
    || Math.abs(pts.at(-1)!.sourceMs - (s.vocalsToMs - s.vocalsFromMs)) > 1
    || Math.abs(pts.at(-1)!.outputMs - (s.mashupEndMs - s.mashupStartMs)) > 1
    || pts.some((p,i) => !Number.isFinite(p.sourceMs) || !Number.isFinite(p.outputMs)
      || i > 0 && (p.sourceMs <= pts[i-1]!.sourceMs || p.outputMs <= pts[i-1]!.outputMs))) return null;
  const at = (sourceMs:number)=>{
    const relative=sourceMs-s.vocalsFromMs, i=pts.findIndex(p=>p.sourceMs>relative);
    if(i<1)return null;
    const a=pts[i-1]!,b=pts[i]!;
    return a.outputMs+(relative-a.sourceMs)*(b.outputMs-a.outputMs)/(b.sourceMs-a.sourceMs);
  };
  const sourceCutMs=input.preferredSourceCutMs ?? Math.round((pause.startMs+pause.endMs)/2), relativeCut=sourceCutMs-s.vocalsFromMs;
  if(!Number.isSafeInteger(sourceCutMs)||sourceCutMs<=pause.startMs||sourceCutMs>=pause.endMs)return null;
  const atCut=at(sourceCutMs), pauseFrom=at(pause.startMs), pauseTo=at(pause.endMs);
  if(atCut===null||pauseFrom===null||pauseTo===null||Math.min(atCut-pauseFrom,pauseTo-atCut)<20) return null;
  const boundary={sourceMs:relativeCut,outputMs:atCut};
  const left=[...pts.filter(p=>p.sourceMs<relativeCut).map(p=>({...p})),boundary];
  const right=[boundary,...pts.filter(p=>p.sourceMs>relativeCut)].map(p=>({sourceMs:p.sourceMs-relativeCut,outputMs:p.outputMs-atCut}));
  if(left.length<2||right.length<2)return null;
  // Studio requires at least three map points, even when one split side is
  // entirely affine. Preserve its exact rate with an interpolated midpoint.
  for(const p of [left,right])if(p.length===2)p.splice(1,0,{sourceMs:(p[0]!.sourceMs+p[1]!.sourceMs)/2,outputMs:(p[0]!.outputMs+p[1]!.outputMs)/2});
  const split=s.mashupStartMs+Math.round(atCut);
  // Rebased maps describe exact edits. Original full-track fit numbers are not
  // a measurement of either adjusted phrase; use the existing unmapped fit
  // sentinel rather than attributing the original score to this experiment.
  const fit={matchedBeats:0,comparedBeats:1,meanErrorMs:0};
  const rebase=(points:LocalTempoMap["points"]):LocalTempoMap=>({...map,points,baselineFit:fit,correctedFit:{...fit},entryShiftMs:0});
  const fade=Math.min(12,s.crossfadeMs);
  const firstFade=s.fadeInMs??s.crossfadeMs,lastFade=s.fadeOutMs??s.crossfadeMs;
  if(![fade,firstFade,lastFade].every(x=>Number.isFinite(x)&&x>=0)||firstFade+fade>split-s.mashupStartMs||lastFade+fade>s.mashupEndMs-split)return null;
  return {sourceCutMs,mappedNaturalPauseMs:pauseTo-pauseFrom,addedPauseMs:extraMs,originalEndMs:s.mashupEndMs,editedEndMs:s.mashupEndMs+extraMs,
    segments:[{...s,vocalsToMs:sourceCutMs,mashupEndMs:split,crossfadeMs:fade,fadeInMs:firstFade,fadeOutMs:fade,localTempoMap:rebase(left),rationale:"Measured pause edit: original source before cut"},
      {...s,vocalsFromMs:sourceCutMs,mashupStartMs:split+extraMs,mashupEndMs:s.mashupEndMs+extraMs,crossfadeMs:fade,fadeInMs:fade,fadeOutMs:lastFade,localTempoMap:rebase(right),rationale:"Measured pause edit: complete source after added space"}]};
}
