import type {DrumTextureBand} from "./drum-texture-context";
const BANDS=["low","low-mid","mid","high"] as const;
export type NativeRhythmTextureBand={band:DrumTextureBand;train:number;heldout:number;trainWindows:number;heldoutWindows:number;firstHalfWindows:number;secondHalfWindows:number};
export type NativeRhythmTextureEvidence={version:"rhythm-texture-pocket-v1";periodMs:number;spanMs:number;bands:NativeRhythmTextureBand[]};
export function nativeRhythmTextureAccepted(e:NativeRhythmTextureEvidence|null){
 if(!e||e.version!=="rhythm-texture-pocket-v1"||!Number.isFinite(e.periodMs)||e.periodMs<250||e.periodMs>1200||
 !Number.isFinite(e.spanMs)||e.spanMs<45000||e.spanMs>360000||!Array.isArray(e.bands)||e.bands.length!==4||BANDS.some(b=>e.bands.filter(x=>x.band===b).length!==1))return false;
 const good=(b:NativeRhythmTextureBand)=>[b.train,b.heldout].every(x=>Number.isFinite(x)&&x>=.60&&x<=1+1e-9)&&
  [b.trainWindows,b.heldoutWindows,b.firstHalfWindows,b.secondHalfWindows].every(n=>Number.isSafeInteger(n)&&n>=4)&&
  b.firstHalfWindows+b.secondHalfWindows===b.trainWindows+b.heldoutWindows;
 return e.bands.every(good);
}
