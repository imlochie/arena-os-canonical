/** A visible, already-running media deck may unexpectedly lose just one
 * channel after a browser seek. Don't leave a silent rhythm section labelled
 * as playing or restart other channels to fix it. One bounded recovery per
 * channel and play request; repeated interruptions surface as an error.
 */
export const CHANNEL_INTERRUPTION_GRACE_MS=75;
export const CHANNEL_RECOVERY_TIMEOUT_MS=300;
/** A browser may be paused while seeking, but seeking is not proof the deck
 * will ever advance. Keep the original interruption deadline rather than
 * clearing it on every retried seek. */
const CHANNEL_SEEK_GRACE_MS=100;
export function needsRunningChannelResync(element:{paused:boolean;seeking:boolean;ended:boolean;currentTime:number},anchorTime:number){
  return !element.paused&&!element.seeking&&!element.ended&&Number.isFinite(anchorTime)
    &&Number.isFinite(element.currentTime)&&Math.abs(element.currentTime-anchorTime)>.075;
}
/** A replaced or stalled first HTML media lane is not authority to rewind
 * three mutually advancing original lanes. Only a strict majority of the
 * whole active bank, agreeing within the existing 75ms correction bound,
 * can overrule its original order. No majority: retain the first running
 * lane (prefer a settled seek) rather than fabricate a clock or median
 * between conflicting clusters. The shared PCM clock never calls this. */
export function selectRunningChannelAnchor<T extends {paused:boolean;seeking:boolean;ended:boolean;currentTime:number}>(elements:readonly (T|null|undefined)[]):T|undefined{
 const running=elements.filter((e):e is T=>!!e&&!e.paused&&!e.ended&&Number.isFinite(e.currentTime));
 const settled=running.filter(e=>!e.seeking);
 if(settled.length>=3){
  const sorted=[...settled].sort((a,b)=>a.currentTime-b.currentTime);
  let best:T[]=[];
  for(let i=0;i<sorted.length;i++){
   const group=sorted.slice(i).filter(e=>e.currentTime-sorted[i]!.currentTime<=.075);
   if(group.length>best.length)best=group;
  }
  if(best.length>elements.length/2)return settled.find(e=>best.includes(e));
 }
 return settled[0]??running[0];
}
export class PausedChannelRecovery {
  private observed=new Map<string,number>();
  private attempted=new Set<string>();
  private pending=new Set<string>();
  observe(id:string,now:number,state:{paused:boolean;ended:boolean;seeking:boolean}):"none"|"resume"|"fail"{
    if(!state.paused||state.ended){
      this.observed.delete(id);
      return "none";
    }
    if(this.pending.has(id))return "none";
    const since=this.observed.get(id);
    if(since===undefined){this.observed.set(id,now);return "none";}
    if(now-since<(state.seeking?CHANNEL_SEEK_GRACE_MS:CHANNEL_INTERRUPTION_GRACE_MS))return "none";
    if(this.attempted.has(id))return "fail";
    this.attempted.add(id);
    this.pending.add(id);
    return "resume";
  }
  settled(id:string){this.pending.delete(id);this.observed.delete(id);}
}
