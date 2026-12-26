/**
 * Generated, non-musical fixtures for the attack-alignment scope guard.
 * Used by elastic.guard.test.ts and by the golden-hash generator. No external audio.
 */
export const GUARD_FS = 48000;

export type Planar = { left: Float32Array; right: Float32Array };
export type Api = {
  timeStretch: (b: Float32Array, r: number, sr: number, t?: undefined, m?: "quality" | "fast" | "bass") => Float32Array;
  timeStretchPlanar: (l: Float32Array, r: Float32Array | null, ratio: number, sr: number, t?: undefined, m?: "quality" | "fast" | "bass") => readonly [Float32Array, Float32Array];
  pitchShift: (b: Float32Array, st: number, sr: number) => Float32Array;
};

/** Onsets (input seconds) are deliberately unequal. Hit k: sine + noise, stereo phase offset on the right channel. */
export const GUARD_ONSETS_S = [0.10, 0.31, 0.47, 0.66, 0.99, 1.12, 1.40, 1.71, 1.88, 2.23, 2.52, 2.71];
export const GUARD_SECONDS = 3;

function lcg(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return (s / 0x7fffffff) * 2 - 1;
  };
}

/** Burst train on the output clock: onsets scale with `ratio`, so the ideal output is the same train at ratio r. */
export type TrainVariant = { wSine?: number; wNoise?: number; stereo?: boolean; rests?: boolean; onsetsS?: number[] };

export function guardTrain(ratio: number, v: TrainVariant = {}): Planar {
  const wSine = v.wSine ?? 0.6;
  const wNoise = v.wNoise ?? 0.3;
  const stereo = v.stereo ?? true;
  const rests = v.rests ?? true;
  const onsets = v.onsetsS ?? GUARD_ONSETS_S;
  const n = Math.round(GUARD_SECONDS * ratio * GUARD_FS);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const rnd = lcg(4242);
  // Quiet tonal rest between hits (about -50 dBFS).
  for (let i = 0; i < n && rests; i++) {
    const q = 0.003 * Math.sin((2 * Math.PI * 220 * i) / GUARD_FS);
    left[i] = q;
    right[i] = q;
  }
  onsets.forEach((t, k) => {
    const start = Math.round(t * ratio * GUARD_FS);
    const amp = 0.45 + 0.05 * (k % 3);
    for (let i = 0; i < 0.1 * GUARD_FS && start + i < n; i++) {
      const sine = Math.sin((2 * Math.PI * 2000 * i) / GUARD_FS) * Math.exp(-i / (GUARD_FS * 0.006));
      const noise = rnd() * Math.exp(-i / (GUARD_FS * 0.002));
      left[start + i] += amp * (wSine * sine + wNoise * noise);
      // Stereo phase: the right channel carries the sine phase-shifted by 60 degrees.
      const rightSine = stereo
        ? Math.sin((2 * Math.PI * 2000 * i) / GUARD_FS + Math.PI / 3) * Math.exp(-i / (GUARD_FS * 0.006))
        : sine;
      right[start + i] += amp * (wSine * rightSine + wNoise * noise);
    }
  });
  return { left, right };
}

export function interleave(p: Planar): Float32Array {
  const out = new Float32Array(p.left.length * 2);
  for (let i = 0; i < p.left.length; i++) {
    out[i * 2] = p.left[i]!;
    out[i * 2 + 1] = p.right[i]!;
  }
  return out;
}

/** Per-hit peak retention (output peak in ±15 ms over ideal peak). Left channel. */
export function hitRetention(out: Float32Array, ideal: Float32Array, ratio: number): { mean: number; min: number } {
  const w = Math.round(0.015 * GUARD_FS);
  const peak = (a: Float32Array, c: number) => {
    let p = 0;
    for (let i = Math.max(0, c - w); i < Math.min(a.length, c + w); i++) p = Math.max(p, Math.abs(a[i]!));
    return p;
  };
  const ratios = GUARD_ONSETS_S.map((t) => {
    const c = Math.round(t * ratio * GUARD_FS);
    return peak(out, c) / Math.max(peak(ideal, c), 1e-12);
  });
  return { mean: ratios.reduce((a, b) => a + b, 0) / ratios.length, min: Math.min(...ratios) };
}

/** Hash of the exact float32 bytes, for bit-equality against the baseline. */
export async function exactHash(a: Float32Array): Promise<string> {
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest("hex");
}

/** Cases whose output must stay bit-identical to the baseline module. */
export async function fallbackCases(api: Api): Promise<Record<string, { length: number; sha256: string }>> {
  const out: Record<string, { length: number; sha256: string }> = {};
  const mixed = guardTrain(1);
  const stereo = interleave(mixed);
  const record = async (name: string, a: Float32Array) => {
    out[name] = { length: a.length, sha256: await exactHash(a) };
  };
  await record("pitchShift +5st", api.pitchShift(stereo, 5, GUARD_FS));
  await record("pitchShift -7st", api.pitchShift(stereo, -7, GUARD_FS));
  await record("pitchShift +2st", api.pitchShift(stereo, 2, GUARD_FS));
  await record("timeStretchPlanar r=0.7 quality (compression outside scope)", api.timeStretchPlanar(mixed.left, mixed.right, 0.7, GUARD_FS, undefined, "quality")[0]);
  await record("timeStretch r=0.67 fast (compression outside scope)", api.timeStretch(stereo, 0.67, GUARD_FS, undefined, "fast"));
  await record("timeStretchPlanar r=1.5 quality (expansion outside scope)", api.timeStretchPlanar(mixed.left, mixed.right, 1.5, GUARD_FS, undefined, "quality")[0]);
  await record("timeStretchPlanar r=1.25 bass (bass path unchanged)", api.timeStretchPlanar(mixed.left, mixed.right, 1.25, GUARD_FS, undefined, "bass")[0]);
  return out;
}
