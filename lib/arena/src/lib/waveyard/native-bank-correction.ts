/**
 * The hidden correction is source minus the complete native bank, not a role.
 * Mirror native input fade plans onto *only that correction's* serial role
 * gates. Faders, native input gain, donors and output gain are untouched.
 */
export type NativeCorrectionParam = Pick<AudioParam,
  "value" | "cancelScheduledValues" | "setValueAtTime" | "linearRampToValueAtTime"> &
  Partial<Pick<AudioParam, "cancelAndHoldAtTime">>;

type Segment = { start: number; end: number; from: number; to: number };
const RAMP = 0.04;
const unity = (value: number) => value >= 1 - 1e-7;

class GainPlan {
  private base: number;
  private segments: Segment[] = [];
  constructor(initial: number) { this.base = initial; }
  at(time: number) {
    let value = this.base;
    for (const s of this.segments) {
      if (time < s.start) break;
      if (s.end > time) return s.from + (s.to - s.from) * (time - s.start) / (s.end - s.start);
      value = s.to;
    }
    return value;
  }
  // Truncate an intersected ramp to its interpolated value, then append a
  // new ramp or instantaneous set. This preserves earlier future events.
  change(at: number, to: number, end = at) {
    const from = this.at(at);
    this.segments = this.segments.flatMap(s => s.start >= at ? [] :
      s.end > at ? [{ ...s, end: at, to: from }] : [s]);
    this.segments.push({ start: at, end, from, to });
  }
  nextZero(at: number) {
    if (this.at(at) === 0) return at;
    return this.segments.find(s => s.end >= at && s.to === 0)?.end;
  }
  prune(now: number) {
    const value = this.at(now);
    this.segments = this.segments.flatMap(s => s.end <= now ? [] :
      s.start < now ? [{ ...s, start: now, from: value }] : [s]);
    this.base = value;
  }
  write(param: NativeCorrectionParam, now: number) {
    const value = this.at(now);
    if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
    else param.cancelScheduledValues(now);
    param.setValueAtTime(value, now);
    for (const s of this.segments) {
      if (s.end <= now) continue;
      if (s.start >= now) param.setValueAtTime(s.from, s.start);
      if (s.end === s.start) param.setValueAtTime(s.to, s.end);
      else param.linearRampToValueAtTime(s.to, s.end);
    }
    this.prune(now);
  }
}

type NativeState = { identity: object; native: GainPlan; support: GainPlan };
type Bank = { ids: readonly string[]; params: readonly NativeCorrectionParam[] };
export type NativeCorrectionBank = { correctionId: string; nativeIds: readonly string[] };

/** The session response already binds correction to its separation bank. Confirm
 * that the actual playback membership is exactly the complete native cohort. */
export function nativeCorrectionBankFor(track: { mixCorrectionAssetId?: string | null; stems: readonly { id: string; stemType: string }[]; playback?: { kind: string; assetIds: readonly string[] } | null } | null): NativeCorrectionBank[] {
  if (!track?.mixCorrectionAssetId) return [];
  const roles = track.stems.map(stem => stem.stemType).sort().join(",");
  const nativeIds = track.stems.map(stem => stem.id).sort();
  const expectedIds = [...nativeIds, track.mixCorrectionAssetId].sort();
  const valid = (roles === "bass,drums,other,vocals" || roles === "bass,drums,guitar,other,piano,vocals")
    && new Set(expectedIds).size === expectedIds.length
    && track.playback?.kind === "stems"
    && JSON.stringify([...track.playback.assetIds].sort()) === JSON.stringify(expectedIds);
  return [{ correctionId: track.mixCorrectionAssetId, nativeIds: valid ? nativeIds : [] }];
}

/** A duplicate asset in a staging handoff cannot be reassigned to another bank. */
export function nativeCorrectionBankMap(banks: readonly NativeCorrectionBank[]) {
  const map = new Map<string, readonly string[]>();
  for (const bank of banks) {
    const prior = map.get(bank.correctionId);
    const ids = [...bank.nativeIds].sort();
    map.set(bank.correctionId, prior !== undefined && JSON.stringify(prior) !== JSON.stringify(ids) ? [] : ids);
  }
  return map;
}

/** The actual AudioParam automation is issued at the same audio clock as the
 * live-layer event. Each serial gate is attached to the correction asset only.
 * A second active replacement cannot reopen the first gate. */
export class NativeBankCorrectionRouter {
  private roles = new Map<string, NativeState>();
  private banks = new Map<string, Bank>();

  registerNative(id: string, identity: object, now: number) {
    if (this.roles.get(id)?.identity === identity) return;
    this.roles.set(id, { identity, native: new GainPlan(1), support: new GainPlan(1) });
    this.refreshRole(id, now);
  }
  removeNative(id: string, identity: object, now: number) {
    if (this.roles.get(id)?.identity !== identity) return;
    this.roles.delete(id);
    this.refreshRole(id, now);
  }
  registerCorrection(id: string, ids: readonly string[], params: readonly NativeCorrectionParam[], now: number) {
    this.unregisterCorrection(id, now);
    if (![4, 6].includes(ids.length) || new Set(ids).size !== ids.length || ids.includes(id) || params.length !== ids.length) {
      for (const param of params) this.close(param, now);
      return;
    }
    this.banks.set(id, { ids: [...ids], params });
    ids.forEach((role, index) => this.writeRole(role, params[index]!, now));
  }
  hasCorrection(id: string) { return this.banks.has(id); }
  unregisterCorrection(id: string, now: number) {
    const bank = this.banks.get(id);
    if (!bank) return;
    this.banks.delete(id);
    for (const param of bank.params) this.close(param, now);
  }
  private close(param: NativeCorrectionParam, now: number) {
    param.cancelScheduledValues(now);
    param.setValueAtTime(0, now);
  }
  private writeRole(id: string, param: NativeCorrectionParam, now: number) {
    const state = this.roles.get(id);
    if (state) state.support.write(param, now);
    else this.close(param, now);
  }
  private refreshRole(id: string, now: number) {
    for (const bank of this.banks.values()) {
      const index = bank.ids.indexOf(id);
      if (index >= 0) this.writeRole(id, bank.params[index]!, now);
    }
  }

  rampNative(id: string, identity: object, value: 0 | 1, start: number, end: number, now: number) {
    const state = this.roles.get(id);
    if (!state || state.identity !== identity || !Number.isFinite(start) || !Number.isFinite(end) || end < start || start < now) return;
    const nativeFrom = state.native.at(start);
    const supportFrom = state.support.at(start);
    state.native.change(start, value, end);
    if (value === 0) {
      // Repeated removal cannot stretch a fade already on its way to zero.
      const priorZero = state.support.nextZero(start);
      state.support.change(start, 0, Math.min(end, priorZero ?? end));
    } else if (unity(nativeFrom) && unity(supportFrom)) {
      // Restore was cancelled before the native ever left.
      state.support.change(start, 1);
    } else {
      // Stay closed during the native return, then gently recover. If the
      // previous removal was interrupted, finish its zeroing by the earlier
      // of the old deadline and the new return end.
      const priorZero = state.support.nextZero(start);
      state.support.change(start, 0, Math.min(end, priorZero ?? start + RAMP));
      state.support.change(end, 0);
      state.support.change(end, 1, end + RAMP);
    }
    state.native.prune(now);
    this.refreshRole(id, now);
    state.support.prune(now);
  }

  cancelNative(id: string, identity: object, now: number, override?: 0 | 1) {
    const state = this.roles.get(id);
    if (!state || state.identity !== identity) return;
    const held = override ?? state.native.at(now);
    const current = state.support.at(now);
    const priorZero = state.support.nextZero(now);
    state.native.change(now, held);
    if (override !== undefined) {
      // Sync/seek explicitly snaps the native input. Match the same clock.
      state.support.change(now, override);
    } else if (unity(held)) {
      state.support.change(now, 1, unity(current) ? now : now + RAMP);
    } else if (held === 0 || current === 0) {
      state.support.change(now, 0);
    } else {
      // A partial native gain is not restoration. Fade out conservatively
      // and never reopen until a subsequent genuine native return.
      state.support.change(now, 0, Math.min(now + RAMP, priorZero ?? now + RAMP));
    }
    state.native.prune(now);
    this.refreshRole(id, now);
    state.support.prune(now);
  }
}
