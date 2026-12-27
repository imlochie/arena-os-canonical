/**
 * Detect whether the donor/lead phase discrepancy follows the repeated
 * backing's local musical sections rather than a single global delay.
 * A diagnostic only: repeated backing is not independent corroboration
 * of a new vocal placement. Never quantize attacks or move audio here.
 */
export type PocketPhaseWindow={
 pass:number;localStartMs:number;durationMs:number;
 activeVocalAttacks:number;leadStrength:number;donorStrength:number;deltaMs:number;
};
const finite=(x:number)=>Number.isFinite(x);
const median=(x:number[])=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)]!;
const q90=(x:number[])=>[...x].sort((a,b)=>a-b)[Math.min(x.length-1,Math.floor(x.length*.9))]!;
export function diagnoseRepeatedPocketContour(input:{periodMs:number;windows:readonly PocketPhaseWindow[]}){
 const {periodMs,windows}=input;
 if(!finite(periodMs)||periodMs<250||periodMs>1000||windows.length<10||windows.length>2000||
 windows.some(w=>!Number.isSafeInteger(w.pass)||w.pass<0||!finite(w.localStartMs)||w.localStartMs<0||
 !finite(w.durationMs)||w.durationMs<4000||!Number.isSafeInteger(w.activeVocalAttacks)||w.activeVocalAttacks<0||
 ![w.leadStrength,w.donorStrength].every(x=>finite(x)&&x>=0&&x<=1)||!finite(w.deltaMs)||Math.abs(w.deltaMs)>periodMs/2))return null;
 const passes=[...new Set(windows.map(w=>w.pass))].sort((a,b)=>a-b);
 if(passes.length!==2||passes[0]!==0||passes[1]!==1)return null;
 const series=passes.map(pass=>windows.filter(w=>w.pass===pass).sort((a,b)=>a.localStartMs-b.localStartMs));
 if(series.some(s=>s.some((w,i)=>i>0&&w.localStartMs<s[i-1]!.localStartMs+s[i-1]!.durationMs-1e-6)))return null;
 const usable=(w:PocketPhaseWindow)=>w.activeVocalAttacks>=8&&w.leadStrength>=.08&&w.donorStrength>=.08&&Math.abs(w.deltaMs)<periodMs*.35;
 const pairs=series[1]!.flatMap(repeat=>{
  const first=series[0]!.find(w=>Math.abs(w.localStartMs-repeat.localStartMs)<1&&Math.abs(w.durationMs-repeat.durationMs)<1);
  return first&&usable(first)&&usable(repeat)?[{localStartMs:first.localStartMs,durationMs:first.durationMs,firstDeltaMs:first.deltaMs,repeatDeltaMs:repeat.deltaMs}]:[];
 });
 if(pairs.length<5||pairs.length<series[1]!.length*.8)return null;
 // First pass alone supplies the flat baseline and the local contour.
 // Test the observed later donor against it without optimizing the offset.
 const first=pairs.map(p=>p.firstDeltaMs),later=pairs.map(p=>p.repeatDeltaMs);
 const flat=median(first),range=Math.max(...first)-Math.min(...first);
 if(range<50||range>periodMs*.45)return null;
 const residual=pairs.map(p=>Math.abs(p.repeatDeltaMs-p.firstDeltaMs)),flatResidual=later.map(x=>Math.abs(x-flat));
 const heldOutContourP90Ms=q90(residual),heldOutFlatP90Ms=q90(flatResidual);
 if(heldOutContourP90Ms>25||heldOutFlatP90Ms-heldOutContourP90Ms<20)return null;
 // A steady one-sided shift may still be suitable in another case. Here
 // the repeat supports materially different local offsets, not one shift.
 if(!first.some(x=>x< -10)||!first.some(x=>x>10)||!later.some(x=>x< -10)||!later.some(x=>x>10))return null;
 return {kind:"repeated-backing-pocket-variation" as const,decision:"do-not-infer-global-vocal-shift" as const,
  matchedWindows:pairs.length,coverage:pairs.length/series[1]!.length,firstPassRangeMs:range,
  heldOutContourP90Ms,heldOutFlatP90Ms,flatTrainingDeltaMs:flat,pairs};
}
