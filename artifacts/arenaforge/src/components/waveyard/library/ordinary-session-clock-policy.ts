type OrdinarySessionClockOptions = {
  webKitOriginalClock: boolean;
  verifiedOriginalClock: boolean;
  preview: boolean;
  savedBlend: boolean;
  rate: number;
  keyShiftSemitones: number;
  active: boolean;
  staging: boolean;
  performanceDisabled: boolean;
  parked: boolean;
};

/** Select only a policy. This does not certify any source or trigger a retry.
 * The transport separately checks actual authority failure, current immutable
 * exact local bank, output context, cue, visibility and one-attempt budget.
 * Healthy native playback stays default unless the WebKit preference is on.
 */
export function ordinarySessionClockPolicy(options: OrdinarySessionClockOptions) {
  const supportsNative = !options.preview && !options.savedBlend
    && Math.abs(options.rate - 1) <= 1e-6 && options.keyShiftSemitones === 0;
  const canUseOriginalClock = options.webKitOriginalClock && supportsNative;
  return {
    canUseOriginalClock,
    preferOriginalClock: options.verifiedOriginalClock && canUseOriginalClock,
    allowAutomaticFaultRecovery: supportsNative && options.active && !options.staging
      && !options.performanceDisabled && !options.parked,
  };
}
