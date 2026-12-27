import {createHash} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {inspectTimeStretchChoices,type TimeStretchChoice} from "../lib/arena/src/lib/waveyard/elastic.ts";
import {decodeWav16} from "../lib/arena/src/lib/waveyard/mixer/synth.ts";

type Lane={role:string;choices:readonly TimeStretchChoice[];active:readonly boolean[]};
const hash=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
const sr=44100;
const q=(v:number[],p:number)=>v.length?v[Math.floor((v.length-1)*p)]!:null;
export function compareStretchChoices(a:Lane,b:Lane){
 if(a.role===b.role||a.choices.length!==b.choices.length||a.active.length!==a.choices.length||b.active.length!==b.choices.length)
  throw Error("Distinct lanes with matching output clocks are required.");
 const diffs:{outputFrame:number;absoluteMs:number}[]=[];
 for(const [i,x] of a.choices.entries()){
  const y=b.choices[i]!;
  if(!Number.isSafeInteger(x.outputFrame)||!Number.isSafeInteger(x.inputFrame)||!Number.isSafeInteger(y.inputFrame)||
   x.inputFrame<0||y.inputFrame<0||x.outputFrame!==y.outputFrame||x.outputFrame<0||
   i>0&&x.outputFrame<=a.choices[i-1]!.outputFrame)throw Error("Inconsistent overlap clock.");
  if(a.active[i]&&b.active[i])diffs.push({outputFrame:x.outputFrame,absoluteMs:Math.abs(x.inputFrame-y.inputFrame)*1000/sr});
 }
 const summarize=(d:typeof diffs)=>{
  const vals=d.map(x=>x.absoluteMs).sort((a,b)=>a-b);
  return {jointlyActiveWindows:vals.length,medianMs:q(vals,.5),p90Ms:q(vals,.9),p95Ms:q(vals,.95),maxMs:vals.at(-1)??null,
   over20MsShare:vals.length?vals.filter(x=>x>20).length/vals.length:null};
 };
 const end=a.choices.at(-1)?.outputFrame??0;
 return {roles:[a.role,b.role],...summarize(diffs),first:summarize(diffs.filter(x=>x.outputFrame<=end/2)),
  second:summarize(diffs.filter(x=>x.outputFrame>end/2)),worst:[...diffs].sort((a,b)=>b.absoluteMs-a.absoluteMs).slice(0,8)};
}
export function measuredLane(role:string,pcm:Float32Array,ratio:number):Lane{
 const {choices}=inspectTimeStretchChoices(pcm,ratio,sr);
 // Ignore mutually inactive windows. This simple absolute power gate is
 // evidence of source activity only; not a note, kick or onset detector.
 const active=choices.map(({outputFrame})=>{
  let sum=0,n=0;
  const start=Math.max(0,Math.round(outputFrame/ratio)),end=Math.min(pcm.length/2,start+1764);
  for(let i=start;i<end;i+=16){sum+=pcm[2*i]!**2+pcm[2*i+1]!**2;n+=2;}
  return n>0&&sum/n>1e-5;
 });
 return {role,choices,active};
}
export function verifyAndAuditBank(bank:string,manifestPath:string,ratio:number){
 if(!Number.isFinite(ratio)||ratio<.75||ratio>1.33||Math.abs(ratio-1)<1e-9)throw Error("Give a non-unity bounded native duration ratio.");
 const m=JSON.parse(readFileSync(manifestPath,"utf8"));
 const roles=["vocals","drums","bass","other"];
 if(!Array.isArray(m.roles)||m.roles.length!==4||roles.some(r=>!m.roles.includes(r))||
   m.input?.processedStartSeconds!==0||m.input?.durationSeconds!==m.input?.processedDurationSeconds||
   !Number.isSafeInteger(m.outputFrameCount)||m.outputFrameCount<=0||m.outputFrameCount>sr*900)
  throw Error("Require a complete four-role source manifest.");
 const sourceBytes=readFileSync(resolve(bank,"source.wav"));
 const source=decodeWav16(sourceBytes);
 if(hash(sourceBytes)!==m.input.sha256||!source||source.channels!==2||source.sampleRate!==sr||source.frames!==m.outputFrameCount)
  throw Error("Source bytes/clock do not match manifest.");
 // Verify all four exact stems, even ones not used in this particular audit.
 for(const role of roles){
  const bytes=readFileSync(resolve(bank,role+"-estimate.wav")),decoded=decodeWav16(bytes);
  if(hash(bytes)!==m.outputSha256?.[role]||!decoded||decoded.channels!==2||decoded.sampleRate!==sr||decoded.frames!==source.frames)
   throw Error("Stem bytes/clock do not match: "+role);
 }
 const lanes=["drums","bass","other"].map(role=>{
  const pcm=decodeWav16(readFileSync(resolve(bank,role+"-estimate.wav")))!.samples;
  return measuredLane(role,pcm,ratio);
 });
 return {sourceSha256:m.input.sha256,sourceFrames:source.frames,stemSha256:m.outputSha256,ratio,
  meaning:"Independent WSOLA source-window choice disagreement only; not an audible attack or pitch error measurement.",
  pairs:[compareStretchChoices(lanes[0]!,lanes[1]!),compareStretchChoices(lanes[0]!,lanes[2]!),compareStretchChoices(lanes[1]!,lanes[2]!)]};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [bank,manifest,ratio,out]=process.argv.slice(2);
 if(!bank||!manifest||!ratio||!out)throw Error("Usage: waveyard-stretch-coherence.ts BANK MANIFEST DURATION_RATIO NEW_REPORT.json");
 const report=verifyAndAuditBank(bank,manifest,Number(ratio));
 writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx"});
 console.log(JSON.stringify(report.pairs.map(({roles,jointlyActiveWindows,p95Ms,maxMs,over20MsShare})=>({roles,jointlyActiveWindows,p95Ms,maxMs,over20MsShare}))));
}
