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
/** WebKit can report one full-length retained lane at EOF while the
 * rest of the same bank is still running. Do not guess its restart
 * from the first lane: require a strict majority of the *other* active
 * bank members, at least two independently settled clocks, and enough
 * real playable media remaining to perform a bounded recovery.
 * A legitimate short lane or natural bank ending is never restarted. */
export function selectPrematureEndRecoveryAnchor<T extends {paused:boolean;seeking:boolean;ended:boolean;currentTime:number;duration:number}>(
 element:T,elements:readonly(T|null|undefined)[],
):T|undefined{
 if(!element.paused||!element.ended||element.seeking||!Number.isFinite(element.duration)||element.duration<=0||
  !Number.isFinite(element.currentTime)||element.currentTime<element.duration-.1||!elements.includes(element))return undefined;
 return selectRecoveryPeerAnchor(element,elements,element.duration);
}
export function selectRecoveryPeerAnchor<T extends {paused:boolean;seeking:boolean;ended:boolean;currentTime:number;duration:number}>(element:T,elements:readonly(T|null|undefined)[],duration:number):T|undefined{
 if(!elements.includes(element)||!Number.isFinite(duration)||duration<=0)return undefined;
 const others=elements.filter(e=>e!==element);
 const eligible=others.filter((e):e is T=>!!e&&!e.paused&&!e.ended&&!e.seeking&&Number.isFinite(e.currentTime)&&e.currentTime>=0&&
  Number.isFinite(e.duration)&&e.currentTime<Math.min(duration,e.duration)-.5);
 const sorted=[...eligible].sort((a,b)=>a.currentTime-b.currentTime);
 let best:T[]=[];
 for(let i=0;i<sorted.length;i++){
  const cluster=sorted.slice(i).filter(e=>e.currentTime-sorted[i]!.currentTime<=.075);
  if(cluster.length>best.length)best=cluster;
 }
 return best.length>=2&&best.length>others.length/2?eligible.find(e=>best.includes(e)):undefined;
}
/** During a single-lane PCM recovery only the retained media lanes can
 * vote. Missing retained lanes still count; the deliberately replaced lane
 * does not. A first/stale lane cannot override two out of three peers. */
export function selectRetainedPeerClock<T extends {paused:boolean;seeking:boolean;ended:boolean;currentTime:number}>(elements:readonly(T|null|undefined)[]):T|undefined{
 const eligible=elements.filter((e):e is T=>!!e&&!e.paused&&!e.ended&&!e.seeking&&Number.isFinite(e.currentTime));
 const sorted=[...eligible].sort((a,b)=>a.currentTime-b.currentTime);
 let best:T[]=[];
 for(let i=0;i<sorted.length;i++){
  const group=sorted.slice(i).filter(e=>e.currentTime-sorted[i]!.currentTime<=.075);
  if(group.length>best.length)best=group;
 }
 return best.length>=2&&best.length>elements.length/2?eligible.find(e=>best.includes(e)):undefined;
}
/** A scheduled PCM lane and the surviving media clocks must keep agreeing.
 * Never resync a healthy peer with a stale/uncorroborated DOM clock. One
 * short clock-report discontinuity is tolerated, not a persistent split. */
export class RecoveredPeerClockGuard {
 private disagreementSince:number|null=null;
 observe(now:number,pcmSeconds:number,peerSeconds:readonly(number|undefined)[]):"aligned"|"pending"|"fail"{
  if(peerSeconds.length>=2&&peerSeconds.every(t=>t!==undefined&&Number.isFinite(t)&&Math.abs(t-pcmSeconds)<=.15)){this.disagreementSince=null;return "aligned";}
  if(this.disagreementSince===null)this.disagreementSince=now;
  return now-this.disagreementSince>=200?"fail":"pending";
 }
}
export class PausedChannelRecovery {
  private observed=new Map<string,number>();
  private attempted=new Set<string>();
  private pending=new Set<string>();
  observe(id:string,now:number,state:{paused:boolean;ended:boolean;seeking:boolean},prematureEnd=false):"none"|"resume"|"fail"{
    if(!state.paused||state.ended&&!prematureEnd){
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
  beginPrematureEnd(id:string):"none"|"resume"|"fail"{
    if(this.pending.has(id))return "none";
    if(this.attempted.has(id))return "fail";
    this.attempted.add(id);this.pending.add(id);return "resume";
  }
  isPending(id:string){return this.pending.has(id);}
  settled(id:string){this.pending.delete(id);this.observed.delete(id);}
}
