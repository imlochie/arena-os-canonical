import {openPcm16WavRangeReader,type Pcm16WavRangeReader} from "./pcm16-wav-range-reader";

/**
 * Bounded single-lane PCM replacement after a false HTML media EOF.
 * A WebKit media element may report a completed seek yet jump its decoder
 * clock by a buffered chunk on play. Never use that element as authority.
 * Keep the other media lanes running and schedule exact WAV frames on the
 * same AudioContext. Only unity tempo is admitted here.
 */
export class RecoveredPcmLaneClock {
 private reader:Pcm16WavRangeReader|null=null;
 private readonly controller=new AbortController();
 private readonly sources=new Set<AudioBufferSourceNode>();
 private timer:ReturnType<typeof setInterval>|null=null;
 private origin:{at:number;frame:number;rate:number;total:number}|null=null;
 private next=0;
 private pending=false;
 private finished=false;
 private stopped=false;
 constructor(private readonly audio:AudioContext,private readonly output:AudioNode,
   private readonly onFault:(error:unknown)=>void,private readonly onEnd:()=>void,
   private readonly fetcher:typeof fetch=fetch){}
 get active(){return !!this.origin&&!this.stopped;}
 get ended(){return this.finished;}
 get contextStartTime(){return this.origin?.at??null;}
 get totalFrames(){return this.origin?.total??null;}
 currentFrame(){const o=this.origin;return o?Math.min(o.total,Math.floor(this.positionSeconds()*o.rate)):0;}
 positionAtContextTime(at:number){
  const o=this.origin;if(!o)return 0;
  return Math.min(o.total/o.rate,o.frame/o.rate+Math.max(0,at-o.at));
 }
 positionSeconds(){return this.positionAtContextTime(this.audio.currentTime);}
 contextTimeAtPosition(seconds:number){
  const o=this.origin;if(!o||seconds<this.positionSeconds()||seconds>o.total/o.rate)return null;
  return o.at+seconds-o.frame/o.rate;
 }
 stop(){
  if(this.stopped)return;
  this.stopped=true;this.controller.abort();
  if(this.timer!==null)clearInterval(this.timer);
  this.timer=null;
  for(const source of this.sources){source.onended=null;try{source.stop();}catch{}source.disconnect();}
  this.sources.clear();this.reader=null;
 }
 private requireCurrent(){if(this.stopped||this.controller.signal.aborted)throw new DOMException("Recovered lane superseded","AbortError");}
 private async window(start:number,count:number){
  this.requireCurrent();
  const reader=this.reader!;
  const pcm=await reader.readFrames({startFrame:start,frameCount:count},{signal:this.controller.signal});
  this.requireCurrent();
  if(pcm.startFrame!==start||pcm.frameCount!==count||pcm.channels!==reader.header.channels||pcm.sampleRate!==reader.header.sampleRate)
   throw new Error("Recovered PCM window geometry changed.");
  const buffer=this.audio.createBuffer(pcm.channels,count,pcm.sampleRate);
  for(let ch=0;ch<pcm.channels;ch++)buffer.getChannelData(ch).set(pcm.planes[ch]!);
  return {start,count,buffer};
 }
 private schedule(window:{start:number;count:number;buffer:AudioBuffer},frame:number,at:number){
  this.requireCurrent();
  if(frame<window.start||frame>=window.start+window.count||this.audio.currentTime+.005>=at)throw new Error("Recovered PCM lane missed its scheduling deadline.");
  const offset=(frame-window.start)/window.buffer.sampleRate;
  const source=this.audio.createBufferSource();source.buffer=window.buffer;source.connect(this.output);
  this.sources.add(source);
  source.onended=()=>{this.sources.delete(source);source.disconnect();};
  source.start(at,offset);
  this.next=window.start+window.count;
 }
 async start(url:string,peerTime:()=>number|undefined,expectedDuration:number,timeoutMs=300){
  if(this.audio.state!=="running"||this.output.context!==this.audio||!Number.isFinite(expectedDuration))throw new Error("Recovery requires a running shared audio context.");
  const deadlineAt=performance.now()+timeoutMs;
  const deadline=setTimeout(()=>this.controller.abort(),timeoutMs);
  try{
   const reader=await openPcm16WavRangeReader(url,{fetch:this.fetcher,signal:this.controller.signal});this.requireCurrent();
   this.reader=reader;
   const rate=reader.header.sampleRate,total=reader.header.dataBytes/reader.header.blockAlign;
   if(!Number.isSafeInteger(total)||total<=0||Math.abs(total/rate-expectedDuration)>.02)throw new Error("Recovered WAV duration differs from the selected media.");
   const before=peerTime();if(before===undefined||!Number.isFinite(before))throw new Error("No corroborated peer clock.");
   // Keep a short lookback and enough lookahead for the network read.
   const start=Math.max(0,Math.floor((before-.1)*rate)),count=Math.min(rate*2,total-start);
   const first=await this.window(start,count);
   this.requireCurrent();
   if(performance.now()+40>=deadlineAt)throw new Error("Recovered PCM lane missed its initial deadline.");
   const peer=peerTime();if(peer===undefined||!Number.isFinite(peer))throw new Error("Peer clock is no longer corroborated.");
   const lead=.04,at=this.audio.currentTime+lead,frame=Math.round((peer+lead)*rate);
   if(frame<start||frame>=start+count||total-frame<rate*.1)throw new Error("Peer clock moved outside the prepared PCM recovery window.");
   this.origin={at,frame,rate,total};this.schedule(first,frame,at);
   this.timer=setInterval(()=>this.tick(),50);
   return {at,frame,rate,total};
  }catch(error){this.stop();throw error;}
  finally{clearTimeout(deadline);}
 }
 private tick(){
  const o=this.origin;if(!o||!this.active)return;
  const position=this.positionSeconds(),frame=Math.floor(position*o.rate);
  if(frame>=o.total){this.finished=true;this.stop();this.onEnd();return;}
  if(frame>=this.next){this.stop();this.onFault(new Error("Recovered PCM lane has an unprepared frame."));return;}
  if(this.pending||this.next>=o.total||this.next-frame>o.rate)return;
  const start=this.next,count=Math.min(o.rate*2,o.total-start);this.pending=true;
  void this.window(start,count).then(window=>{
   this.requireCurrent();
   const at=o.at+(start-o.frame)/o.rate;this.schedule(window,start,at);this.pending=false;
  }).catch(error=>{if(this.stopped)return;this.stop();this.onFault(error);});
 }
}
