/** Report-only safety bound for an optional non-destructive pickup/loop edit.
 * Quiet is not synonymous with absent music. Every selected source-coherent
 * role must be both absolutely and relatively quiet, and any independently
 * measured pitch/attack evidence protects a short surrounding interval.
 * No edit or automatic source offset is returned here. */
export type NativeEdgeEvidence={role:string;pcm:Float32Array;protectedMs:readonly number[]};
export type NativeSilentEdge={leadingFrames:number;trailingFrames:number;roles:{role:string;leadingFrames:number;trailingFrames:number;activeDb:number}[]};
const db=(v:number)=>20*Math.log10(Math.max(1e-10,v));
export function measureNativeSilentEdges(input:readonly NativeEdgeEvidence[],sampleRate=44100):NativeSilentEdge|null{
 if(sampleRate!==44100||!input.length||new Set(input.map(x=>x.role)).size!==input.length)return null;
 const frames=input[0]!.pcm.length/2,hop=441,guard=35;
 if(!Number.isSafeInteger(frames)||frames<sampleRate*3||input.some(x=>x.pcm.length!==frames*2||
   x.protectedMs.some(t=>!Number.isFinite(t)||t<0||t>frames/44.1)))return null;
 const roles=[];
 for(const x of input){
  const windows:{start:number;end:number;rms:number;peak:number}[]=[];
  for(let start=0;start<frames;start+=hop){
   const end=Math.min(frames,start+hop);let sum=0,peak=0;
   for(let i=start*2;i<end*2;i++){const v=x.pcm[i]!;if(!Number.isFinite(v))return null;sum+=v*v;peak=Math.max(peak,Math.abs(v));}
   windows.push({start,end,rms:db(Math.sqrt(sum/(2*(end-start)))),peak:db(peak)});
  }
  const sorted=windows.map(w=>w.rms).sort((a,b)=>a-b),activeDb=sorted[Math.floor(sorted.length*.9)]!;
  // A quiet/empty separated lane cannot prove its edges contain no music.
  if(activeDb< -40)return null;
  let leadingFrames=0,trailingFrames=0;
  const quiet=(w:typeof windows[number])=>w.rms<=Math.min(-65,activeDb-42)&&w.peak<=-52&&
   !x.protectedMs.some(t=>t>=w.start/44.1-guard&&t<=w.end/44.1+guard);
  for(const w of windows){if(!quiet(w))break;leadingFrames=w.end;}
  for(let i=windows.length-1;i>=0;i--){const w=windows[i]!;if(!quiet(w))break;trailingFrames=frames-w.start;}
  roles.push({role:x.role,leadingFrames,trailingFrames,activeDb});
 }
 return {leadingFrames:Math.min(...roles.map(r=>r.leadingFrames)),trailingFrames:Math.min(...roles.map(r=>r.trailingFrames)),roles};
}
