import type {Role,SharedPlan} from "./shared-stretch";
export type VerifiedPairDelta={roles:[Role,Role];sourceFrames:[number,number];errorMs:[number,number]};
export type LocalizedPlan={plans:Map<Role,SharedPlan>;changedHops:Map<Role,number[]>;selectedPairs:number;affectedFrames:Map<Role,number>};
/** Experimental, never an automatic planner. A caller must establish the exact
 * bank's source identity and reidentify both isolated acoustic events in the
 * baseline render. A shared trace is only copied into the implicated lanes'
 * Hann windows when relative error exceeds 10 ms. Unrelated lanes and all
 * nonintersecting synthesis windows keep independent choices exactly.
 * Global and local note, attack, coverage gates still apply. */
export function localize(independent:readonly SharedPlan[],common:SharedPlan,events:readonly VerifiedPairDelta[]):LocalizedPlan|null{
 const {inputFrames,outputFrames,ratio,sampleRate,sourceBankId}=common;
 if(!sourceBankId||!Number.isSafeInteger(sampleRate)||sampleRate<8000||sampleRate>192000||!Number.isSafeInteger(inputFrames)||inputFrames<sampleRate*.1||!Number.isFinite(ratio)||ratio<.8||ratio>1.25||outputFrames!==Math.round(inputFrames*ratio))return null;
 const frame=Math.min(8192,Math.max(64,Math.floor(sampleRate*.04)&~1)),hop=frame/2,tol=Math.min(4096,Math.max(8,Math.floor(sampleRate*.02)));
 const expected=Math.abs(ratio-1)<1e-9?0:Math.ceil(outputFrames/hop);
 const valid=(p:SharedPlan)=>p.sourceBankId===sourceBankId&&p.inputFrames===inputFrames&&p.outputFrames===outputFrames&&p.ratio===ratio&&p.sampleRate===sampleRate&&p.choices.length===expected&&p.choices.every((c,i)=>Number.isSafeInteger(c.inputFrame)&&c.outputFrame===i*hop&&c.inputFrame>=0&&(i===0?c.inputFrame===0:Math.abs(c.inputFrame-Math.round(c.outputFrame/ratio))<=tol));
 if(common.guideRole!=="consensus"||!valid(common)||independent.length<2||independent.length>6||new Set(independent.map(p=>p.guideRole)).size!==independent.length||independent.some(p=>p.guideRole==="consensus"||!valid(p)))return null;
 const plans=new Map<Role,SharedPlan>(),marks=new Map<Role,Set<number>>();
 for(const p of independent){plans.set(p.guideRole as Role,{...p,choices:p.choices.map(c=>({...c}))});marks.set(p.guideRole as Role,new Set());}
 let selectedPairs=0;
 for(const e of events){
  const [a,b]=e.roles,[x,y]=e.sourceFrames,[u,v]=e.errorMs;
  if(a===b||!plans.has(a)||!plans.has(b)||!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||x<0||y<0||x>=inputFrames||y>=inputFrames||Math.abs(x-y)>sampleRate*.021||!Number.isFinite(u)||!Number.isFinite(v)||Math.abs(u)>40.1||Math.abs(v)>40.1)return null;
  if(expected===0||Math.abs(u-v)<10)continue;
  // Include actual source-mapped and baseline-reidentified arrivals, plus
  // 5 ms before and 10 ms after. Only windows that can affect this interval.
  const positions=[x*ratio,y*ratio,x*ratio+u*sampleRate/1000,y*ratio+v*sampleRate/1000];
  const lo=Math.floor(Math.min(...positions)-sampleRate*.005),hi=Math.ceil(Math.max(...positions)+sampleRate*.010);
  if(lo<frame||hi>outputFrames-frame||hi-lo>sampleRate*.12)continue;
  const first=Math.max(1,Math.floor((lo-frame)/hop)+1),last=Math.min(expected-1,Math.floor(hi/hop));
  if(first>last)continue;
  for(const r of [a,b])for(let h=first;h<=last;h++)marks.get(r)!.add(h);
  selectedPairs++;
 }
 const changedHops=new Map<Role,number[]>(),affectedFrames=new Map<Role,number>();
 for(const [role,plan] of plans){
  const changed=[...marks.get(role)!].sort((a,b)=>a-b).filter(h=>plan.choices[h]!.inputFrame!==common.choices[h]!.inputFrame);
  let end=-1,count=0;
  for(const h of changed){
   plan.choices[h]={...common.choices[h]!};
   const a=h*hop,b=Math.min(outputFrames,a+frame);count+=Math.max(0,b-Math.max(a,end));end=Math.max(end,b);
  }
  changedHops.set(role,changed);affectedFrames.set(role,count);
 }
 return {plans,changedHops,selectedPairs,affectedFrames};
}
