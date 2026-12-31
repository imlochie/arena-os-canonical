import {sessionPeakStereoMatrix} from "../studio/session-peak-stereo-pan";

/** WebAudio StereoPannerNode stereo-input law, unlike the historical
 * equal-power mono-source gains. Clip/track gains precede the panner. */
export function sessionPeakStereoPanner(pan: number): string {
  const matrix=sessionPeakStereoMatrix(pan);
  if (pan === 0) return "pan=stereo|c0=c0|c1=c1";
  if (pan === -1) return "pan=stereo|c0=c0+c1|c1=0*c1";
  if (pan === 1) return "pan=stereo|c0=0*c0|c1=c0+c1";
  const cosine=(pan<0?matrix[0][1]:matrix[0][0]).toFixed(16);
  const sine=(pan<0?matrix[1][1]:matrix[1][0]).toFixed(16);
  return pan < 0
    ? `pan=stereo|c0=c0+${cosine}*c1|c1=${sine}*c1`
    : `pan=stereo|c0=${cosine}*c0|c1=c1+${sine}*c0`;
}

/** Static session marker path: keep float throughout the premaster. No
 * resampling, hidden clip movement or static normalization here. */
export function sessionPeakStaticClipFilter(input: {
  inputIndex: number;
  startFrame: number;
  sourceOffsetFrame: number;
  clipFrames: number;
  timelineFrames: number;
  gain: number;
  trackVolume: number;
  pan: number;
  label: string;
}): string {
  const { inputIndex, startFrame, sourceOffsetFrame, clipFrames, timelineFrames, gain, trackVolume, pan, label } = input;
  if (![inputIndex, startFrame, sourceOffsetFrame, clipFrames, timelineFrames].every(Number.isSafeInteger) ||
      inputIndex < 0 || startFrame < 0 || sourceOffsetFrame < 0 || clipFrames <= 0 ||
      !Number.isSafeInteger(sourceOffsetFrame + clipFrames) || !Number.isSafeInteger(startFrame + clipFrames) ||
      startFrame + clipFrames > timelineFrames || !Number.isFinite(gain) || gain < 0 || gain > 4 ||
      !Number.isFinite(trackVolume) || trackVolume < 0 || trackVolume > 2 || !/^[a-z][a-z0-9_]*$/i.test(label)) {
    throw new Error("Invalid static stereo clip geometry or gain.");
  }
  return `[${inputIndex}:a]atrim=start_sample=${sourceOffsetFrame}:end_sample=${sourceOffsetFrame + clipFrames},asetpts=PTS-STARTPTS,aformat=sample_rates=44100:channel_layouts=stereo:sample_fmts=fltp,volume=${gain},volume=${trackVolume},${sessionPeakStereoPanner(pan)},adelay=${startFrame}S|${startFrame}S,apad=whole_len=${timelineFrames},atrim=end_sample=${timelineFrames},aformat=sample_rates=44100:channel_layouts=stereo:sample_fmts=fltp[${label}]`;
}

/** Exact selected role bank files are canonical 44-byte PCM16 stereo WAVs.
 * Validate format and declared data span, rather than guessing frames from
 * rounded whole-second DB metadata or loading the entire track into memory. */
export function canonicalSessionPeakWavFrames(header: Buffer, fileSize: number): number | null {
  if (header.length !== 44 || !Number.isSafeInteger(fileSize) || fileSize <= 44 ||
      header.toString("ascii",0,4)!=="RIFF" || header.readUInt32LE(4)!==fileSize-8 ||
      header.toString("ascii",8,12)!=="WAVE" || header.toString("ascii",12,16)!=="fmt " ||
      header.readUInt32LE(16)!==16 || header.readUInt16LE(20)!==1 || header.readUInt16LE(22)!==2 ||
      header.readUInt32LE(24)!==44100 || header.readUInt32LE(28)!==44100*4 ||
      header.readUInt16LE(32)!==4 || header.readUInt16LE(34)!==16 ||
      header.toString("ascii",36,40)!=="data" || header.readUInt32LE(40)!==fileSize-44 || (fileSize-44)%4!==0) return null;
  return (fileSize-44)/4;
}
