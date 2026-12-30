/**
 * In a fresh native bank, a unanimous currentTime report is not proof of
 * the source origin. While Play may wait for decoder promises, establish
 * an upper bound from the requested cue and actual monotonic dispatch time.
 * This detects an impossible report only; it never asserts audible PCM.
 */
// Match the retained authority guard's existing forward-report allowance.
const ORIGIN_TOLERANCE_SECONDS=.15;
const CONFIRMATION_MS=12;
const MAX_OBSERVATION_GAP_MS=200;
const WITNESS_MS=4500; // 4s media start bound plus a short first-render window.
type Lane=Pick<HTMLMediaElement,"currentTime"|"readyState"|"paused"|"seeking"|"ended"|"error">;
type Observation={current:boolean;visible:boolean;running:boolean;unity:boolean;nowMs:number;contextSeconds:number;lanes:readonly Lane[]};

export class NativeStartOriginGuard {
  private firstImpossibleMs:number|null=null;
  private finished=false;
  constructor(private readonly cue:number,private readonly dispatchMs:number,private readonly dispatchContext:number,private readonly required:number) {}
  observe(o:Observation):"wait"|"stop"|"done" {
    if(this.finished)return "done";
    const wall=(o.nowMs-this.dispatchMs)/1000,context=o.contextSeconds-this.dispatchContext;
    if(!o.current||!o.visible||!o.running||!o.unity||![4,6].includes(this.required)
      ||!Number.isFinite(this.cue)||this.cue<0||!Number.isFinite(wall)||!Number.isFinite(context)
      ||wall<0||context<0||wall*1000>WITNESS_MS){this.finished=true;return "done";}
    // Conservative upper bound: even the larger elapsed clock cannot
    // account for a jump. Stay silent on partial/inactive/unknown reports;
    // the existing retained-bank authority guard handles those separately.
    const upper=this.cue+Math.max(wall,context)+ORIGIN_TOLERANCE_SECONDS;
    const impossible=o.lanes.length===this.required&&o.lanes.every(l=>!l.paused&&!l.seeking&&!l.ended&&!l.error
      &&l.readyState>=2&&Number.isFinite(l.currentTime)&&l.currentTime>upper);
    if(!impossible){this.firstImpossibleMs=null;return "wait";}
    if(this.firstImpossibleMs===null||o.nowMs-this.firstImpossibleMs>MAX_OBSERVATION_GAP_MS){this.firstImpossibleMs=o.nowMs;return "wait";}
    if(o.nowMs-this.firstImpossibleMs<CONFIRMATION_MS)return "wait";
    this.finished=true;return "stop";
  }
}
