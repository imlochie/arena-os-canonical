import {inspectTimeStretchChoices,type TimeStretchChoice} from "../../lib/arena/src/lib/waveyard/elastic";
export type Role="drums"|"bass"|"other"|"guitar"|"piano"|"vocals";
export type SharedPlan={sampleRate:number;inputFrames:number;outputFrames:number;ratio:number;sourceBankId:string;guideRole:Role|"consensus";choices:TimeStretchChoice[]};
export type SourceRole={role:Role;bankId:string;pcm:Float32Array};
function geometry(sr:number){const frame=Math.min(8192,Math.max(64,Math.floor(sr*.04)&~1));return {frame,hop:frame/2,tol:Math.min(4096,Math.max(8,Math.floor(sr*.02)))};}
function finite(x:Float32Array){return x.every(Number.isFinite);}
export function planSharedUniformStretch(lanes:readonly SourceRole[],guideRole:Role,ratio:number,sampleRate:number):SharedPlan|null{
 if(!Number.isSafeInteger(sampleRate)||sampleRate<8000||sampleRate>192000||!Number.isFinite(ratio)||ratio<.8||ratio>1.25||lanes.length<2||lanes.length>6||new Set(lanes.map(s=>s.role)).size!==lanes.length)return null;
 const sourceBankId=lanes[0]?.bankId,frames=lanes[0]?.pcm.length/2;
 if(!sourceBankId||!Number.isSafeInteger(frames)||frames<sampleRate*.1||lanes.some(s=>s.bankId!==sourceBankId||s.pcm.length!==frames*2||!finite(s.pcm)))return null;
 const guide=lanes.find(x=>x.role===guideRole);if(!guide)return null;
 // No semantic inference from a zero or almost silent guide.
 let energy=0;for(const v of guide.pcm)energy+=v*v;
 if(energy/guide.pcm.length<1e-8)return null;
 const choices=Math.abs(ratio-1)<1e-9?[]:inspectTimeStretchChoices(guide.pcm,ratio,sampleRate).choices;
 return {sampleRate,inputFrames:frames,outputFrames:Math.round(frames*ratio),ratio,sourceBankId,guideRole,choices};
}
/** Exact same Hann overlap/normalization as retained elastic.ts. Replaying one
 * guide's segment choices for each untouched lane keeps all channels and lanes
 * on the identical source samples at every output weight. It does NOT promise
 * that the chosen guide is musically suitable for other roles. Quality gate
 * must examine each role separately before applying. */
export function replaySharedUniformStretch(lane:SourceRole,plan:SharedPlan):Float32Array|null{
 const {sampleRate,inputFrames,outputFrames,ratio,choices,sourceBankId}=plan;
 if(lane.bankId!==sourceBankId||lane.pcm.length!==inputFrames*2||!finite(lane.pcm)||!Number.isSafeInteger(sampleRate)||sampleRate<8000||sampleRate>192000||!Number.isFinite(ratio)||ratio<.8||ratio>1.25||outputFrames!==Math.round(inputFrames*ratio))return null;
 if(Math.abs(ratio-1)<1e-9)return choices.length===0?Float32Array.from(lane.pcm):null;
 const {frame,hop,tol}=geometry(sampleRate);
 if(choices.length!==Math.ceil(outputFrames/hop)||choices.some((p,k)=>!Number.isSafeInteger(p.inputFrame)||p.outputFrame!==k*hop||p.inputFrame<0||(k===0?p.inputFrame!==0:Math.abs(p.inputFrame-Math.round(p.outputFrame/ratio))>tol)))return null;
 const window=new Float32Array(frame);
 for(let i=0;i<frame;i++)window[i]=.5-.5*Math.cos(2*Math.PI*i/frame);
 const out=new Float32Array(outputFrames*2),wsum=new Float32Array(outputFrames);
 for(const c of choices){
  const n=Math.min(frame,outputFrames-c.outputFrame);
  for(let i=0;i<n;i++){
   const w=window[i]!,src=c.inputFrame+i,dst=c.outputFrame+i;
   if(src<inputFrames){out[dst*2]+=lane.pcm[src*2]!*w;out[dst*2+1]+=lane.pcm[src*2+1]!*w;}
   wsum[dst]+=w;
  }
 }
 for(let i=0;i<outputFrames;i++){
  const w=wsum[i]!,norm=w>1e-3?1/w:0;
  out[i*2]*=norm;out[i*2+1]*=norm;
 }
 return out;
}
