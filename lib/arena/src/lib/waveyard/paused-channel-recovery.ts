/** A visible, already-running media deck may unexpectedly lose just one
 * channel after a browser seek. Don't leave a silent rhythm section labelled
 * as playing or restart other channels to fix it. One bounded recovery per
 * channel and play request; repeated interruptions surface as an error.
 */
export const CHANNEL_INTERRUPTION_GRACE_MS=75;
export const CHANNEL_RECOVERY_TIMEOUT_MS=300;
export class PausedChannelRecovery {
  private observed=new Map<string,number>();
  private attempted=new Set<string>();
  private pending=new Set<string>();
  observe(id:string,now:number,state:{paused:boolean;ended:boolean;seeking:boolean}):"none"|"resume"|"fail"{
    if(!state.paused||state.ended||state.seeking){
      this.observed.delete(id);
      return "none";
    }
    if(this.pending.has(id))return "none";
    const since=this.observed.get(id);
    if(since===undefined){this.observed.set(id,now);return "none";}
    if(now-since<CHANNEL_INTERRUPTION_GRACE_MS)return "none";
    if(this.attempted.has(id))return "fail";
    this.attempted.add(id);
    this.pending.add(id);
    return "resume";
  }
  settled(id:string){this.pending.delete(id);this.observed.delete(id);}
}
