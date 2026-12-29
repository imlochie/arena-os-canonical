import {clipTempoMapMatches,parsePersistedClipTempoMap,type ClipTempoMapIdentity,type PersistedClipTempoMap} from "./local-tempo-map";
/** Split the exact prepared waveform, not the source or the WSOLA search.
 * The parent taper stays relative to the original complete placement.
 * Both new clips retain their full preparation identity and exact frame
 * extent; neither has a new crossfade at the no-op split boundary. */
export function splitVerifiedPreparedVocalMap(input:{
 map:PersistedClipTempoMap;before:ClipTempoMapIdentity;rightClipId:string;splitOffsetMs:number;
}):{left:PersistedClipTempoMap;right:PersistedClipTempoMap;splitFrame:number}|null{
 const {map,before,rightClipId,splitOffsetMs}=input;
 const p=map.preparedRole,ratio=map.uniformStretchRatio;
 if(!p||p.nativeRepeatStartFrame!==undefined||!ratio||!p.taper||p.renderMode!==undefined&&p.renderMode!=="fused-vocal-v1"&&p.renderMode!=="vocal-intensity-clock-v1"||!clipTempoMapMatches(map,before)||
  !rightClipId||rightClipId===before.clipId||!Number.isSafeInteger(splitOffsetMs)||splitOffsetMs<100||splitOffsetMs>before.durationMs-100)return null;
 const boundaryMs=before.timelineStartMs+splitOffsetMs;
 const splitFrame=Math.round(boundaryMs*44.1)-p.timelineStartFrame;
 if(!Number.isSafeInteger(splitFrame)||splitFrame<4410||p.clipFrames-splitFrame<4410)return null;
 const start=p.draftSlice?.startFrame??0,parentClipFrames=p.draftSlice?.parentClipFrames??p.clipFrames;
 const make=(clipId:string,relativeStart:number,frames:number)=>{
  const timelineStartFrame=p.timelineStartFrame+relativeStart,timelineStartMs=Math.round(timelineStartFrame/44.1);
  const durationMs=Math.round((timelineStartFrame+frames)/44.1)-timelineStartMs;
  const outputMs=frames/44.1,sourceMs=outputMs/ratio;
  const raw={...map,clipId,timelineStartMs,durationMs,points:[{sourceMs:0,outputMs:0},{sourceMs:sourceMs/2,outputMs:outputMs/2},{sourceMs,outputMs}],
   baselineFit:{matchedBeats:0,comparedBeats:1,meanErrorMs:0},correctedFit:{matchedBeats:0,comparedBeats:1,meanErrorMs:0},
   preparedRole:{...p,timelineStartFrame,clipFrames:frames,draftSlice:{startFrame:start+relativeStart,parentClipFrames}}};
  const result=parsePersistedClipTempoMap(raw);
  return result&&clipTempoMapMatches(result,{...before,clipId,timelineStartMs,durationMs})?result:null;
 };
 const left=make(before.clipId,0,splitFrame),right=make(rightClipId,splitFrame,p.clipFrames-splitFrame);
 if(!left||!right||left.durationMs+right.durationMs!==before.durationMs||right.timelineStartMs!==boundaryMs)return null;
 return {left,right,splitFrame};
}

/** Quiet boundary proof uses the actual prepared waveform, both sides.
 * A low reading from only one side would hide a cut into an active word. */
export function measurePreparedCutQuietness(samples:Float32Array,centerFrame:number){
 const n=529; // ~12ms at the exact native 44.1kHz clock.
 if(!Number.isSafeInteger(centerFrame)||centerFrame<n||centerFrame+n>samples.length/2||samples.length%2)return null;
 const measure=(from:number,to:number)=>{
  let power=0,peak=0;
  for(let i=from*2;i<to*2;i++){const v=samples[i]!;if(!Number.isFinite(v))return null;power+=v*v;peak=Math.max(peak,Math.abs(v));}
  return {rmsDb:10*Math.log10(Math.max(1e-20,power/((to-from)*2))),peakDb:20*Math.log10(Math.max(1e-10,peak))};
 };
 const left=measure(centerFrame-n,centerFrame),right=measure(centerFrame,centerFrame+n);
 if(!left||!right)return null;
 return {left,right,quiet:[left,right].every(x=>x.rmsDb<=-45&&x.peakDb<=-35)};
}

/** Propose a nearby frame-exact cut, not a musical phrase label. Search a
 * bounded range of milliseconds around the user's rough cursor using the
 * whole prepared parent clock; the chosen position must be explicitly
 * approved, never silently snap the edit. */
export function findQuietPreparedVocalCut(input:{
 map:PersistedClipTempoMap;requestedOffsetMs:number;radiusMs:number;
 rawWindowStartFrame:number;preparedWindow:Float32Array;
}){
 const {map,requestedOffsetMs,radiusMs,rawWindowStartFrame,preparedWindow}=input,p=map.preparedRole;
 if(!p||p.nativeRepeatStartFrame!==undefined||!p.taper||p.renderMode!==undefined&&p.renderMode!=="fused-vocal-v1"&&p.renderMode!=="vocal-intensity-clock-v1"||!Number.isSafeInteger(requestedOffsetMs)||requestedOffsetMs<100||requestedOffsetMs>map.durationMs-100||
 !Number.isSafeInteger(radiusMs)||radiusMs<0||radiusMs>250||!Number.isSafeInteger(rawWindowStartFrame)||rawWindowStartFrame<0||
 preparedWindow.length%2||rawWindowStartFrame+preparedWindow.length/2>p.preparedFrames||preparedWindow.length>44100*2*2)return null;
 const base=p.draftSlice?.startFrame??0;
 for(let distance=0;distance<=radiusMs;distance++){
  const offsets=distance===0?[requestedOffsetMs]:[requestedOffsetMs-distance,requestedOffsetMs+distance];
  const candidates=offsets.flatMap(offsetMs=>{
   if(offsetMs<100||offsetMs>map.durationMs-100)return [];
   const localFrame=Math.round((map.timelineStartMs+offsetMs)*44.1)-p.timelineStartFrame;
   if(localFrame<4410||p.clipFrames-localFrame<4410)return [];
   const sourceFrame=base+localFrame,measurement=measurePreparedCutQuietness(preparedWindow,sourceFrame-rawWindowStartFrame);
   return measurement?.quiet?[{offsetMs,sourceFrame,localFrame,distanceMs:distance,measurement}]:[];
  });
  if(candidates.length)return candidates.sort((a,b)=>Math.max(a.measurement.left.rmsDb,a.measurement.right.rmsDb)-Math.max(b.measurement.left.rmsDb,b.measurement.right.rmsDb)||a.offsetMs-b.offsetMs)[0]!;
 }
 return null;
}