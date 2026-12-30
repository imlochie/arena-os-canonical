export type HighBankHalf={activeWindows:number;combinedDeltaDb:number;medianDeltaDb:number;deficitShare:number;correlation:number;gainAlignedResidualDb:number};
export type NativeHighBankFidelity={
 version:"complete-bank-upper-spectrum-v1";sourceId:string;sourceChecksumSha256:string;frames:number;halves:[HighBankHalf,HighBankHalf];
};
const sha=(x:string)=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const db=(x:number)=>10*Math.log10(Math.max(1e-12,x));
const finite=(n:number)=>Number.isFinite(n);
export function validNativeHighBankFidelity(x:NativeHighBankFidelity|undefined,sourceId:string,sourceChecksumSha256:string){
 return !!x&&x.version==="complete-bank-upper-spectrum-v1"&&x.sourceId===sourceId&&x.sourceChecksumSha256===sourceChecksumSha256&&sha(sourceChecksumSha256)&&
 Number.isSafeInteger(x.frames)&&x.frames>=45*44100&&x.frames<=300*44100&&Array.isArray(x.halves)&&x.halves.length===2&&x.halves.every(h=>!!h&&Number.isSafeInteger(h.activeWindows)&&h.activeWindows>=20&&
 [h.combinedDeltaDb,h.medianDeltaDb,h.deficitShare,h.correlation,h.gainAlignedResidualDb].every(finite)&&h.deficitShare>=0&&h.deficitShare<=1&&h.correlation>=0&&h.correlation<=1&&h.gainAlignedResidualDb<=0&&Math.abs(h.gainAlignedResidualDb-db(1-h.correlation*h.correlation))<=1e-5);
}
/** Both independently measured halves must recover spectral distance from
 * the original by at least 1 dB and improve gain-aligned residual by 6 dB
 * (fourfold error-power reduction), without an overshoot or single-window
 * shortcut. The evidence only recommends auditioning a complete bank. */
export function recoveredNativeHighBank(a:NativeHighBankFidelity,b:NativeHighBankFidelity){
 return validNativeHighBankFidelity(a,a.sourceId,a.sourceChecksumSha256)&&validNativeHighBankFidelity(b,a.sourceId,a.sourceChecksumSha256)&&a.frames===b.frames&&a.halves.every((h,i)=>{
  const z=b.halves[i]!;
  return h.activeWindows===z.activeWindows&&h.combinedDeltaDb<=-2&&h.deficitShare>=.6&&
   Math.abs(z.combinedDeltaDb)<=2.5&&Math.abs(h.combinedDeltaDb)-Math.abs(z.combinedDeltaDb)>=1&&
   Math.abs(h.medianDeltaDb)-Math.abs(z.medianDeltaDb)>=.5&&z.gainAlignedResidualDb<=h.gainAlignedResidualDb-6&&z.correlation>h.correlation;
 });
}
/** A distinct finding from energy recovery. An alternate may reconstruct
 * the original waveform far more faithfully at the wrong absolute level.
 * Offer an explicit audition only for a tenfold error-power reduction in
 * BOTH halves ending ≤−18 dB, with no material energy-distance regression.
 * Do not conflate this with recovering high-band level or drum isolation. */
export function closerNativeHighWaveform(a:NativeHighBankFidelity,b:NativeHighBankFidelity){
 return validNativeHighBankFidelity(a,a.sourceId,a.sourceChecksumSha256)&&validNativeHighBankFidelity(b,a.sourceId,a.sourceChecksumSha256)&&a.frames===b.frames&&a.halves.every((h,i)=>{
  const z=b.halves[i]!;
  return h.activeWindows===z.activeWindows&&z.gainAlignedResidualDb<=-18&&z.gainAlignedResidualDb<=h.gainAlignedResidualDb-10&&
   Math.abs(z.combinedDeltaDb)<=Math.abs(h.combinedDeltaDb)+.5&&Math.abs(z.medianDeltaDb)<=Math.abs(h.medianDeltaDb)+.5&&z.correlation>h.correlation;
 });
}
