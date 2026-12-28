import {measureDraftLocalClockSupport,type DraftLocalClockSupport} from "./draft-local-clock-support";
import type {SelectedAttack} from "./native-grid-phase";

type Pulse={periodMs:number;phaseMs:number;concentration:number;runnerUp:number};
const wrap=(x:number,p:number)=>((x+p/2)%p+p)%p-p/2;

/** Fit ONLY the first and third quarters of one independently observed
 * acoustic stream. The same tempo family is bounded by the measured source
 * grid, but its phase and local period must come from the actual attacks.
 * The remaining quarters are never involved in candidate selection. */
function trainPulse(events:readonly SelectedAttack[],start:number,end:number,period:number):Pulse|null{
 const width=(end-start)/4;
 const rows=events.filter(e=>Number.isFinite(e.timestampMs)&&e.timestampMs>=start&&e.timestampMs<end&&
  Number.isFinite(e.strength)&&e.strength>=.15&&e.strength<=1&&Number.isFinite(e.confidence)&&e.confidence>=.5&&e.confidence<=1);
 const halves=[0,2].map(q=>rows.filter(e=>e.timestampMs>=start+q*width&&e.timestampMs<start+(q+1)*width));
 if(halves.some(xs=>xs.length<8)||rows.length>12000)return null;
 const train=halves.flat().map(e=>({t:e.timestampMs-start,w:e.strength*e.confidence}));
 const weight=train.reduce((s,e)=>s+e.w,0);
 const candidates:Omit<Pulse,"runnerUp">[]=[];
 // Fixed 0.25ms increments, bounded to the already selected pulse family.
 // No searching arbitrary subdivisions to manufacture agreement.
 for(let p=Math.ceil(period*.94*4)/4;p<=period*1.06;p+=.25){
  let x=0,y=0;for(const e of train){const a=2*Math.PI*e.t/p;x+=e.w*Math.cos(a);y+=e.w*Math.sin(a);}
  candidates.push({periodMs:p,phaseMs:Math.atan2(y,x)*p/(2*Math.PI),concentration:Math.hypot(x,y)/weight});
 }
 candidates.sort((a,b)=>b.concentration-a.concentration||Math.abs(a.periodMs-period)-Math.abs(b.periodMs-period));
 const best=candidates[0];if(!best)return null;
 const runnerUp=candidates.find(c=>Math.abs(c.periodMs/best.periodMs-1)>=.008)?.concentration??0;
 if(best.concentration<.30||best.concentration-runnerUp<.035)return null;
 return {...best,runnerUp};
}

export type IndependentLocalPulseReport={
 status:"verified"|"unverified";
 reason:string;
 seedPeriodMs:number|null;
 raw:Pulse|null;
 drums:Pulse|null;
 rawSupport:DraftLocalClockSupport|null;
 drumSupport:DraftLocalClockSupport|null;
 grid: number[]|null;
};

/** Report-only fallback to discover why a locally asserted grid cannot be
 * established. A low global analysis score is not promoted to confidence.
 * Each raw-mix and separated-drum training fit must independently identify
 * a compatible period and phase, including drift at the far end, before
 * both existing four-quarter acoustic tests can qualify the candidate. */
export function inspectIndependentLocalPulse(input:{grid:readonly number[];rawAttacks:readonly SelectedAttack[];drumAttacks:readonly SelectedAttack[];startMs:number;endMs:number;durationMs:number}):IndependentLocalPulseReport{
 const {grid,rawAttacks,drumAttacks,startMs:start,endMs:end,durationMs}=input;
 const report:IndependentLocalPulseReport={status:"unverified",reason:"Invalid or insufficient local source geometry.",seedPeriodMs:null,raw:null,drums:null,rawSupport:null,drumSupport:null,grid:null};
 if(![start,end,durationMs].every(Number.isFinite)||start<0||end>durationMs||end-start<16000||end-start>45000||
  grid.length<18||grid.some((t,i)=>!Number.isFinite(t)||t<0||t>=durationMs||i>0&&t<=grid[i-1]!))return report;
 const local=grid.filter(t=>t>=start&&t<=end),periods=local.slice(1).map((t,i)=>t-local[i]!).sort((a,b)=>a-b);
 const period=periods[Math.floor(periods.length/2)];
 if(period===undefined||period<250||period>1500||periods.length<15||
  periods.some(t=>t<period*.60||t>period*1.5))return report;
 report.seedPeriodMs=period;
 const r=trainPulse(rawAttacks,start,end,period),d=trainPulse(drumAttacks,start,end,period);
 report.raw=r;report.drums=d;
 if(!r||!d)return {...report,reason:"One or both independent training windows lack a unique repeating pulse."};
 // The fits must identify the same phase at BOTH ends of the interval.
 // Comparing only period averages can disguise divergent source drift.
 const p=(r.periodMs+d.periodMs)/2,cycles=(end-start)/p;
 const atStart=wrap(r.phaseMs-d.phaseMs,p),atEnd=atStart+cycles*(r.periodMs-d.periodMs);
 if(Math.abs(r.periodMs/d.periodMs-1)>.005||Math.abs(atStart)>12||Math.abs(atEnd)>20)
  return {...report,reason:"Independent source and drum pulse estimates disagree in phase or drift."};
 const phase=r.phaseMs-atStart/2;
 const candidate:number[]=[];
 // Explicit bounded measured interval, with one beat of context on each
 // side where source audio exists. This is not a song-wide clock.
 for(let k=Math.floor((-p-phase)/p);start+phase+k*p<=end+p;k++){
  const t=start+phase+k*p;if(t>=0&&t<durationMs)candidate.push(t);
 }
 const rawSupport=measureDraftLocalClockSupport({grid:candidate,attacks:rawAttacks,startMs:start,endMs:end});
 const drumSupport=measureDraftLocalClockSupport({grid:candidate,attacks:drumAttacks,startMs:start,endMs:end});
 report.rawSupport=rawSupport;report.drumSupport=drumSupport;
 if(!rawSupport?.verified||!drumSupport?.verified||Math.abs(rawSupport.phaseOffsetMs-drumSupport.phaseOffsetMs)>10)
  return {...report,reason:"The candidate did not survive both independent held-out acoustic tests."};
 const offset=(rawSupport.phaseOffsetMs+drumSupport.phaseOffsetMs)/2;
 return {...report,status:"verified",reason:"Independent local pulse and phase estimates survived both held-out acoustic tests.",grid:candidate.map(t=>t+offset).filter(t=>t>=start&&t<=end)};
}
