/** Recover a steady isolated drum clock from repeated attacks. Use the
 * autocorrelation estimate only as a search neighborhood, never as proof.
 * Reject competing phases, unsupported stretches and tempo drift. */
export function regularDrumPulse(
  events: readonly { timestampMs: number }[],
  bpm: number | null,
  durationMs: number,
) {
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

  function fit(seed: number) {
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
    if (count < 24 || count < (span / period) * 0.5) return null;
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
    const rivals = new Uint32Array(32);
    let tight = 0,
      even = 0;
    for (const [beat, time] of hits) {
      if (Math.abs(time - phase - beat * period) > Math.min(26, period * 0.05)) continue;
      tight++;
      if (beat % 2 === 0) even++;
      quarters[Math.min(3, Math.floor(((time - times[0]!) * 4) / span))]!++;
    }
    for (const time of times) rivals[(Math.round(((time - phase) * 32) / period) + 32) % 32]!++;
    for (let i = 4; i <= 28; i++) {
      if (rivals[i - 1]! + rivals[i]! + rivals[i + 1]! >= tight * 0.85) return null;
    }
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
    };
  }
  const primary = fit(bpm);
  const double = bpm < 90 ? fit(bpm * 2) : null;
  if (
    double &&
    Math.min(double.even, double.tight - double.even) >= double.tight / 3 &&
    double.tight > (primary?.tight ?? 0) * 1.25
  )
    return double;
  return primary;
}
