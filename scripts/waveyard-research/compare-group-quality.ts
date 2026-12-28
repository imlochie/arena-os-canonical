export type Level={activeWindows:number;p90AbsDb:number|null;lostOver3dB:number;over3dB:number};
export type Tonal={tonalSourceWindows:number;p10SpectralCosine:number|null;stronglyChangedWindows:number};
export type Attacks={attempted:number;matched:number;p90AbsMs:number|null;over20ms:number};
export type RoleEvidence={role:string;metrics:Level;tonal:Tonal|null;attacks:Attacks};
export function compareGroupQuality(independent:readonly RoleEvidence[],shared:readonly RoleEvidence[]):{eligibleForListeningTrial:boolean;reasons:string[]}{
 const reasons:string[]=[];
 const valid=(n:number|null):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0;
 if(independent.length!==shared.length||new Set(independent.map(x=>x.role)).size!==independent.length||new Set(shared.map(x=>x.role)).size!==shared.length||!independent.some(x=>x.role==="bass")||!independent.some(x=>x.role==="drums"))return {eligibleForListeningTrial:false,reasons:["role evidence incomplete"]};
 for(const base of independent){
  const c=shared.find(x=>x.role===base.role);
  if(!c){reasons.push(base.role+": missing lane");continue;}
  const b=base.metrics,s=c.metrics,a=base.attacks,t=c.attacks;
  if(b.activeWindows<20||s.activeWindows!==b.activeWindows||!valid(b.p90AbsDb)||!valid(s.p90AbsDb)){reasons.push(base.role+": insufficient level evidence");}
  else if(s.p90AbsDb>b.p90AbsDb+.5||s.lostOver3dB>b.lostOver3dB+1||s.over3dB>b.over3dB+1)reasons.push(base.role+": active-level regression");
  if(base.role==="bass"){
    const x=base.tonal,y=c.tonal;
    if(!x||!y||x.tonalSourceWindows<10||x.tonalSourceWindows!==y.tonalSourceWindows||!valid(x.p10SpectralCosine)||!valid(y.p10SpectralCosine))reasons.push("bass: inadequate sustained-note evidence");
    else if(y.p10SpectralCosine<x.p10SpectralCosine-.02||y.stronglyChangedWindows>x.stronglyChangedWindows+1)reasons.push("bass: tonal regression");
  }
  // Insufficient attack evidence on any active role is a reason to hold
  // this candidate for more analysis, not to label weak output a pass.
  if(a.attempted!==t.attempted||a.attempted<20||a.matched<10||t.matched<10||!valid(a.p90AbsMs)||!valid(t.p90AbsMs))reasons.push(base.role+": inadequate attack evidence");
  else if(t.matched<a.matched*.9||t.p90AbsMs>a.p90AbsMs+5.1||t.over20ms/t.matched>a.over20ms/a.matched+.05)reasons.push(base.role+": attack coverage/timing regression");
 }
 return {eligibleForListeningTrial:reasons.length===0,reasons};
}
