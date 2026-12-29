import {test} from "node:test";
import assert from "node:assert/strict";
import {RecoveredPcmLaneClock} from "./recovered-pcm-lane-clock";

function fixture(rate=8000,channels=1){
 const frames=rate*10,bytes=new Uint8Array(44+frames*2*channels),v=new DataView(bytes.buffer);
 const ascii=(p:number,s:string)=>{for(let i=0;i<s.length;i++)bytes[p+i]=s.charCodeAt(i);};
 ascii(0,"RIFF");v.setUint32(4,bytes.length-8,true);ascii(8,"WAVEfmt ");v.setUint32(16,16,true);
 v.setUint16(20,1,true);v.setUint16(22,channels,true);v.setUint32(24,rate,true);v.setUint32(28,rate*channels*2,true);
 v.setUint16(32,channels*2,true);v.setUint16(34,16,true);ascii(36,"data");v.setUint32(40,frames*2*channels,true);
 for(let i=0;i<frames;i++)for(let c=0;c<channels;c++)v.setInt16(44+(i*channels+c)*2,(i%30000)*(c?-1:1),true);
 const requests:{start:number;end:number}[]=[];
 const fetcher=async (_url:RequestInfo|URL,init?:RequestInit)=>{
  const m=new Headers(init?.headers).get("Range")?.match(/^bytes=(\d+)-(\d+)$/);assert(m);
  const start=Number(m[1]),end=Number(m[2]);requests.push({start,end});
  assert(end<bytes.length);
  return new Response(bytes.slice(start,end+1),{status:206,headers:{"Content-Range":`bytes ${start}-${end}/${bytes.length}`}});
 };
 return {frames,rate,channels,fetcher:fetcher as typeof fetch,requests};
}
function audioFixture(){
 const scheduled:Array<{at:number;offset:number;buffer:{sampleRate:number;planes:Float32Array[]};stopped:boolean}>=[];
 const ctx={currentTime:5,state:"running",createBuffer(channels:number,count:number,rate:number){
   const planes=Array.from({length:channels},()=>new Float32Array(count));
   return {sampleRate:rate,planes,getChannelData:(i:number)=>planes[i]!};
 },createBufferSource(){
   let scheduledItem:typeof scheduled[number]|undefined;
   const node={buffer:null as any,onended:null as any,connect(){},disconnect(){},
     start(at:number,offset=0){scheduledItem={at,offset,buffer:node.buffer,stopped:false};scheduled.push(scheduledItem);},
     stop(){if(scheduledItem)scheduledItem.stopped=true;}};
   return node;
 }};
 const output={context:ctx};
 return {ctx,output,scheduled,audio:ctx as unknown as AudioContext,node:output as unknown as AudioNode};
}
test("isolated recovery schedules exact source frames against the latest corroborated peer, not the first stale clock",async()=>{
 for(const channels of [1,2]){
  const f=fixture(channels===1?8000:44100,channels),a=audioFixture();let failures=0,ends=0;
  const c=new RecoveredPcmLaneClock(a.audio,a.node,()=>failures++,()=>ends++,f.fetcher);
  try{
   let call=0;
   const origin=await c.start("/fixture",()=>call++===0?1:1.1,10,400);
   assert.equal(origin.frame,Math.round(1.14*f.rate));assert.equal(origin.at,5.04);
   assert.equal(a.scheduled.length,1);const first=a.scheduled[0]!;
   assert.equal(first.buffer.planes.length,channels);
   const offsetFrame=Math.round(first.offset*f.rate);
   assert.equal(first.buffer.planes[0]![offsetFrame],Math.fround(origin.frame%30000/32767));
   if(channels===2)assert.equal(first.buffer.planes[1]![offsetFrame],-(origin.frame%30000)/32768);
   assert.equal(f.requests[0]!.end,43);
   assert(f.requests.every(r=>r.end-r.start+1<=1_048_576));
   // Keep exactly one source clock when extending the window.
   a.ctx.currentTime=origin.at+(2.05-origin.frame/f.rate);
   await new Promise(r=>setTimeout(r,80));
   assert.equal(a.scheduled.length,2);
   const second=a.scheduled[1]!,firstEnd=first.at+first.buffer.planes[0]!.length/f.rate-first.offset;
   assert(Math.abs(second.at-firstEnd)<1e-9);assert.equal(second.offset,0);
   assert.equal(failures,0);assert.equal(ends,0);
  }finally{c.stop();}
  assert(a.scheduled.every(s=>s.stopped));assert(!c.active);
 }
});
test("duration mismatch, missing peer and cancellation cannot schedule PCM",async()=>{
 const f=fixture(),a=audioFixture();
 const c=new RecoveredPcmLaneClock(a.audio,a.node,()=>{},()=>{},f.fetcher);
 await assert.rejects(c.start("/fixture",()=>1,11),/duration differs/);
 assert.equal(a.scheduled.length,0);
 const d=new RecoveredPcmLaneClock(a.audio,a.node,()=>{},()=>{},f.fetcher);
 await assert.rejects(d.start("/fixture",()=>undefined,10),/No corroborated peer/);
 assert.equal(a.scheduled.length,0);
 const never=(()=>new Promise<Response>(()=>{})) as typeof fetch;
 const e=new RecoveredPcmLaneClock(a.audio,a.node,()=>{},()=>{},never);
 const waiting=e.start("/fixture",()=>1,10,300);e.stop();
 await assert.rejects(waiting,/cancelled|superseded/);
 assert.equal(a.scheduled.length,0);
});
