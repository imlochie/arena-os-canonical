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
/** HTML time reports advance in decoder-sized steps. Never propagate one
 * snapshot into a seek on every RAF. Require a persistent signed discrepancy
 * against a strict peer quorum. A large confirmed split can use the exact PCM
 * fallback without repeatedly disturbing the decoder. */
export class RunningChannelDriftGuard {
 private observed=new Map<string,{since:number;last:number;sign:number;count:number}>();
 private correctedAt=new Map<string,number>();
 observe(id:string,now:number,deltaSeconds:number|null,advancingAuthority=true):"none"|"seek"|"recover"{
  const previous=this.observed.get(id);
  // Decoder currentTime updates arrive in blocks. A brief missing quorum
  // doesn't disprove a measured split, but stale evidence never acts.
  if(deltaSeconds===null||!Number.isFinite(deltaSeconds)){
    if(previous&&now-previous.last>200)this.observed.delete(id);
    return "none";
  }
  if(Math.abs(deltaSeconds)<=.075){this.observed.delete(id);return "none";}
  const sign=Math.sign(deltaSeconds);
  if(!previous||previous.sign!==sign||now-previous.last>200){this.observed.set(id,{since:now,last:now,sign,count:1});return "none";}
  previous.count++;previous.last=now;
  if(now-previous.since<150||previous.count<3||!advancingAuthority)return "none";
  const last=this.correctedAt.get(id);
  if(last!==undefined&&now-last<350)return "none";
  if(Math.abs(deltaSeconds)>=.25||last!==undefined&&Math.abs(deltaSeconds)>=.15)return "recover";
  // One bounded correction per second for a small, corroborated drift. A
  // transient decoder report or missing quorum never touches any lane.
  if(last!==undefined&&now-last<1000)return "none";
  this.correctedAt.set(id,now);this.observed.delete(id);return "seek";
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

/** Two contradictory running clock clusters have no source authority. Do not
 * let the first media element silently set the playhead or seek a healthy
 * peer. A single outlier is handled by the ordinary strict-quorum guard;
 * decoder-block-sized reporting variation alone is not a large split. */
export class AmbiguousBankClockGuard {
 private since:number|null=null;
 private last:number|null=null;
 private acceptedCue:number;
 constructor(acceptedCue:number){this.acceptedCue=acceptedCue;}
 get cue(){return this.acceptedCue;}
 observe<T extends {paused:boolean;seeking:boolean;ended:boolean;currentTime:number}>(now:number,elements:readonly(T|null|undefined)[]):"clear"|"pending"|"fail"{
  if(!Number.isFinite(now)||elements.length<3||elements.some(e=>!e||e.paused||e.seeking||e.ended||!Number.isFinite(e.currentTime))){
   this.since=null;this.last=null;return "clear";
  }
  const quorum=selectRetainedPeerClock(elements);
  if(quorum){this.acceptedCue=quorum.currentTime;this.since=null;this.last=null;return "clear";}
  const times=elements.map(e=>e!.currentTime),spread=Math.max(...times)-Math.min(...times);
  if(spread<.25){this.since=null;this.last=null;return "clear";}
  // A long observation gap never proves continuous disagreement.
  if(this.since===null||this.last===null||now-this.last>200||now<this.last)this.since=now;
  this.last=now;
  return now-this.since>=300?"fail":"pending";
 }
}

/** Clock agreement alone is insufficient: WebKit can retain three equal
 * currentTime reports while a fourth decoder really advances. An advancing
 * majority must corroborate any running coordinate used for a correction,
 * persisted playhead, or scheduled recovery. Treat a decoder-sized forward
 * quantisation step as possible progress, but not a seek/jump or frozen
 * clock. The independent timer and RAF share this observer per play epoch. */
type RunningMediaClock={paused:boolean;seeking:boolean;ended:boolean;currentTime:number};
type LaneProgress={sampleAt:number;samplePosition:number;progressAt:number;progressPosition:number;freshAt:number|null};
export class AdvancingBankClockGuard<T extends RunningMediaClock>{
 private lanes=new Map<T,LaneProgress>();
 private splitSince:number|null=null;
 private splitLast:number|null=null;
 // Independent evidence for a prolonged unresolved staircase of decoder
 // reports. Unlike a severe split, a brief sub-250ms step cannot repeatedly
 // erase still-large disagreement while authority remains absent.
 private authorityLostSince:number|null=null;
 private authorityLostLast:number|null=null;
 // A large whole-bank split can persist even when fleeting retained peer
 // majorities repeatedly reset the no-authority guard. A separate longer
 // observation budget protects the accepted cue without choosing a lane.
 private unresolvedLargeSince:number|null=null;
 private unresolvedLargeLast:number|null=null;
 private acceptedCue:number;
 constructor(acceptedCue:number){this.acceptedCue=acceptedCue;}
 get cue(){return this.acceptedCue;}
 // Explicit correction or seek cannot constitute a decoder's own progress.
 invalidate(element:T){this.lanes.delete(element);}
 observe(now:number,elements:readonly(T|null|undefined)[],rate=1,wholeBankEvidence=true):{anchor:T|undefined;status:"clear"|"pending"|"fail";cue:number}{
  if(!Number.isFinite(now)||!Number.isFinite(rate)||rate<=0)return {anchor:undefined,status:"pending",cue:this.cue};
  const candidates=elements.filter((e):e is T=>!!e&&!e.paused&&!e.ended&&!e.seeking&&Number.isFinite(e.currentTime)&&e.currentTime>=0);
  const active=new Set(candidates);
  for(const e of this.lanes.keys())if(!active.has(e))this.lanes.delete(e);
  const fresh:T[]=[];
  for(const e of candidates){
   const current=e.currentTime,prior=this.lanes.get(e);
   const reset=()=>{this.lanes.set(e,{sampleAt:now,samplePosition:current,progressAt:now,progressPosition:current,freshAt:null});};
   if(!prior||now<prior.sampleAt||now-prior.sampleAt>200){reset();continue;}
   const elapsed=now-prior.sampleAt,delta=current-prior.samplePosition;
   // A currentTime value can advance in blocks (WebKit ~93ms).
   // >150ms beyond the plausible elapsed source rate is not continuous
   // playback evidence. Check even between two calls at the same timestamp.
   if(delta<-.015||delta>elapsed/1000*rate+.15){reset();continue;}
   prior.samplePosition=current;prior.sampleAt=now;
   const span=now-prior.progressAt,advance=current-prior.progressPosition;
   if(span>200){prior.progressAt=now;prior.progressPosition=current;prior.freshAt=null;}
   else if(advance>=.035*Math.min(1,rate)&&span>=10){
    if(advance<=span/1000*rate+.15)prior.freshAt=now;
    else prior.freshAt=null;
    prior.progressAt=now;prior.progressPosition=current;
   }
   // This horizon is shorter than the 150ms drift-correction confirmation.
   // A stationary majority cannot mature a newly observed correction.
   if(prior.freshAt!==null&&now-prior.freshAt<=125)fresh.push(e);
  }
  // Preserve the original denominator, including unavailable/held lanes;
  // the recovered lane can be omitted by the caller once it is PCM-owned.
  const sorted=[...fresh].sort((a,b)=>a.currentTime-b.currentTime);
  let best:T[]=[];
  for(let i=0;i<sorted.length;i++){
   const group=sorted.slice(i).filter(e=>e.currentTime-sorted[i]!.currentTime<=.075);
   if(group.length>best.length)best=group;
  }
  const anchor=best.length>=2&&best.length>elements.length/2?fresh.find(e=>best.includes(e)):undefined;
  // Do not reset the independent large-disagreement budget merely because
  // three of four currentTime reports briefly form a majority. Let target-only
  // repair act first; if it actually starts, the caller stops observing whole
  // native bank evidence until the new playback epoch. An excluded-target
  // authority query is not evidence of complete-bank alignment.
  const reports=elements.filter((e):e is T=>!!e&&!e.paused&&!e.ended&&Number.isFinite(e.currentTime));
  const spread=reports.length>=3?Math.max(...reports.map(x=>x.currentTime))-Math.min(...reports.map(x=>x.currentTime)):0;
  let unresolvedLarge=false;
  if(wholeBankEvidence){
   if(elements.length>=3&&candidates.length===elements.length&&spread>=.25){
    if(this.unresolvedLargeSince===null||this.unresolvedLargeLast===null||now-this.unresolvedLargeLast>200||now<this.unresolvedLargeLast)this.unresolvedLargeSince=now;
    this.unresolvedLargeLast=now;unresolvedLarge=now-this.unresolvedLargeSince>=900;
   }else if(candidates.length!==elements.length||this.unresolvedLargeLast===null||now-this.unresolvedLargeLast>200||now<this.unresolvedLargeLast||(anchor&&spread<=.075)){
    this.unresolvedLargeSince=null;this.unresolvedLargeLast=null;
   }
  }
  if(anchor){
   this.acceptedCue=Math.max(this.acceptedCue,anchor.currentTime);this.splitSince=null;this.splitLast=null;
   this.authorityLostSince=null;this.authorityLostLast=null;
   return {anchor,status:unresolvedLarge?"fail":"clear",cue:this.cue};
  }
  // Decoder-block jitter alone is not ambiguous. Require real large
  // divergence and continuous, independently observed lack of authority.
  // Keep the original severe-split policy intact. The separate, longer
  // watchdog needs a complete settled running bank and repeatedly substantial
  // (>=150ms) disagreement. A healthy fresh majority is the only clock
  // authority; low spread alone never advances/validates the saved cue.
  // Missing or interrupted qualifying evidence cannot mature an old fault.
  let sustainedLoss=false;
  if(elements.length>=3&&candidates.length===elements.length&&spread>=.15){
   if(this.authorityLostSince===null||this.authorityLostLast===null||now-this.authorityLostLast>200||now<this.authorityLostLast)this.authorityLostSince=now;
   this.authorityLostLast=now;
   sustainedLoss=now-this.authorityLostSince>=650;
  }else if(candidates.length!==elements.length||this.authorityLostLast===null||now-this.authorityLostLast>200||now<this.authorityLostLast){
   this.authorityLostSince=null;this.authorityLostLast=null;
  }
  if(spread<.25){this.splitSince=null;this.splitLast=null;return {anchor:undefined,status:sustainedLoss||unresolvedLarge?"fail":"pending",cue:this.cue};}
  if(this.splitSince===null||this.splitLast===null||now-this.splitLast>200||now<this.splitLast)this.splitSince=now;
  this.splitLast=now;
  return {anchor:undefined,status:now-this.splitSince>=300||sustainedLoss||unresolvedLarge?"fail":"pending",cue:this.cue};
 }
}
