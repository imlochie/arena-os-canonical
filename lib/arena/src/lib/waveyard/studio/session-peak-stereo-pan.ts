/** WebAudio StereoPanner stereo-source matrix (not the mono equal-power law).
 * Rows are output L/R, columns input L/R. Static center and hard pans use
 * exact coefficients; interior pans retain the same trigonometric law as
 * Session's StereoPanner and the protected export's FFmpeg pan filter. */
export type SessionPeakStereoMatrix=readonly [readonly [number,number],readonly [number,number]];
export function sessionPeakStereoMatrix(pan:number):SessionPeakStereoMatrix {
  if(!Number.isFinite(pan)||pan < -1||pan > 1)throw new Error("Invalid static stereo pan.");
  if(pan===0)return [[1,0],[0,1]];
  if(pan===-1)return [[1,1],[0,0]];
  if(pan===1)return [[0,0],[1,1]];
  const angle=(pan<0?pan+1:pan)*Math.PI/2;
  const cosine=Math.cos(angle),sine=Math.sin(angle);
  return pan<0?[[1,cosine],[0,sine]]:[[cosine,0],[sine,1]];
}
