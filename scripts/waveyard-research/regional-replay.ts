import type {SharedPlan,SourceRole} from "./shared-stretch";
/** Replay the exact absolute frame range using the same Float32 accumulation,
 * Hann window and normalization order as replaySharedUniformStretch.
 * This is a diagnostic, not a novel synthesis algorithm. Input must be
 * validated and immutable; only the contributing source samples are read. */
export function replayRegion(lane:SourceRole,p:SharedPlan,start:number,end:number):Float32Array|null{
 const {sampleRate:sr,inputFrames,outputFrames,ratio,choices,sourceBankId}=p;
 if(lane.bankId!==sourceBankId||!Number.isSafeInteger(inputFrames)||lane.pcm.length!==inputFrames*2||!Number.isSafeInteger(sr)||sr<8000||sr>192000||!Number.isFinite(ratio)||ratio<.8||ratio>1.25||outputFrames!==Math.round(inputFrames*ratio)||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>outputFrames||end<=start)return null;
 if(Math.abs(ratio-1)<1e-9){const x=lane.pcm.slice(start*2,end*2);return choices.length===0&&x.every(Number.isFinite)?x:null;}
 const frame=Math.min(8192,Math.max(64,Math.floor(sr*.04)&~1)),hop=frame/2,tol=Math.min(4096,Math.max(8,Math.floor(sr*.02)));
 if(choices.length!==Math.ceil(outputFrames/hop)||choices.some((c,i)=>!Number.isSafeInteger(c.inputFrame)||c.outputFrame!==i*hop||c.inputFrame<0||(i===0?c.inputFrame!==0:Math.abs(c.inputFrame-Math.round(c.outputFrame/ratio))>tol)))return null;
 const window=Float32Array.from({length:frame},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/frame));
 const n=end-start,out=new Float32Array(n*2),sum=new Float32Array(n);
 for(let h=Math.max(0,Math.floor((start-frame)/hop)+1);h<=Math.min(choices.length-1,Math.floor((end-1)/hop));h++){
  const c=choices[h]!;
  for(let i=Math.max(0,start-c.outputFrame);i<Math.min(frame,end-c.outputFrame);i++){
   const w=window[i]!,src=c.inputFrame+i,dst=c.outputFrame+i-start;
   if(src<inputFrames){const l=lane.pcm[src*2]!,r=lane.pcm[src*2+1]!;if(!Number.isFinite(l)||!Number.isFinite(r))return null;out[dst*2]+=l*w;out[dst*2+1]+=r*w;}sum[dst]+=w;
  }
 }
 for(let i=0;i<n;i++){const w=sum[i]!,norm=w>1e-3?1/w:0;out[2*i]*=norm;out[2*i+1]*=norm;}
 return out;
}
