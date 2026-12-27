import type {AutomationPoint} from "../types/arrangement-automation";
/** Exact sample-clock volume, shared by native exports and bounded preview.
 * Points are absolute arrangement milliseconds and extend at both ends. */
export function nativeVolumeEvaluator(points:readonly AutomationPoint[],fallback:number){
 const ordered=[...points].sort((a,b)=>a.timelineMs-b.timelineMs);
 let cursor=0;
 return (t:number)=>{
  if(!ordered.length)return fallback;
  if(t<=ordered[0]!.timelineMs){cursor=0;return ordered[0]!.value;}
  while(cursor>0&&t<ordered[cursor]!.timelineMs)cursor--;
  while(cursor+1<ordered.length&&t>=ordered[cursor+1]!.timelineMs)cursor++;
  const a=ordered[cursor]!,b=ordered[cursor+1];
  return b?a.value+(b.value-a.value)*(t-a.timelineMs)/(b.timelineMs-a.timelineMs):a.value;
 };
}
