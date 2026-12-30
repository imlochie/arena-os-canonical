import test from "node:test";import assert from "node:assert/strict";
import {NativePcmBankClock} from "./native-pcm-bank-clock";
import {recoveryBindingKey,type OrdinaryRecoveryBank} from "./native-poisoned-bank-recovery";
const R=44100,frames=R*3;
function wav(n:number,value:number){const b=new Uint8Array(44+n*4),v=new DataView(b.buffer);for(const [at,s] of [[0,"RIFF"],[8,"WAVE"],[12,"fmt "],[36,"data"]] as const)b.set([...s].map(c=>c.charCodeAt(0)),at);v.setUint32(4,b.length-8,true);v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,R,true);v.setUint32(28,R*4,true);v.setUint16(32,4,true);v.setUint16(34,16,true);v.setUint32(40,n*4,true);for(let i=0;i<n;i++){v.setInt16(44+i*4,value+(i%7),true);v.setInt16(46+i*4,-value-(i%7),true);}return b;}
for(const count of [4,6]){
 test(`ordinary ${count}-role bank schedules one exact multichannel source with bounded lookahead`,async()=>{
 const roles=["vocals","drums","bass","other","guitar","piano"].slice(0,count),bank:OrdinaryRecoveryBank={sourceAssetId:"source",stems:roles.map((role,i)=>({id:role,role,sourceAssetId:"source",separationJobId:"job",frames,checksumSha256:String(i).repeat(64)}))};
 const buffers=bank.stems.map((_,i)=>wav(frames,1000+i*100)),started:any[]=[],requests:string[]=[];
 const node=(ctx:any)=>({context:ctx,connect(){},disconnect(){}});
 const ctx:any={state:"running",currentTime:0,createChannelSplitter(){return node(ctx);},createChannelMerger(){return node(ctx);},createBuffer(channels:number,length:number,sampleRate:number){const planes=Array.from({length:channels},()=>new Float32Array(length));return {numberOfChannels:channels,length,sampleRate,getChannelData:(i:number)=>planes[i]};},createBufferSource(){const source:any={...node(ctx),buffer:null,onended:null,start(at:number){started.push({at,buffer:source.buffer});},stop(){}};return source;}};
 let reject=false;
 const fetcher:typeof fetch=async(url,init)=>{const u=new URL(String(url),"http://local"),id=u.pathname.split("/").at(-1),i=roles.indexOf(id!);assert(i>=0);const binding=recoveryBindingKey(bank.stems[i]!);assert.equal(u.searchParams.get("nativeRecovery"),binding);requests.push(id!);const range=new Headers(init?.headers).get("range")!,[start,end]=range.slice(6).split("-").map(Number);const b=buffers[i]!;return new Response(b.slice(start,end+1),{status:206,headers:{"Content-Range":`bytes ${start}-${end}/${b.length}`,"X-Waveyard-Native-Recovery":reject&&i===count-1?"changed":binding}});};
 const lanes=roles.map(id=>({id,url:"/api/assets/"+id,input:node(ctx) as unknown as AudioNode}));
 const clock=new NativePcmBankClock(ctx,()=>assert.fail("fault"),()=>{},fetcher);
 try{const origin=await clock.start(lanes,.2,bank);assert.equal(origin.startFrame,8820);assert.equal(started.length,2);
  for(const [wi,w] of started.entries()){assert.equal(w.buffer.numberOfChannels,count*2);assert.equal(w.at,origin.contextTime+wi*2);const start=8820+wi*88200;for(let i=0;i<count;i++){const value=1000+i*100+(start%7);assert(Math.abs(w.buffer.getChannelData(i*2)[0]-value/32767)<1e-6);assert(Math.abs(w.buffer.getChannelData(i*2+1)[0]+value/32768)<1e-6);}}
  clock.stop();reject=true;started.length=0;await assert.rejects(()=>clock.start(lanes,.2,bank),/identity changed/);assert.equal(started.length,0);
 }finally{clock.stop();}
 });
}
for(const count of [4,6]){
 test(`long ordinary ${count}-role first play admits only bounded range windows and bounded sample buffers`,async()=>{
  const duration=900,totalFrames=R*duration,totalBytes=44+totalFrames*4;
  const roles=["vocals","drums","bass","other","guitar","piano"].slice(0,count),bank:OrdinaryRecoveryBank={sourceAssetId:"source",localRangeAvailable:true,stems:roles.map((role,i)=>({id:role,role,sourceAssetId:"source",separationJobId:"long",frames:totalFrames,checksumSha256:String(i).repeat(64)}))};
  const header=wav(1,1).subarray(0,44),h=new DataView(header.buffer,header.byteOffset,header.byteLength);h.setUint32(4,totalBytes-8,true);h.setUint32(40,totalFrames*4,true);
  let bytes=0,largest=0;const scheduled:{node:any,at:number}[]=[],node=(ctx:any)=>({context:ctx,connect(){},disconnect(){}});
  const ctx:any={state:"running",currentTime:0,createChannelSplitter(){return node(ctx)},createChannelMerger(){return node(ctx)},createBuffer(channels:number,length:number,sampleRate:number){const planes=Array.from({length:channels},()=>new Float32Array(length));return {numberOfChannels:channels,length,sampleRate,getChannelData:(i:number)=>planes[i]};},createBufferSource(){const src:any={...node(ctx),buffer:null,onended:null,start(at:number){scheduled.push({at,node:src});},stop(){}};return src;}};
  const fetcher:typeof fetch=async(url,init)=>{const u=new URL(String(url),"http://local"),i=roles.indexOf(u.pathname.split("/").at(-1)!);assert(i>=0);const binding=recoveryBindingKey(bank.stems[i]!);const range=new Headers(init?.headers).get("range")!,[start,end]=range.slice(6).split("-").map(Number) as [number,number];assert.equal(u.searchParams.get("nativeRecovery"),binding);const n=end-start+1;assert.ok(n<=R*2*4&&end<totalBytes);bytes+=n;largest=Math.max(largest,n);return new Response(start===0?header:new Uint8Array(n),{status:206,headers:{"Content-Range":`bytes ${start}-${end}/${totalBytes}`,"X-Waveyard-Native-Recovery":binding}});};
  const lanes=roles.map(id=>({id,url:"/api/assets/"+id,input:node(ctx) as unknown as AudioNode}));const clock=new NativePcmBankClock(ctx,()=>assert.fail("bounded fixture should not fault"),()=>{},fetcher);
  try{
   const origin=await clock.start(lanes,890.000,bank);assert.equal(origin.startFrame,R*890);assert.equal(clock.scheduledSourceCount,2);
   assert.equal(bytes,count*(44+R*4*4));assert.equal(largest,R*2*4);
   // Real timer prepares a third lookahead window, then releases elapsed
   // windows; never allocate anything proportional to the 900s extent.
   ctx.currentTime=origin.contextTime+.5;await new Promise(r=>setTimeout(r,180));
   assert.ok(clock.scheduledSourceCount<=3&&clock.scheduledSourceCount>=2);
   for(const s of scheduled)if(s.at+2<origin.contextTime+2.1&&s.node.onended)s.node.onended();
   ctx.currentTime=origin.contextTime+2.1;await new Promise(r=>setTimeout(r,180));
   assert.ok(clock.scheduledSourceCount<=3);
   const active=scheduled.filter(s=>s.node.buffer!==null);
   assert.ok(active.reduce((sum,s)=>sum+s.node.buffer.length*s.node.buffer.numberOfChannels*4,0)<=3*R*2*count*2*4);
   assert.ok(bytes<count*R*4*10);
  }finally{clock.stop();}
 });
}
