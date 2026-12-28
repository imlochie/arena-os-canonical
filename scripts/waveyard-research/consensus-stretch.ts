import type {SharedPlan,SourceRole} from "./shared-stretch";
/** Multi-lane coherent search. Keep the strongest bass continuation, then
 * choose a common nearby phase that supports the other active lanes. On
 * transient-bearing drum windows preserve nominal placement where feasible.
 * Independent per-lane quality verification is mandatory before adoption. */
export function consensusPlan(lanes:readonly SourceRole[],ratio:number,sampleRate:number):{plan:SharedPlan;conflictedTransients:number;activeBassHops:number}|null{
 const bass=lanes.find(l=>l.role==="bass"),drum=lanes.find(l=>l.role==="drums");
 const bank=lanes[0]?.bankId,frames=lanes[0]?.pcm.length/2;
 if(!bank||!bass||!drum||new Set(lanes.map(x=>x.role)).size!==lanes.length||lanes.length<3||lanes.length>6||!Number.isSafeInteger(sampleRate)||sampleRate<8000||sampleRate>192000||!Number.isSafeInteger(frames)||frames<sampleRate*.1||!Number.isFinite(ratio)||ratio<.8||ratio>1.25||lanes.some(l=>l.bankId!==bank||l.pcm.length!==frames*2||!l.pcm.every(Number.isFinite)))return null;
 const outputFrames=Math.round(frames*ratio),choices:{inputFrame:number;outputFrame:number}[]=[];
 const plan:SharedPlan={sourceBankId:bank,guideRole:"consensus",sampleRate,inputFrames:frames,outputFrames,ratio,choices};
 if(Math.abs(ratio-1)<1e-9)return {plan,conflictedTransients:0,activeBassHops:0};
 const frame=Math.min(8192,Math.max(64,Math.floor(sampleRate*.04)&~1)),hop=frame/2,tol=Math.min(4096,Math.max(8,Math.floor(sampleRate*.02)));
 const coarse=16,stride=12,near=Math.round(sampleRate*.006),bassIndex=lanes.indexOf(bass),drumIndex=lanes.indexOf(drum);
 let prev=0,conflictedTransients=0,activeBassHops=0;
 const at=(l:SourceRole,i:number,c:number)=>i>=0&&i<frames?l.pcm[2*i+c]!:0;
 for(let outPos=0;outPos<outputFrames;outPos+=hop){
  if(outPos===0){choices.push({outputFrame:0,inputFrame:0});continue;}
  const nominal=Math.round(outPos/ratio),lo=Math.max(0,nominal-tol),hi=nominal+tol,natural=prev+hop;
  const active=lanes.map(l=>{let e=0,n=0;for(let j=0;j<hop;j+=stride){const a=at(l,natural+j,0),b=at(l,natural+j,1);e+=a*a+b*b;n+=2;}return e/n>1e-5;});
  const activeBass=active[bassIndex];if(activeBass)activeBassHops++;
  let peak=0,energy=0,samples=0;
  for(let j=0;j<frame;j+=2){const l=at(drum,nominal+j,0),r=at(drum,nominal+j,1);peak=Math.max(peak,Math.abs(l),Math.abs(r));energy+=l*l+r*r;samples+=2;}
  const transient=peak>.001&&peak*peak>12*energy/samples;
  function score(p:number,step:number){
   const scores=lanes.map((l,i)=>{
    if(!active[i])return null;
    let aa=0,bb=0,ab=0,n=0;
    for(let j=0;j<hop;j+=step){const x=at(l,natural+j,0),y=at(l,natural+j,1),u=at(l,p+j,0),v=at(l,p+j,1);aa+=x*x+y*y;bb+=u*u+v*v;ab+=x*u+y*v;n+=2;}
    return bb/n<=1e-7||aa<=1e-10?-1:ab/Math.sqrt(aa*bb);
   });
   const current=scores.filter((x):x is number=>x!==null);
   const overall=current.length?current.reduce((a,b)=>a+b,0)/current.length:0;
   return {p,bass:scores[bassIndex]??0,overall,near:Math.abs(p-nominal)<=near};
  }
  const coarseP=new Set<number>([Math.max(lo,Math.min(hi,nominal)),Math.max(lo,Math.min(hi,natural))]);for(let p=lo;p<=hi;p+=coarse)coarseP.add(p);
  const coarseScores=[...coarseP].map(p=>score(p,stride));
  const maxBass=Math.max(...coarseScores.map(q=>q.bass));
  let eligible=coarseScores.filter(q=>!activeBass||q.bass>=maxBass-.025);
  if(transient){
   const close=eligible.filter(q=>q.near);
   if(close.length)eligible=close;
   else conflictedTransients++;
  }
  const rank=(q:{p:number;overall:number})=>q.overall-.025*((q.p-nominal)/tol)**2;
  eligible.sort((a,b)=>rank(b)-rank(a));
  const best=eligible[0]!;
  const refine=[];
  for(let p=Math.max(lo,best.p-coarse);p<=Math.min(hi,best.p+coarse);p++){
   if(transient&&best.near&&Math.abs(p-nominal)>near)continue;
   refine.push(score(p,4));
  }
  const fineMax=Math.max(...refine.map(q=>q.bass));
  const selected=refine.filter(q=>!activeBass||q.bass>=fineMax-.025).sort((a,b)=>rank(b)-rank(a))[0]??best;
  prev=selected.p;choices.push({outputFrame:outPos,inputFrame:prev});
 }
 return {plan,conflictedTransients,activeBassHops};
}
