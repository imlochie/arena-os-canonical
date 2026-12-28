import type {FitResult} from "./phrase-clock-fit";
export type FramePoint={outputFrame:number;inputFrame:number};
export type PreparedMap={sourceStartFrame:number;sourceEndFrame:number;targetStartFrame:number;targetEndFrame:number;ratio:number;points:FramePoint[]};
/** Round absolute boundaries, not individual durations. A one-frame gap or
 * overlap cannot accumulate across many protected phrases. The original PCM
 * slice is contiguous and no input range is skipped. */
export function compilePhraseRenderMap(fit:FitResult,sampleRate:number,sourceFrames:number):PreparedMap|null{
 if(fit.status!=="accepted"||!Number.isSafeInteger(sampleRate)||sampleRate<=0||!Number.isSafeInteger(sourceFrames)||sourceFrames<=0||!fit.segments.length)return null;
 const first=fit.segments[0]!,last=fit.segments.at(-1)!;
 const frame=(ms:number)=>Math.round(ms*sampleRate/1000);
 const srcStart=frame(first.sourceStartMs),srcEnd=frame(last.sourceEndMs),dstStart=frame(first.targetStartMs),dstEnd=frame(last.targetEndMs);
 if(![srcStart,srcEnd,dstStart,dstEnd].every(Number.isSafeInteger)||srcStart<0||srcEnd>sourceFrames||srcEnd<=srcStart||dstStart<0||dstEnd<=dstStart)return null;
 const points=[{inputFrame:0,outputFrame:0}];
 for(let i=0;i<fit.segments.length;i++){
  const s=fit.segments[i]!;
  if(!Number.isFinite(s.sourceRate)||s.sourceRate<=0||s.sourceEndMs<=s.sourceStartMs||s.targetEndMs<=s.targetStartMs||
   (i>0&&(s.sourceStartMs!==fit.segments[i-1]!.sourceEndMs||Math.abs(s.targetStartMs-fit.segments[i-1]!.targetEndMs)>1e-6)))return null;
  const a=points.at(-1)!,b={inputFrame:frame(s.sourceEndMs)-srcStart,outputFrame:frame(s.targetEndMs)-dstStart};
  if(!Number.isSafeInteger(b.inputFrame)||!Number.isSafeInteger(b.outputFrame)||b.inputFrame<=a.inputFrame||b.outputFrame<=a.outputFrame)return null;
  const rate=(b.inputFrame-a.inputFrame)/(b.outputFrame-a.outputFrame);
  // Frame rounding is the only permitted change from planned source rate.
  if(Math.abs(rate-s.sourceRate)>2/(b.outputFrame-a.outputFrame)||rate<.79||rate>1.26)return null;
  points.push(b);
 }
 const ratio=(dstEnd-dstStart)/(srcEnd-srcStart);
 if(points.at(-1)!.inputFrame!==srcEnd-srcStart||points.at(-1)!.outputFrame!==dstEnd-dstStart||Math.round((srcEnd-srcStart)*ratio)!==dstEnd-dstStart)return null;
 return {sourceStartFrame:srcStart,sourceEndFrame:srcEnd,targetStartFrame:dstStart,targetEndFrame:dstEnd,ratio,points};
}
