import type { MashupSegment } from "./mashup";

/** A reversible, local articulation edit. Move the audible pickup onto a
 * measured lead accent, shorten its active span modestly, then recover the
 * original clock before the next phrase. Nothing outside the supplied span
 * is retimed. Caller must measure the chosen source and lead accents;
 * a success is an audition, not an automatic musical verdict. */
export function retimeMeasuredPickup(input: {
  segment: MashupSegment;
  pickupSourceMs: number;
  accentSourceMs: number;
  resumeSourceMs: number;
  pickupTargetMs: number;
  accentTargetMs: number;
  quietLeadInMs: number;
}): MashupSegment | null {
  const {segment:s,pickupSourceMs:start,accentSourceMs:accent,resumeSourceMs:resume,pickupTargetMs:target,accentTargetMs,quietLeadInMs}=input;
  const map=s.localTempoMap;
  if(!map||![start,accent,resume,target,accentTargetMs,quietLeadInMs].every(Number.isFinite)||
    start<=s.vocalsFromMs||accent-start<300||resume-accent<100||resume>=s.vocalsToMs||
    quietLeadInMs<30||quietLeadInMs>start-s.vocalsFromMs+1)return null;
  const pts=map.points;
  const at=(source:number)=>{
    const t=source-s.vocalsFromMs,i=pts.findIndex(p=>p.sourceMs>=t);
    if(i===0)return pts[0]!.outputMs;
    if(i<0)return NaN;
    const a=pts[i-1]!,b=pts[i]!;
    return a.outputMs+(t-a.sourceMs)*(b.outputMs-a.outputMs)/(b.sourceMs-a.sourceMs);
  };
  const a=at(start),b=at(accent),c=at(resume),targetA=target-s.mashupStartMs,targetB=accentTargetMs-s.mashupStartMs;
  const deltaA=targetA-a,deltaB=targetB-b;
  const compression=1-(targetB-targetA)/(b-a);
  if(![a,b,c,compression].every(Number.isFinite)||Math.abs(deltaA)>45||Math.abs(deltaB)>45||
    compression<.005||compression>.05||targetA<=0||targetB<=targetA||c<=targetB)return null;
  const startRel=start-s.vocalsFromMs,accentRel=accent-s.vocalsFromMs,resumeRel=resume-s.vocalsFromMs;
  const anchors=[{sourceMs:0,delta:0},{sourceMs:startRel,delta:deltaA},{sourceMs:accentRel,delta:deltaB},{sourceMs:resumeRel,delta:0}];
  const shift=(t:number)=>{
    if(t>=resumeRel)return 0;
    const i=anchors.findIndex(k=>k.sourceMs>=t);
    if(i<1)return 0;
    const l=anchors[i-1]!,r=anchors[i]!;
    return l.delta+(r.delta-l.delta)*(t-l.sourceMs)/(r.sourceMs-l.sourceMs);
  };
  const times=[...new Set([...pts.map(k=>k.sourceMs),startRel,accentRel,resumeRel])].sort((x,y)=>x-y);
  const points=times.map(t=>({sourceMs:t,outputMs:at(t+s.vocalsFromMs)+shift(t)}));
  if(points.some((k,i)=>!Number.isFinite(k.outputMs)||i>0&&k.outputMs<=points[i-1]!.outputMs))return null;
  const fit={matchedBeats:0,comparedBeats:1,meanErrorMs:0};
  return {...s,localTempoMap:{...map,points,baselineFit:fit,correctedFit:{...fit},entryShiftMs:0},rationale:"Audition: measured pickup accents with bounded compression and original later clock"};
}
