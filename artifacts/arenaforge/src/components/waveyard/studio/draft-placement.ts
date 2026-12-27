export type DraftPlacement={remixId:string;version:number;clipId:string;startMs:number;durationMs:number;deltaMs:number};
export function draftPlacementDelta(startMs:number, displacementPx:number, zoom:number):number|null{
 if(![startMs,displacementPx,zoom].every(Number.isFinite)||startMs<0||!Number.isSafeInteger(startMs)||zoom<=0)return null;
 const delta=Math.max(-Math.min(5000,startMs),Math.min(5000,Math.round(displacementPx/zoom*1000)));
 return Math.abs(delta)>=10?delta:null;
}
export function draftPlacementMatches(p:DraftPlacement,remixId:string,version:number,clip:{id?:string;timelineStartMs:number;durationMs:number}){
 return p.remixId===remixId&&p.version===version&&p.clipId===clip.id&&p.startMs===clip.timelineStartMs&&p.durationMs===clip.durationMs;
}
