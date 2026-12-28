/**
 * Report-only audit of a proposed beat clock against two independently
 * observed ordinal clocks for the SAME source and declared metrical level.
 *
 * Never creates/interpolates beats, changes audio, or concludes that a rest
 * is an error. The caller must bind sourceId to exact decoded-source bytes
 * and verify the clock provenance and metrical level before calling.
 */
export type ObservedBeat = {
  ordinal: number;
  timeMs: number;
  confidence: number;
};
export type ObservedClock = {
  sourceId: string;
  meterId: string;
  evidenceId: string;
  beats: readonly ObservedBeat[];
};
export type ProposedClock = {
  sourceId: string;
  meterId: string;
  evidenceId: string;
  beatTimesMs: readonly number[];
};

type Issue = {
  reason: "missing" | "duplicate" | "phase" | "interval";
  ordinal: number;
  expectedMs: number;
  foundMs: number[];
  errorMs?: number;
  ratio?: number;
};
type Run = { firstOrdinal: number; lastOrdinal: number; startMs: number; endMs: number };
export type BeatClockAudit = {
  status: "consistent" | "defect" | "partial" | "unverified";
  reason: string;
  checkedAnchors: number;
  uncheckedAnchors: number;
  matchedAnchors: number;
  p90NearestErrorMs: number | null;
  runs: Run[];
  issues: Issue[];
};

const MIN_CONFIDENCE = .8;
const MAX_CLOCK_DISAGREEMENT_MS = 20;
const MIN_RUN = 11; // Nine interior ordinals; no boundary extrapolation.

function strictlyIncreasing(values: readonly number[]): boolean {
  return values.every((v, i) => Number.isFinite(v) && v >= 0 && (i === 0 || v > values[i - 1]!));
}

function validClock(clock: ObservedClock): boolean {
  return !!clock.sourceId && !!clock.meterId && !!clock.evidenceId &&
    strictlyIncreasing(clock.beats.map(b => b.timeMs)) &&
    clock.beats.every((b, i) => Number.isSafeInteger(b.ordinal) && b.ordinal >= 0 &&
      Number.isFinite(b.confidence) && b.confidence >= 0 && b.confidence <= 1 &&
      (i === 0 || b.ordinal > clock.beats[i - 1]!.ordinal));
}

function nearestRankP90(values: number[]): number | null {
  if (!values.length) return null;
  values.sort((a,b)=>a-b);
  return values[Math.ceil(values.length * .9) - 1]!;
}

function unverified(reason: string, uncheckedAnchors: number): BeatClockAudit {
  return {status:"unverified",reason,checkedAnchors:0,uncheckedAnchors,matchedAnchors:0,
    p90NearestErrorMs:null,runs:[],issues:[]};
}

export function auditBeatClockContinuity(
  primary: ObservedClock,
  corroborating: ObservedClock,
  candidate: ProposedClock,
): BeatClockAudit {
  const totalInterior = Math.max(0, primary.beats.length - 2);
  if (!validClock(primary) || !validClock(corroborating) ||
      !strictlyIncreasing(candidate.beatTimesMs) || !candidate.evidenceId)
    return unverified("malformed or non-monotonic clock", totalInterior);
  if (primary.sourceId !== corroborating.sourceId || primary.sourceId !== candidate.sourceId ||
      primary.meterId !== corroborating.meterId || primary.meterId !== candidate.meterId)
    return unverified("source identity or independently verified metrical level differs", totalInterior);
  if (new Set([primary.evidenceId,corroborating.evidenceId,candidate.evidenceId]).size !== 3)
    return unverified("independent evidence identities required", totalInterior);

  const secondaryByOrdinal = new Map(corroborating.beats.map(b => [b.ordinal,b]));
  const confirmedRuns: ObservedBeat[][] = [];
  let run: ObservedBeat[] = [];
  function flush() { if(run.length >= MIN_RUN) confirmedRuns.push(run); run=[]; }
  for (const b of primary.beats) {
    const other = secondaryByOrdinal.get(b.ordinal);
    if (!other || b.confidence < MIN_CONFIDENCE || other.confidence < MIN_CONFIDENCE ||
        Math.abs(b.timeMs-other.timeMs) > MAX_CLOCK_DISAGREEMENT_MS) {
      flush(); continue;
    }
    if (run.length && b.ordinal !== run[run.length-1]!.ordinal + 1) flush();
    // Primary time is the independently designated reference; no synthetic
    // re-centering to make a candidate more likely to pass.
    run.push(b);
  }
  flush();

  if (!confirmedRuns.length)
    return unverified("no contiguous independently corroborated anchor run",totalInterior);

  const issues: Issue[] = [];
  const errors: number[] = [];
  const runs: Run[] = [];
  let checkedAnchors = 0;
  let matchedAnchors = 0;
  let cursor = 0;
  for (const confirmed of confirmedRuns) {
    const first = confirmed[1]!;
    const last = confirmed[confirmed.length-2]!;
    runs.push({firstOrdinal:first.ordinal,lastOrdinal:last.ordinal,
      startMs:first.timeMs,endMs:last.timeMs});
    let prevMatched: { reference: ObservedBeat; actualMs: number } | null = null;
    for(let i=1;i<confirmed.length-1;i++){
      const previous=confirmed[i-1]!, expected=confirmed[i]!, next=confirmed[i+1]!;
      const lower=(previous.timeMs+expected.timeMs)/2;
      const upper=(expected.timeMs+next.timeMs)/2;
      const localPeriod=Math.min(expected.timeMs-previous.timeMs,next.timeMs-expected.timeMs);
      const phaseTolerance=Math.min(60,localPeriod*.12);
      while(cursor<candidate.beatTimesMs.length && candidate.beatTimesMs[cursor]!<lower) cursor++;
      const found:number[]=[];
      while(cursor<candidate.beatTimesMs.length && candidate.beatTimesMs[cursor]!<upper)
        found.push(candidate.beatTimesMs[cursor++]!);
      checkedAnchors++;
      if (!found.length) {
        issues.push({reason:"missing",ordinal:expected.ordinal,expectedMs:expected.timeMs,foundMs:found});
        prevMatched=null;continue;
      }
      const nearest=found.reduce((a,b)=>Math.abs(a-expected.timeMs)<=Math.abs(b-expected.timeMs)?a:b);
      const error=Math.abs(nearest-expected.timeMs);
      errors.push(error);
      if (found.length !== 1) {
        issues.push({reason:"duplicate",ordinal:expected.ordinal,expectedMs:expected.timeMs,foundMs:found});
        prevMatched=null;continue;
      }
      matchedAnchors++;
      if(error>phaseTolerance)
        issues.push({reason:"phase",ordinal:expected.ordinal,expectedMs:expected.timeMs,foundMs:found,errorMs:error});
      if(prevMatched && prevMatched.reference.ordinal+1===expected.ordinal){
        const refInterval=expected.timeMs-prevMatched.reference.timeMs;
        const actualInterval=nearest-prevMatched.actualMs;
        const ratio=actualInterval/refInterval;
        if(ratio<.75 || ratio>1.25)
          issues.push({reason:"interval",ordinal:expected.ordinal,expectedMs:expected.timeMs,foundMs:[prevMatched.actualMs,nearest],errorMs:actualInterval-refInterval,ratio});
      }
      prevMatched={reference:expected,actualMs:nearest};
    }
  }
  const uncheckedAnchors=Math.max(0,totalInterior-checkedAnchors);
  const status=issues.length?"defect":uncheckedAnchors?"partial":"consistent";
  return {status,reason:issues.length?"independent ordinal continuity failed":uncheckedAnchors?"verified islands only; unsupported evidence not scored":"every verified interior ordinal uniquely matched",
    checkedAnchors,uncheckedAnchors,matchedAnchors,p90NearestErrorMs:nearestRankP90(errors),runs,issues};
}
