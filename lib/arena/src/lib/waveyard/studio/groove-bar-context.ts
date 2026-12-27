import type { SourceEvent, RhythmicClass } from "../types/musical-events";

export type GrooveBarContext={
 startMs:number;endMs:number;attackCount:number;lastHalfAttackShare:number;
 classCounts:Record<RhythmicClass|"unknown",number>;
 recurringPreviousSimilarity:number|null;recurringNextSimilarity:number|null;
 timingFeel:"straight-eighth-candidate"|"swing-eighth-candidate"|"unverified";
 offbeatFraction:number|null;
 state:"recurring-groove"|"fill-candidate"|"sparse-attacks"|"unverified";
};
type Input={events:readonly SourceEvent[];beatGridMs:readonly number[];beatConfidence:number;
 meter:{beatsPerBar:number;firstDownbeatIndex:number;verified:boolean}};
const median=(a:number[])=>[...a].sort((x,y)=>x-y)[Math.floor(a.length/2)]??0;
const categories=["kick","snare","hat","other","unknown"] as const;
const cosine=(a:number[],b:number[])=>{const den=Math.hypot(...a)*Math.hypot(...b);return den>0?a.reduce((s,x,i)=>s+x*b[i]!,0)/den:null;};
const maxOrNull=(a:(number|null)[])=>{const m=a.filter((x):x is number=>x!==null);return m.length?Math.max(...m):null;};
/** Report-only measured attack context. No quantization, cue moves, or semantic
 * claims: changes in a separated drum stem can also be separation artifacts.
 * The beat grid must have verified meter/downbeat provenance from its caller. */
export function measureGrooveBarContexts(input:Input):GrooveBarContext[] {
 const {events,beatGridMs:g,meter}=input,b=meter.beatsPerBar,first=meter.firstDownbeatIndex;
 if(!meter.verified||!Number.isFinite(input.beatConfidence)||input.beatConfidence<.7||
  !Number.isInteger(b)||b<2||b>12||!Number.isInteger(first)||first<0||first>=b||
  g.length<first+b*3+1||g.some((x,i)=>!Number.isFinite(x)||x<0||i>0&&x<=g[i-1]!))return [];
 const sorted=events.filter(e=>Number.isFinite(e.timestampMs)&&e.timestampMs>=g[first]!&&
  Number.isFinite(e.confidence)&&e.confidence>=.55&&Number.isFinite(e.strength)&&e.strength>=.15)
  .sort((a,b)=>a.timestampMs-b.timestampMs);
 let cursor=0;
 const bars=[] as {row:GrooveBarContext;signature:number[];offbeats:number[]}[];
 for(let at=first;at+b<g.length;at+=b){
  const startMs=g[at]!,endMs=g[at+b]!,signature=new Array(b*4).fill(0) as number[];
  const classCounts:GrooveBarContext["classCounts"]={kick:0,snare:0,hat:0,other:0,unknown:0};
  const offbeats:number[]=[];let late=0,count=0;
  while(cursor<sorted.length&&sorted[cursor]!.timestampMs<startMs)cursor++;
  let bi=0;
  while(cursor<sorted.length&&sorted[cursor]!.timestampMs<endMs){
   const e=sorted[cursor++]!;
   while(bi+1<b&&e.timestampMs>=g[at+bi+1]!)bi++;
   const fraction=(e.timestampMs-g[at+bi]!)/(g[at+bi+1]!-g[at+bi]!);
   const phase=bi+fraction,cell=Math.min(b*4-1,Math.floor(phase*4+.5));
   signature[cell]=Math.max(signature[cell]!,Math.min(1,e.strength));
   const type=categories.includes(e.rhythmicClass??"unknown")?e.rhythmicClass??"unknown":"unknown";
   classCounts[type]++;
   if(phase>=b/2)late++;count++;
   // Only confidently classified hat events support a measured subdivision
   // feel; unidentified offbeats remain context but not a swing assertion.
   if(type==="hat"&&e.confidence>=.7&&fraction>=.38&&fraction<=.78)offbeats.push(fraction);
  }
  const q=median(offbeats),spread=median(offbeats.map(x=>Math.abs(x-q)));
  const feel=offbeats.length>=3&&spread<=.06?(q>=.60&&q<=.72?"swing-eighth-candidate":q>=.45&&q<=.55?"straight-eighth-candidate":"unverified"):"unverified";
  bars.push({signature,offbeats,row:{startMs,endMs,attackCount:count,lastHalfAttackShare:count?late/count:0,classCounts,recurringPreviousSimilarity:null,recurringNextSimilarity:null,timingFeel:feel,offbeatFraction:offbeats.length>=3?q:null,state:"unverified"}});
 }
 // A candidate fill must depart from a demonstrably repeated neighboring
 // groove AND concentrate extra attacks toward its later portion.
 return bars.map(({row,signature},i)=>{
  const before=bars.slice(Math.max(0,i-4),i),after=bars.slice(i+1,i+5);
  const matching=(window:typeof bars)=>maxOrNull(window.map(x=>cosine(signature,x.signature)));
  const prev=matching(before),next=matching(after);
  const peer=before.flatMap(p=>after.map(n=>cosine(p.signature,n.signature)));
  const adjacentRecurring=(maxOrNull(peer)??0)>=.82;
  const baseline=median([...before,...after].map(x=>x.row.attackCount));
  const state:GrooveBarContext["state"]=row.attackCount<3?"sparse-attacks":
   (prev??0)>=.82||(next??0)>=.82?"recurring-groove":
   adjacentRecurring&&prev!==null&&next!==null&&Math.max(prev,next)<.75&&baseline>=4&&row.attackCount>=baseline*1.35&&row.lastHalfAttackShare>=.6?"fill-candidate":"unverified";
  return {...row,recurringPreviousSimilarity:prev,recurringNextSimilarity:next,state};
 });
}

/** For report-only exploration when the bar origin is unknown. Four
 * competing origins remain explicitly hypotheses, even if one repeats more
 * strongly. Caller may inspect them but must not treat them as meter proof. */
export function measureGrooveOriginHypotheses(input:Omit<Input,"meter">&{beatsPerBar:number}){
 const {beatsPerBar,...rest}=input;
 if(!Number.isSafeInteger(beatsPerBar)||beatsPerBar<2||beatsPerBar>12)return [];
 return Array.from({length:beatsPerBar},(_,firstDownbeatIndex)=>({
  meterStatus:"unverified" as const,firstDownbeatIndex,
  evidence:measureGrooveBarContexts({...rest,meter:{beatsPerBar,firstDownbeatIndex,verified:true}})
 }));
}
