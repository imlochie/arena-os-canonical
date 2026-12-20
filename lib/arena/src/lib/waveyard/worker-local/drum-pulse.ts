type DrumPulseFit = {
  bpm: number;
  beatGridMs: number[];
  beatConfidence: number;
  bpmConfidence: number;
  tight: number;
  even: number;
  period: number;
  phase: number;
  parityByQuarter: number[][];
  rival: number;
  coverage: number;
};

/** Recover a steady isolated drum clock from repeated attacks. Use the
 * autocorrelation estimate only as a search neighborhood, never as proof.
 * Reject competing phases, unsupported stretches and tempo drift. */
export function regularDrumPulse(
  events: readonly { timestampMs: number }[],
  bpm: number | null,
  durationMs: number,
): DrumPulseFit | null {
  if (
    bpm === null ||
    !Number.isFinite(bpm) ||
    bpm < 40 ||
    bpm > 300 ||
    !Number.isSafeInteger(durationMs) ||
    durationMs <= 0 ||
    durationMs > 86_400_000 ||
    events.length < 24
  )
    return null;
  const times = events.map((e) => e.timestampMs);
  if (
    times.length > 50_000 ||
    times.some((t, i) => !Number.isSafeInteger(t) || t < 0 || (i && t <= times[i - 1]!))
  )
    return null;
  const span = times.at(-1)! - times[0]!;
  if (span < 16_000) return null;

  function fit(seed: number, minCoverage = .5) {
    // Search to within one onset frame across the recording. A phase bin
    // is 1/32 of a beat. Count at most one hit per beat in the final fit.
    let best = 0,
      phase = 0,
      period = 0;
    const bins = new Uint32Array(32);
    const steps = Math.min(600, Math.ceil(span / 500));
    for (let step = -steps; step <= steps; step++) {
      const p = 60_000 / (seed * (1 + (0.015 * step) / steps));
      bins.fill(0);
      for (const t of times) bins[Math.round((32 * t) / p) % 32]!++;
      for (let i = 0; i < 32; i++) {
        const score = bins[(i + 31) % 32]! + bins[i]! + bins[(i + 1) % 32]!;
        if (score > best) {
          best = score;
          phase = (i * p) / 32;
          period = p;
        }
      }
    }
    const hits = new Map<number, number>();
    for (const t of times) {
      const beat = Math.round((t - phase) / period);
      const error = Math.abs(t - phase - beat * period);
      if (error > period / 20) continue;
      const prev = hits.get(beat);
      if (prev === undefined || error < Math.abs(prev - phase - beat * period)) hits.set(beat, t);
    }
    const count = hits.size;
    const coverage = count / (span / period);
    if (count < 24 || coverage < minCoverage) return null;
    const meanBeat = [...hits.keys()].reduce((a, b) => a + b, 0) / count;
    const meanTime = [...hits.values()].reduce((a, b) => a + b, 0) / count;
    let covariance = 0,
      variance = 0;
    for (const [beat, time] of hits) {
      covariance += (beat - meanBeat) * (time - meanTime);
      variance += (beat - meanBeat) ** 2;
    }
    period = covariance / variance;
    phase = meanTime - meanBeat * period;
    const fittedBpm = 60_000 / period;
    if (!Number.isFinite(fittedBpm) || Math.abs(fittedBpm / seed - 1) > 0.016) return null;
    const quarters = [0, 0, 0, 0];
    const parityByQuarter = [[0, 0, 0, 0], [0, 0, 0, 0]];
    const rivals = new Uint32Array(32);
    let tight = 0,
      even = 0;
    for (const [beat, time] of hits) {
      if (Math.abs(time - phase - beat * period) > Math.min(26, period * 0.05)) continue;
      tight++;
      if (beat % 2 === 0) even++;
      const quarter = Math.min(3, Math.floor(((time - times[0]!) * 4) / span));
      quarters[quarter]!++;
      parityByQuarter[Math.abs(beat % 2)]![quarter]!++;
    }
    for (const time of times) rivals[(Math.round(((time - phase) * 32) / period) + 32) % 32]!++;
    let rival = 0;
    for (let i = 4; i <= 28; i++) rival = Math.max(rival, rivals[i - 1]! + rivals[i]! + rivals[i + 1]!);
    if (rival >= tight * 0.85) return null;
    if (tight < count * 0.85 || quarters.some((q) => q < count * 0.08)) return null;
    const beatGridMs: number[] = [];
    // Do not turn a few ms of detector latency into an entire beat shift.
    let first = phase - Math.round(phase / period) * period;
    if (first < -period / 12) first += period;
    for (let t = first; Math.round(t) < durationMs; t += period) beatGridMs.push(Math.max(0, Math.round(t)));
    return {
      bpm: +fittedBpm.toFixed(3),
      beatGridMs,
      beatConfidence: tight / count,
      bpmConfidence: Math.min(1, tight / (Math.round(span / period) + 1)),
      tight,
      even,
      period,
      phase,
      parityByQuarter,
      rival,
      coverage,
    };
  }
  const primary = fit(bpm);
  const double = bpm < 90 ? fit(bpm * 2, primary ? .40 : .5) : null;
  if (double && double.tight > (primary?.tight ?? 0) * 1.25) {
    const periodCount = span / double.period;
    // Preserve the dense balanced double-time path.
    if (Math.min(double.even, double.tight - double.even) >= double.tight / 3
      && double.coverage >= .5) return double;

    if (primary && primary.bpmConfidence >= .5 && double.beatConfidence >= .88) {
      // Separation can suppress weak attacks (often alternate beats). Require
      // new physical attacks between the existing ones throughout the track,
      // not simply a plausible BPM multiple or a burst of hats in one section.
      const primaryTime = (time: number) =>
        primary.phase + Math.round((time - primary.phase) / primary.period) * primary.period;
      const lock = (time: number) => {
        const start = primaryTime(time);
        const beat = Math.round((start - double.phase) / double.period);
        return { parity: Math.abs(beat % 2), error: Math.abs(start - double.phase - beat * double.period) };
      };
      const locks = [times[0]!, times[0]! + span / 2, times.at(-1)!].map(lock);
      const parity = locks[0]!.parity;
      const offsets = double.parityByQuarter[1 - parity]!;
      const bpmConfidence = Math.min(.72, primary.bpmConfidence * double.beatConfidence);
      if (bpmConfidence >= .5 && locks.every(item => item.parity === parity && item.error <= 20)
        && offsets.reduce((sum, n) => sum + n, 0) >= 12
        && offsets.filter(n => n >= 2).length >= 3
        && double.tight / periodCount >= .37
        && double.rival < double.tight * .65) {
        return {
          ...double,
          // The reconciled pulse inherits only the slow grid's demonstrated
          // coverage, discounted by the new subdivision's timing precision.
          bpmConfidence,
        };
      }
    }
  }
  // Long arrangements can spend whole sections on sparse or half-time
  // drums. Don't extrapolate a faster pulse from one dense excerpt. A
  // sparse full-track candidate has to agree with two independent measured
  // regions and phase-lock to the slower pulse across the recording.
  if (!primary || bpm >= 90 || durationMs < 110_000 || span < 100_000
    || primary.bpmConfidence < .5) return primary;
  const faster = double ?? fit(bpm * 2, .33);
  if (!faster || faster.tight < Math.max(80, primary.tight * 1.15)
    || faster.beatConfidence < .9 || faster.rival >= faster.tight * .6) return primary;
  const phaseAt = (time: number, p: {phase: number; period: number}) =>
    p.phase + Math.round((time - p.phase) / p.period) * p.period;
  const checkpoints = [times[0]!, times[0]! + span / 2, times.at(-1)!];
  const locks = checkpoints.map((t) => {
    const slowBeat = phaseAt(t, primary);
    const i = Math.round((slowBeat - faster.phase) / faster.period);
    return { parity: Math.abs(i % 2), offset: Math.abs(slowBeat - faster.phase - i * faster.period) };
  });
  if (!locks.every(l => l.parity === locks[0]!.parity && l.offset <= 20)) return primary;

  const width = 55_000;
  const step = Math.max(4_000, Math.ceil(durationMs / 64));
  const end = Math.min(durationMs, times.at(-1)! + 2_000);
  const start = Math.max(0, times[0]! - 2_000);
  let first: {start: number; bpmConfidence: number} | null = null;
  for (let from = start; from + width <= end; from += step) {
    if (first && from < first.start + width) continue;
    const region = times.filter(t => t >= from && t < from + width);
    const proof = regularDrumPulse(region.map(timestampMs => ({ timestampMs: timestampMs - from })), bpm, width);
    if (!proof || proof.bpm < bpm * 1.8 || proof.bpmConfidence < .55) continue;
    const local = { phase: proof.phase + from, period: proof.period };
    const localStart = region[0]!;
    const localEnd = region.at(-1)!;
    if (![localStart, (localStart + localEnd) / 2, localEnd].every(t => {
      const beat = phaseAt(t, local);
      return Math.abs(beat - phaseAt(beat, faster)) <= 20;
    })) continue;
    if (first) return {
      ...faster,
      bpmConfidence: Math.min(.62, first.bpmConfidence, proof.bpmConfidence),
    };
    first = { start: from, bpmConfidence: proof.bpmConfidence };
  }
  return primary;
}
