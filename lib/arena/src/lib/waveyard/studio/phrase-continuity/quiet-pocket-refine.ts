/** Conservative waveform evidence, never a claim of semantic silence.
 * Waveyard's planner must choose a phrase placement independently; this module
 * only certifies available quiet room and moves a selected complete phrase
 * without changing its performance, pitch, backing, or arrangement length.
 */
export type QuietGap={startFrame:number;endFrame:number;maxRms:number;maxPeak:number};
export type QuietScreen={sampleRate:number;frameCount:number;windowFrames:number;activeRms:number;rmsLimit:number;peakLimit:number;gaps:QuietGap[]};
const db=(n:number)=>10**(n/20);
const valid=(pcm:Float32Array,sr:number)=>Number.isSafeInteger(sr)&&sr>=8000&&sr<=192000&&pcm.length>=sr*.4&&pcm.length%2===0;
export function screenQuietPockets(pcm:Float32Array,sampleRate:number):QuietScreen|null{
 if(!valid(pcm,sampleRate)) return null;
 const frameCount=pcm.length/2,w=Math.round(sampleRate*.01),n=Math.floor(frameCount/w);
 const rms=new Float64Array(n),peak=new Float64Array(n);
 for(let i=0;i<frameCount;i++)if(!Number.isFinite(pcm[2*i])||!Number.isFinite(pcm[2*i+1]))return null;
 for(let k=0;k<n;k++){
  let l=0,r=0,p=0;
  for(let i=k*w;i<(k+1)*w;i++){const a=pcm[2*i]!,b=pcm[2*i+1]!;l+=a*a;r+=b*b;p=Math.max(p,Math.abs(a),Math.abs(b));}
  rms[k]=Math.sqrt(Math.max(l,r)/w);peak[k]=p;
 }
 const sorted=Array.from(rms).sort((a,b)=>a-b),activeRms=sorted[Math.floor(.9*(n-1))]!;
 const rmsLimit=Math.min(db(-45),activeRms*db(-28)),peakLimit=Math.min(db(-32),activeRms*db(-16));
 const gaps:QuietGap[]=[];
 if(activeRms<db(-40))return {sampleRate,frameCount,windowFrames:w,activeRms,rmsLimit,peakLimit,gaps};
 const minFrames=Math.ceil(sampleRate*.18),guard=Math.ceil(sampleRate*.03);
 let k=0;
 while(k<n){
  if(rms[k]!>rmsLimit||peak[k]!>peakLimit){k++;continue;}
  const a=k;let maxRms=0,maxPeak=0;
  while(k<n&&rms[k]!<=rmsLimit&&peak[k]!<=peakLimit){maxRms=Math.max(maxRms,rms[k]!);maxPeak=Math.max(maxPeak,peak[k]!);k++;}
  // Not an intro/outro, leave 30ms of quiet signal untouched at each edge.
  // Partial final window and incomplete edge are never considered safe.
  if(a>0&&k<n&&(k-a)*w>=minFrames)gaps.push({startFrame:a*w+guard,endFrame:k*w-guard,maxRms,maxPeak});
 }
 return {sampleRate,frameCount,windowFrames:w,activeRms,rmsLimit,peakLimit,gaps};
}
export type RefineResult={status:"accepted";pcm:Float32Array;shiftFrames:number;sourcePhrase:{startFrame:number;endFrame:number};targetPhrase:{startFrame:number;endFrame:number};quietGaps:readonly [QuietGap,QuietGap];sourceClockUnchangedOutside:{startFrame:number;endFrame:number}}|{status:"abstain";reason:string};
function fillResizedGap(out:Float32Array,targetStart:number,targetLength:number,pcm:Float32Array,sourceStart:number,sourceLength:number){
 // Only certified low-energy material is resampled. Endpoints remain exact,
 // and the protected middle phrase is copied, not stretched or resampled.
 for(let i=0;i<targetLength;i++){
  const pos=i*(sourceLength-1)/(targetLength-1),lo=Math.floor(pos),hi=Math.min(sourceLength-1,lo+1),f=pos-lo;
  for(let c=0;c<2;c++)out[2*(targetStart+i)+c]=pcm[2*(sourceStart+lo)+c]!*(1-f)+pcm[2*(sourceStart+hi)+c]!*f;
 }
}
export function refineQuietPocket(input:{pcm:Float32Array;sampleRate:number;leftGapStartFrame:number;rightGapStartFrame:number;shiftFrames:number;placementEvidence:string}):RefineResult{
 const fail=(reason:string):RefineResult=>({status:"abstain",reason});
 const {pcm,sampleRate,shiftFrames}=input;
 if(!input.placementEvidence.trim()||!Number.isSafeInteger(shiftFrames)||Math.abs(shiftFrames)>sampleRate*.08)return fail("unverified or excessive requested phrase placement");
 const screen=screenQuietPockets(pcm,sampleRate);if(!screen)return fail("invalid source waveform");
 const left=screen.gaps.find(g=>g.startFrame===input.leftGapStartFrame),right=screen.gaps.find(g=>g.startFrame===input.rightGapStartFrame);
 if(!left||!right||left.endFrame>=right.startFrame)return fail("no certified quiet room on both sides");
 if(screen.gaps.some(g=>g.startFrame>left.startFrame&&g.startFrame<right.startFrame))return fail("select one contiguous protected phrase between adjacent quiet pockets");
 const l=left.endFrame-left.startFrame,r=right.endFrame-right.startFrame,lp=l+shiftFrames,rp=r-shiftFrames;
 const minimum=Math.ceil(sampleRate*.12);
 if(lp<minimum||rp<minimum||l/lp<.8||l/lp>1.25||r/rp<.8||r/rp>1.25)return fail("placement would take away breathing room or over-stretch quiet material");
 const phrase={startFrame:left.endFrame,endFrame:right.startFrame};
 if(phrase.endFrame-phrase.startFrame<sampleRate*.15||phrase.endFrame-phrase.startFrame>sampleRate*20)return fail("protected phrase outside 150ms–20s refinement scope");
 const out=new Float32Array(pcm);
 if(shiftFrames!==0){
  fillResizedGap(out,left.startFrame,lp,pcm,left.startFrame,l);
  out.set(pcm.subarray(2*phrase.startFrame,2*phrase.endFrame),2*(phrase.startFrame+shiftFrames));
  fillResizedGap(out,right.startFrame+shiftFrames,rp,pcm,right.startFrame,r);
 }
 return {status:"accepted",pcm:out,shiftFrames,sourcePhrase:phrase,targetPhrase:{startFrame:phrase.startFrame+shiftFrames,endFrame:phrase.endFrame+shiftFrames},quietGaps:[left,right],sourceClockUnchangedOutside:{startFrame:left.startFrame,endFrame:right.endFrame}};
}
