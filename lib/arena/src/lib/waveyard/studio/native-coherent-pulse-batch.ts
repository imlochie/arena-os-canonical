import {measureCoherentPulse,pulseWrap,type PulseInput,type PulseQuarter} from "./native-coherent-pulse";
type Result=ReturnType<typeof measureCoherentPulse>;
type Fit=PulseQuarter&{bpm:number};
/**
 * Evaluate independently prepared band envelopes on the same frequency grid.
 * The trigonometric basis is shared, never the evidence, normalization,
 * ranking or thresholds. Each band's floating-point accumulation order and
 * candidate grid are identical to measureCoherentPulse.
 */
export function measureCoherentPulseBatch<K extends string>(inputs:Readonly<Record<K,PulseInput>>):Record<K,Result>{
 const entries=Object.entries(inputs) as [K,PulseInput][];
 const fallback=()=>Object.fromEntries(entries.map(([key,input])=>[key,measureCoherentPulse(input)])) as Record<K,Result>;
 if(entries.length<2)return fallback();
 const {envelope:first,frameMs,coarseBpm:b}=entries[0]![1],n=first.length;
 const valid=({envelope:e,frameMs:f,coarseBpm:c}:PulseInput)=>c===b&&f===frameMs&&e.length===n&&e.every(Number.isFinite);
 if(!Number.isFinite(b)||b<40||b>480||!Number.isFinite(frameMs)||frameMs<=0||frameMs>30||60000/(b*1.02)<8*frameMs||n*frameMs<45000||entries.some(([,e])=>!valid(e)))return fallback();
 const z=entries.map(([,input])=>{const e=input.envelope,m=e.reduce((a,x)=>a+x,0)/n;return e.map(x=>x-m);});
 const scores=z.map(()=>[] as Fit[]),re=new Float64Array(z.length),im=new Float64Array(z.length),total=new Float64Array(z.length);
 const trainEnd=Math.floor(n/2);
 // The sum of magnitudes is independent of candidate BPM.
 for(let j=0;j<z.length;j++)for(let i=0;i<trainEnd;i++)total[j]!+=Math.abs(z[j]![i]!);
 for(let bpm=b*.98;bpm<=b*1.02;bpm+=.01){
  const k=-2*Math.PI*frameMs*bpm/60000;re.fill(0);im.fill(0);
  for(let i=0;i<trainEnd;i++){
   const a=k*i,c=Math.cos(a),s=Math.sin(a);
   for(let j=0;j<z.length;j++){const v=z[j]![i]!;re[j]!+=v*c;im[j]!+=v*s;}
  }
  for(let j=0;j<z.length;j++)scores[j]!.push({bpm,strength:Math.hypot(re[j]!,im[j]!)/(total[j]||1),phaseDegrees:Math.atan2(im[j]!,re[j]!)*180/Math.PI});
 }
 return Object.fromEntries(entries.map(([key],j)=>{
  const q=scores[j]!,values=z[j]!;q.sort((a,b)=>b.strength-a.strength);const best=q[0]!,runner=q.find(x=>Math.abs(x.bpm-best.bpm)>.4);
  const part=(a:number,c:number):PulseQuarter=>{let re=0,im=0,total=0;const k=-2*Math.PI*frameMs*best.bpm/60000;for(let i=a;i<c;i++){const v=values[i]!;re+=v*Math.cos(k*i);im+=v*Math.sin(k*i);total+=Math.abs(v);}return {strength:Math.hypot(re,im)/(total||1),phaseDegrees:Math.atan2(im,re)*180/Math.PI};};
  const quarters=Array.from({length:4},(_,i)=>part(Math.floor(i*n/4),Math.floor((i+1)*n/4)));
  const maxPhase=Math.max(...quarters.map(v=>Math.abs(pulseWrap(v.phaseDegrees-best.phaseDegrees))));
  const stable=quarters.every(x=>x.strength>=.10)&&maxPhase<=35&&best.strength>=.12&&!!runner&&best.strength>=runner.strength*1.35;
  return [key,{bpm:best.bpm,train:best.strength,runner:runner??null,quarters,maxPhaseDegrees:maxPhase,stable}];
 })) as Record<K,Result>;
}

/** Typed convenience for an exact envelope family, with one common seed. */
export function measureCoherentPulseBands<K extends string>(envelopes:Readonly<Record<K,Omit<PulseInput,"coarseBpm">>>,coarseBpm:number):Record<K,Result>{
 return measureCoherentPulseBatch(Object.fromEntries((Object.entries(envelopes) as [K,Omit<PulseInput,"coarseBpm">][]).map(([k,v])=>[k,{...v,coarseBpm}])) as Record<K,PulseInput>);
}
