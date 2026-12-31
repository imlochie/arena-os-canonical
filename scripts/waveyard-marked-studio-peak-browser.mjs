// Generated, nonmusical raw stereo fixture. Exercise actual useArrangementPreview
// in the real browser and pair premaster/post-limiter samples on one worklet clock.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createRequire} from "node:module";
import {createHash} from "node:crypto";
import path from "node:path";
import {fileURLToPath} from "node:url";
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const sector=path.join(root,"lib/arena/src/lib/waveyard"),modules=path.join(root,"artifacts/arenaforge/node_modules");
const require=createRequire(path.join(root,"artifacts/api-server/package.json"));
const {webkit}=require("playwright-core"),{build}=require("esbuild");
const sha=b=>createHash("sha256").update(b).digest("hex");
const rate=44100,frames=94487,durationMs=Math.round(frames/44.1),roles=["vocals","drums","bass","other"];
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const sourceId=uuid(1),jobId=uuid(2),ids=roles.map((_,i)=>uuid(10+i)),bytes=new Map(),inputs=[];
let seed=0x6a09e667;
for(let r=0;r<4;r++){
 const b=Buffer.alloc(44+frames*4);
 b.write("RIFF");b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write("data",36);b.writeUInt32LE(frames*4,40);
 const pcm=new Int16Array(frames*2);
 for(let i=0;i<frames;i++)for(let c=0;c<2;c++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const noise=((seed>>>16)-32768)/32768;
  const strong=i>=22050&&i<35280?0.34:0;
  pcm[i*2+c]=Math.round(32768*(strong*(i%23<11?1:-1)*(c?-.9:1)+.046*noise+.018*(r+1)/4));
  b.writeInt16LE(pcm[i*2+c],44+(i*2+c)*2);
 }
 inputs.push(pcm);bytes.set(ids[r],b);
}
const initialRoles=roles.map((role,i)=>({role,stemAssetId:ids[i],stemChecksumSha256:sha(bytes.get(ids[i])),sourceFrames:frames,remixTrackId:uuid(20+i),clipId:uuid(30+i),timelineStartFrame:0,sourceOffsetFrame:0,clipFrames:frames,durationMs,initialTrackVolume:1,initialPan:0,initialClipGain:1}));
const contract={version:1,panLaw:"webaudio-stereo-panner-v1",peakLaw:"session-output-peak-v1",sampleRate:44100,channels:2,ceiling:.98,sourceAssetId:sourceId,sourceChecksumSha256:"a".repeat(64),separationJobId:jobId,sourceFrames:frames,initialRoles,initialMasterVolume:1};
const state={masterVolume:1,loopStartMs:0,loopEndMs:null,automation:[],sessionPeakMixContract:contract,previewAssets:initialRoles.map(r=>({id:r.stemAssetId,stemType:r.role,sourceAssetId:sourceId,separationJobId:jobId,checksumSha256:r.stemChecksumSha256,durationSeconds:frames/rate,sampleRate:rate,channels:2,codec:"pcm_s16le",fileSizeBytes:44+frames*4})),tracks:initialRoles.map((r,i)=>({id:r.remixTrackId,stemAssetId:r.stemAssetId,name:r.role,sortOrder:i,volume:1,pan:0,muted:false,solo:false,clips:[{id:r.clipId,stemAssetId:r.stemAssetId,timelineStartMs:0,sourceOffsetMs:0,durationMs,gain:1,fadeInMs:0,fadeOutMs:0,tempoSyncEnabled:false,keySyncEnabled:false,beatSnapEnabled:false}]}))};
const fixture=`import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';
import {useArrangementPreview} from './useArrangementPreview';import {OutputPeakLimiter} from './output-peak-limiter';
window.oracle=(left,right,rate)=>{const lim=new OutputPeakLimiter(rate),l=new Float32Array(left.length),r=new Float32Array(right.length);lim.process([Float32Array.from(left),Float32Array.from(right)],[l,r]);return {left:[...l],right:[...r],delay:lim.delayFrames};};
function App(){const [pos,setPos]=useState(0),p=useArrangementPreview(setPos);useEffect(()=>{window.preview=p;},[p]);return <><button onClick={()=>void p.play(window.studioState,window.requestedMs??0)}>Play</button><button onClick={p.pause}>Pause</button><button onClick={p.stop}>Stop</button><output id="playing">{String(p.playing)}</output><output id="pending">{String(p.pending)}</output><output id="position">{pos}</output><output id="error">{p.error??''}</output></>;}
createRoot(document.getElementById('root')).render(<App/>);`;
const workers=new Map(),bundle=await build({stdin:{contents:fixture,resolveDir:sector,loader:"tsx"},bundle:true,write:false,platform:"browser",format:"esm",jsx:"automatic",nodePaths:[modules],define:{"process.env.NODE_ENV":'"development"'},plugins:[{name:"worklet-url",setup(b){b.onResolve({filter:/\?worker&url$/},a=>({path:path.resolve(a.resolveDir,a.path.split("?")[0]),namespace:"worklet-url"}));b.onLoad({filter:/.*/,namespace:"worklet-url"},async a=>{const id=path.basename(a.path)+".js";if(!workers.has(id)){const w=await build({entryPoints:[a.path],bundle:true,write:false,platform:"browser",format:"esm",nodePaths:[modules]});workers.set(id,w.outputFiles[0].contents);}return{loader:"js",contents:"export default "+JSON.stringify("/worklets/"+id)};});}}]});
const captureCode=`class Witness extends AudioWorkletProcessor {constructor(){super();this.limit=44100*9;this.n=0;}process(inputs,outputs){if(this.n<this.limit){const channels=[];for(let i=0;i<2;i++)for(let c=0;c<2;c++)channels.push(Array.from(inputs[i]?.[c]??new Float32Array(128)));this.port.postMessage({frame:currentFrame,channels});this.n+=128;}return true;}}registerProcessor('peak-witness',Witness);`;
let holdNextRange=false,heldRange=null;
const requests=[],server=createServer((req,res)=>{
 const u=new URL(req.url,"http://localhost");if(u.pathname==="/fixture.js"){res.setHeader("Content-Type","text/javascript");return res.end(bundle.outputFiles[0].contents);}
 if(u.pathname==="/capture.js"){res.setHeader("Content-Type","text/javascript");return res.end(captureCode);}
 if(u.pathname.startsWith("/worklets/")){const w=workers.get(u.pathname.split("/").at(-1));res.setHeader("Content-Type","text/javascript");return res.end(w);}
 if(u.pathname.startsWith("/api/assets/")){const id=u.pathname.split("/").at(-1),b=bytes.get(id);if(!b){res.writeHead(404);return res.end();}const r=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range??""),lo=r?Number(r[1]):0,hi=r?.[2]?Math.min(Number(r[2]),b.length-1):b.length-1;requests.push({id,lo,hi,bounded:!!r});const send=()=>{res.writeHead(r?206:200,{"Content-Type":"audio/wav","Content-Length":hi-lo+1,"Accept-Ranges":"bytes",...(r?{"Content-Range":`bytes ${lo}-${hi}/${b.length}`}:{})});return res.end(b.subarray(lo,hi+1));};if(holdNextRange&&lo>=44){holdNextRange=false;heldRange=send;return;}return send();}
 res.setHeader("Content-Type","text/html");res.end('<!doctype html><div id="root"></div><script>window.studioState='+JSON.stringify(state)+'</script><script type="module" src="/fixture.js"></script>');
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));let browser;
try{
 browser=await webkit.launch({headless:true,executablePath:process.env.WAVEYARD_WEBKIT_EXECUTABLE});
 const page=await browser.newPage();
 page.on("pageerror",e=>console.error("PAGEERROR",e.message));
 await page.addInitScript(()=>{
  const NativeContext=window.AudioContext,NativeWorklet=window.AudioWorkletNode,connect=AudioNode.prototype.connect;
  window.__witness=[];window.__direct=0;window.__processorCount=0;window.__moduleCount=0;
  window.AudioContext=class extends NativeContext{constructor(...args){super(...args);const worklet=this.audioWorklet,load=worklet.addModule.bind(worklet);let signalReady;worklet.addModule=async(url,...rest)=>{if(!signalReady)signalReady=load("/capture.js");await signalReady;window.__moduleCount++;return load(url,...rest);};}};
  window.AudioWorkletNode=class extends NativeWorklet{constructor(ctx,name,opt){super(ctx,name,opt);this.__name=name;if(name==="waveyard-output-peak")window.__processorCount++;}};
  AudioNode.prototype.connect=function(dest,...args){const result=connect.call(this,dest,...args);
   if(dest instanceof AudioDestinationNode&&this instanceof GainNode)window.__direct++;
   if(dest?.__name==="waveyard-output-peak"){
    const ctx=this.context,cap=new NativeWorklet(ctx,"peak-witness",{numberOfInputs:2,numberOfOutputs:1,outputChannelCount:[1]});
    const data={rate:ctx.sampleRate,blocks:[]};window.__witness.push(data);
    cap.port.onmessage=e=>data.blocks.push(e.data);
    connect.call(this,cap,0,0);connect.call(dest,cap,0,1);connect.call(cap,ctx.destination);
   }
   return result;};
 });
 await page.goto("http://127.0.0.1:"+server.address().port);
 const play=()=>page.getByRole("button",{name:"Play",exact:true}).click();
 const stop=()=>page.getByRole("button",{name:"Stop",exact:true}).click();
 const waitPlaying=async()=>{try{await page.waitForFunction(()=>document.querySelector("#playing").textContent==="true"||!!document.querySelector("#error").textContent,null,{timeout:15000});}catch(error){console.error("BOOTSTRAP",await page.evaluate(()=>({playing:document.querySelector("#playing").textContent,pending:document.querySelector("#pending").textContent,error:document.querySelector("#error").textContent,processors:window.__processorCount,module:window.__moduleCount,direct:window.__direct})));throw error;}const failure=await page.locator("#error").textContent();if(failure)console.error("BOOTSTRAP",await page.evaluate(()=>({playing:document.querySelector("#playing").textContent,pending:document.querySelector("#pending").textContent,error:document.querySelector("#error").textContent,processors:window.__processorCount,module:window.__moduleCount,direct:window.__direct})));assert.equal(failure,"","actual preview must start without error");};
 const complete=()=>page.waitForFunction(()=>document.querySelector("#playing").textContent==="false"&&document.querySelector("#pending").textContent==="false"&&Number(document.querySelector("#position").textContent)>2100,null,{timeout:10000});
 await play();await waitPlaying();await complete();await page.waitForTimeout(180);
 let witness=await page.evaluate(()=>({w:window.__witness[0],direct:window.__direct,processors:window.__processorCount,module:window.__moduleCount,position:Number(document.querySelector("#position").textContent),error:document.querySelector("#error").textContent}));
 assert.equal(witness.error,"");assert.equal(witness.w.rate,rate);assert.equal(witness.direct,0);assert.equal(witness.processors,1);assert.ok(Math.abs(witness.position-frames/44.1)<.001,"exact source extent not rounded milliseconds");
 const all=Array.from({length:4},(_,c)=>witness.w.blocks.flatMap(b=>b.channels[c]));assert.ok(witness.w.blocks.every((b,i)=>!i||b.frame===witness.w.blocks[i-1].frame+128),"continuous physical worklet samples");
 const first=all[0].findIndex((x,i)=>Math.abs(x)+Math.abs(all[1][i])>1e-6);
 assert.ok(first>=0&&first+frames+233<all[0].length,"full programme and delayed endpoint observed");
 let maxPre=0,sumError=0,peakPre=0,peakPost=0;
 for(let i=0;i<frames;i++)for(let c=0;c<2;c++){const expected=inputs.reduce((sum,x)=>sum+x[i*2+c]/32768,0),actual=all[c][first+i];const err=Math.abs(expected-actual);maxPre=Math.max(maxPre,err);sumError+=err;peakPre=Math.max(peakPre,Math.abs(actual));peakPost=Math.max(peakPost,Math.abs(all[c+2][first+i+233]));}
 assert.ok(maxPre<.0002,"exact all-source programme samples at unity stereo centre: "+maxPre);
 const oracle=await page.evaluate(([l,r])=>window.oracle(l,r,44100),[all[0],all[1]]);
 assert.equal(oracle.delay,233);let maxPost=0;
 for(let i=first+233;i<first+frames+233;i++)for(let c=0;c<2;c++)maxPost=Math.max(maxPost,Math.abs((c?oracle.right:oracle.left)[i]-all[c+2][i]));
 assert.ok(maxPost<.0002,"shared worklet actual post-peak equals independent replay: "+maxPost);
 assert.ok(peakPre>1&&peakPost<.98,"real overload limited");
 assert.ok(Math.abs(all[2][first+frames-1+233])+Math.abs(all[3][first+frames-1+233])>1e-6,"last exact frame actually audible after delay");
 console.log(JSON.stringify({fixture:"generated full original bank",frames,first,delay:oracle.delay,maxPre,sumError,maxPost,peakPre,peakPost,position:witness.position,module:witness.module,processors:witness.processors}));
 // Static raw edit and seek: every start constructs a fresh processor, not a stale tail.
 await page.evaluate(()=>{window.studioState.tracks[0].volume=.45;window.studioState.tracks[1].pan=-.4;window.requestedMs=400;});
 await play();await waitPlaying();await page.waitForTimeout(250);await page.getByRole("button",{name:"Pause"}).click();
 const editWitness=await page.evaluate(()=>window.__witness[1]);
 const edited=Array.from({length:2},(_,c)=>editWitness.blocks.flatMap(b=>b.channels[c]));
 const editFirst=edited[0].findIndex((x,i)=>Math.abs(x)+Math.abs(edited[1][i])>1e-6);
 assert.ok(editFirst>=0&&editFirst+4096<edited[0].length,"actual edited raw source window");
 let editMax=0;const panAngle=(1-.4)*Math.PI/2;
 for(let i=0;i<4096;i++){const at=17640+i,l=inputs[1][2*at]/32768,r=inputs[1][2*at+1]/32768;
   const expectedL=.45*inputs[0][2*at]/32768+l+r*Math.cos(panAngle)+(inputs[2][2*at]+inputs[3][2*at])/32768;
   const expectedR=.45*inputs[0][2*at+1]/32768+r*Math.sin(panAngle)+(inputs[2][2*at+1]+inputs[3][2*at+1])/32768;
   editMax=Math.max(editMax,Math.abs(expectedL-edited[0][editFirst+i]),Math.abs(expectedR-edited[1][editFirst+i]));
 }
 assert.ok(editMax<.0002,"actual negative stereo pan crossfeed and lane gain, no center attenuation: "+editMax);
 console.log(JSON.stringify({editedStereoPannerAndLaneGainMaxError:editMax,sourceOffsetFrames:17640}));
 await page.evaluate(()=>window.requestedMs=900);await play();await waitPlaying();await page.waitForTimeout(150);await stop();
 let gates=await page.evaluate(()=>({processors:window.__processorCount,module:window.__moduleCount,direct:window.__direct}));
 assert.deepEqual(gates,{processors:3,module:1,direct:0});
 // A cancelled stale bounded range may resolve afterwards, but cannot create
 // an output processor or activate playback in the cancelled generation.
 await page.evaluate(base=>{window.studioState=base;window.requestedMs=0;},state);
 holdNextRange=true;await play();
 const deadline=Date.now()+6000;while(!heldRange&&Date.now()<deadline)await new Promise(r=>setTimeout(r,20));
 assert.ok(heldRange,"actual bounded data request arrived before cancellation");
 await stop();heldRange();heldRange=null;await page.waitForTimeout(150);
 assert.deepEqual(await page.evaluate(()=>({playing:window.preview.playing,processors:window.__processorCount,direct:window.__direct})),{playing:false,processors:3,direct:0});
 // Real loop drains to the audible edge, then arms a genuinely fresh output
 // after all old nodes are disconnected. No worklet re-registration.
 await page.evaluate(base=>{base.loopStartMs=200;base.loopEndMs=650;window.studioState=base;window.requestedMs=200;},state);
 await play();await waitPlaying();await page.waitForFunction(()=>window.__processorCount>=5,null,{timeout:10000});
 await page.getByRole("button",{name:"Pause"}).click();
 gates=await page.evaluate(()=>({processors:window.__processorCount,module:window.__moduleCount,direct:window.__direct}));
 assert.ok(gates.processors>=5);assert.equal(gates.module,1);assert.equal(gates.direct,0);
 const protectedProcessors=gates.processors;
 // Unsupported inserts/automation/transform and malformed marker fail closed before graph activation.
 for(const type of ["transform","automation","marker"]){
   await page.evaluate(([type,base])=>{window.studioState=base;if(type==="transform")base.tracks[0].clips[0].pitchShiftSemitones=1;else if(type==="automation")base.automation=[{points:[{timelineMs:1,value:.8}]}];else base.sessionPeakMixContract={version:1};},[type,state]);
   await play();await page.waitForFunction(()=>document.querySelector("#error").textContent.length>0);
   const g=await page.evaluate(()=>({playing:window.preview.playing,processors:window.__processorCount,direct:window.__direct}));
   assert.deepEqual(g,{playing:false,processors:protectedProcessors,direct:0});
 }
 assert.ok(requests.every(r=>r.bounded),"marked source bytes always exact bounded PCM range");
 // Old unmarked preview still direct, no limiter insertion.
 await page.evaluate(base=>{delete base.sessionPeakMixContract;window.studioState=base;window.requestedMs=0;},state);
 await play();await waitPlaying();
 gates=await page.evaluate(()=>({processors:window.__processorCount,module:window.__moduleCount,direct:window.__direct}));
 assert.deepEqual(gates,{processors:protectedProcessors,module:1,direct:1});
 await stop();
 console.log(JSON.stringify({staticEditAndSeek:"PASS",staleRangeCancellation:"PASS",freshLoop:"PASS",unsupported:"PASS",legacyDirect:"PASS",gates}));
 await page.close();
}finally{await browser?.close();await new Promise(r=>server.close(r));}
