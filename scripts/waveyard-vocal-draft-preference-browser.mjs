// Generated nonmusical source witness: real component + actual checked
// offset and WebAudio start, HTTP preference storage is a test stub.
// Production owner DB/fingerprint logic is covered by the separate PGlite test.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createHash} from "node:crypto";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import path from "node:path";
const root=fileURLToPath(new URL("..",import.meta.url));
const require=createRequire(path.join(root,"artifacts/api-server/package.json"));
const {build}=require("esbuild"),playwright=require("playwright-core");
const engine=process.env.WAVEYARD_PREFERENCE_BROWSER_ENGINE??"chromium";
const rate=44100,frames=rate*4,backFrames=rate*6;
const buffers=new Map();
const uuid=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const ids={vocal:uuid(1),back:uuid(2),source:uuid(3),track:uuid(4),clip:uuid(5),backTrack:uuid(6),backClip:uuid(7),remix:uuid(8)};
function generated(n,f){
 const wav=Buffer.alloc(44+n*4),pcm=Buffer.alloc(n*8);
 wav.write("RIFF");wav.writeUInt32LE(wav.length-8,4);wav.write("WAVEfmt ",8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*4,28);wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(n*4,40);
 for(let i=0;i<n;i++)for(let c=0;c<2;c++){const x=Math.round(.09*32767*Math.sin(i*f*2*Math.PI/rate));wav.writeInt16LE(x,44+i*4+c*2);pcm.writeFloatLE(x/32768,i*8+c*4);}
 return {wav,pcm,frames:n,sha:createHash("sha256").update(wav).digest("hex")};
}
buffers.set(ids.vocal,generated(frames,701));buffers.set(ids.back,generated(backFrames,211));
const assets=[...buffers].map(([id,b])=>({id,stemType:id===ids.vocal?"vocals":"drums",durationSeconds:b.frames/rate,sampleRate:rate,channels:2,codec:"pcm_s16le",fileSizeBytes:b.wav.length,checksumSha256:b.sha}));
const component=path.join(root,"artifacts/arenaforge/src/components/waveyard/studio/FittedVocalRefinement.tsx");
const checked=path.join(root,"artifacts/arenaforge/src/components/waveyard/studio/checked-offset-audition.ts");
const base=path.join(root,"lib/arena/src/lib/waveyard");
const fixture=`import React,{useState} from "react";import {createRoot} from "react-dom/client";
import {FittedVocalRefinement} from ${JSON.stringify(component)};
import {checkedOffsetAudition} from ${JSON.stringify(checked)};
import {useArrangementPreview} from ${JSON.stringify(path.join(base,"useArrangementPreview"))};
import {createPersistedClipTempoMap} from ${JSON.stringify(path.join(base,"studio/local-tempo-map"))};
import {translateVerifiedClipTempoMap} from ${JSON.stringify(path.join(base,"studio/draft-tempo-map-translation"))};
import {preparedRangeSourceBinding} from ${JSON.stringify(path.join(base,"studio/prepared-range-binding"))};
const ids=${JSON.stringify(ids)},assets=${JSON.stringify(assets)};
const identity={clipId:ids.clip,remixTrackId:ids.track,stemAssetId:ids.vocal,sourceAssetId:ids.source,sourceChecksumSha256:"a".repeat(64),stemChecksumSha256:assets[0].checksumSha256,sourceOffsetMs:0,timelineStartMs:500,durationMs:4000,sessionTempoBpm:120,stemDurationMs:4000,stemDurationIsRounded:false};
const geometry={sourceFrames:176400,preparedFrames:176400,timelineStartFrame:22050,clipFrames:176400,pitchSemitones:0,taper:true},fit={matchedBeats:8,comparedBeats:8,meanErrorMs:4};
const saved=createPersistedClipTempoMap({...identity,baseStretchRatio:1,map:{points:[{sourceMs:0,outputMs:0},{sourceMs:2000,outputMs:2000},{sourceMs:4000,outputMs:4000}],baselineFit:fit,correctedFit:fit,maximumRateDeviationPercent:0,uniformStretchRatio:1,entryShiftMs:0,preparedRole:geometry}});
const moved=translateVerifiedClipTempoMap({map:saved,before:identity,after:{...identity,timelineStartMs:550},approvedTimelineDeltaMs:50});
const clip={id:ids.clip,stemAssetId:ids.vocal,timelineStartMs:500,durationMs:4000,sourceOffsetMs:0,gain:1,fadeInMs:0,fadeOutMs:0,tempoSyncEnabled:true,keySyncEnabled:false,beatSnapEnabled:false,sourceRate:null,pitchShiftSemitones:0,localTempoMap:saved};
const track=(id,stemAssetId,clips)=>({id,stemAssetId,name:id,sortOrder:0,volume:1,pan:0,muted:false,solo:false,clips});
const state={id:ids.remix,version:2,tempoBpm:120,masterVolume:1,loopStartMs:0,loopEndMs:null,automation:[],previewAssets:assets,tracks:[track(ids.track,ids.vocal,[clip]),track(ids.backTrack,ids.back,[{...clip,id:ids.backClip,stemAssetId:ids.back,timelineStartMs:0,durationMs:6000,localTempoMap:undefined,tempoSyncEnabled:false}])]};
window.proposal={fingerprint:"b".repeat(64),expectedVersion:2,clipId:ids.clip,oldStartMs:500,newStartMs:550,durationMs:4000,timelineDeltaMs:50,previewLocalTempoMap:moved};
window.binding=preparedRangeSourceBinding(saved);window.initialState=JSON.stringify(state);window.starts=[];window.stateNow=()=>JSON.stringify(state);window.applied=0;
function App(){
 const [cue,setCue]=useState(750),[pos,setPos]=useState(0),[shortLoop,setShortLoop]=useState(false),p=useArrangementPreview(setPos);
 const activeState=shortLoop?{...state,loopEndMs:400}:state;
 async function audition(proposal,mode,startMs){const selected=checkedOffsetAudition(activeState,proposal,mode,startMs);if(!selected)return false;p.pause();let scheduled=false;await p.play({...selected,preparedPreviewExpectedVersion:state.version},startMs,()=>{scheduled=true;window.starts.push({mode,cue:startMs,source:preparedRangeSourceBinding(selected.tracks[0].clips[0].localTempoMap),position:selected.tracks[0].clips[0].timelineStartMs});});return scheduled;}
 return <><button onClick={()=>setCue(1300)}>Move visible playhead</button><button onClick={()=>{p.pause();setCue(100);setShortLoop(true)}}>Open saved short-loop fixture</button><output id="playing">{String(p.playing)}</output><output id="position">{pos}</output><output id="error">{p.error??""}</output><FittedVocalRefinement key={shortLoop?"loop":"normal"} remixId={ids.remix} version={2} clipId={ids.clip} disabled={false} onApplied={async()=>{window.applied++;return true}} onAudition={audition} onStopAudition={p.pause} durationMs={4000} clipStartMs={500} playheadMs={cue}/></>;
}createRoot(document.getElementById("root")).render(<App/>);`;
const workers=new Map(),modules=path.join(root,"artifacts/arenaforge/node_modules");
const bundle=await build({stdin:{contents:fixture,resolveDir:path.dirname(component),loader:"tsx"},bundle:true,write:false,platform:"browser",format:"esm",jsx:"automatic",nodePaths:[modules],define:{"process.env.NODE_ENV":'"development"'},plugins:[{name:"worklet-url",setup(b){b.onResolve({filter:/\?worker&url$/},a=>({path:path.resolve(a.resolveDir,a.path.split("?")[0]),namespace:"worklet-url"}));b.onLoad({filter:/.*/,namespace:"worklet-url"},async a=>{const id=path.basename(a.path)+".js";if(!workers.has(id)){const w=await build({entryPoints:[a.path],bundle:true,write:false,platform:"browser",format:"esm",nodePaths:[modules]});workers.set(id,w.outputFiles[0].contents);}return{loader:"js",contents:"export default "+JSON.stringify("/worklets/"+id)};});}}]});
let proposal,binding,saved=null,failPrepared=false;const events=[],ranges=[];
const json=(res,status,x)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(x));};
const body=async req=>{let data="";for await(const chunk of req)data+=chunk;return JSON.parse(data||"{}");};
const server=createServer(async(req,res)=>{
 try{
 const u=new URL(req.url,"http://localhost");
 if(u.pathname==="/fixture.js"){res.setHeader("Content-Type","text/javascript");return res.end(bundle.outputFiles[0].contents);}
 if(u.pathname.startsWith("/worklets/")){res.setHeader("Content-Type","text/javascript");return res.end(workers.get(u.pathname.split("/").at(-1)));}
 if(u.pathname.startsWith("/api/assets/")){
  const id=u.pathname.split("/").at(-1),b=buffers.get(id);if(!b)return json(res,404,{});
  if(u.searchParams.has("nativeClip")){
   const from=Number(u.searchParams.get("fromFrame")),to=Number(u.searchParams.get("toFrame"));
   if(id!==ids.vocal||u.searchParams.get("nativeClip")!==ids.clip||u.searchParams.get("preparedBinding")!==binding||u.searchParams.get("expectedVersion")!=="2"||!(from>=0&&to<=b.frames&&to>from))return json(res,422,{});
   ranges.push({from,to,id});
   if(failPrepared){failPrepared=false;return json(res,503,{});}
   const pcm=b.pcm.subarray(from*8,to*8);res.writeHead(200,{"Content-Type":"application/octet-stream","Content-Length":pcm.length,"x-waveyard-prepared-frames":String(to-from),"x-waveyard-sample-rate":"44100"});return res.end(pcm);
  }
  const r=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range??""),lo=r?Number(r[1]):0,hi=r?.[2]?Math.min(Number(r[2]),b.wav.length-1):b.wav.length-1;
  res.writeHead(r?206:200,{"Content-Type":"audio/wav","Content-Length":hi-lo+1,"Accept-Ranges":"bytes",...(r?{"Content-Range":`bytes ${lo}-${hi}/${b.wav.length}`}:{})});return res.end(b.wav.subarray(lo,hi+1));
 }
 if(u.pathname.endsWith("/clips/batch-edit")){const x=await body(req);events.push({kind:"batch",x});return x.operation==="refine-preview"&&x.timelineDeltaMs===50?json(res,200,proposal):json(res,422,{error:"unexpected arrangement write"});}
 if(u.pathname.endsWith("/vocal-draft-preferences")){
  if(req.method==="GET"){events.push({kind:"read"});return json(res,200,{preferences:saved?[saved]:[]});}
  if(req.method==="DELETE"){events.push({kind:"delete",id:u.searchParams.get("id")});saved=null;return json(res,200,{ok:true});}
  const x=await body(req);events.push({kind:"preference",x});
  saved={id:uuid(99),proposalFingerprint:x.fingerprint,auditionStartMs:x.auditionStartMs,preference:x.preference,reason:x.reason,oldStartMs:500,newStartMs:550,arrangementVersion:2};return json(res,200,{preference:saved});
 }
 res.setHeader("Content-Type","text/html");res.end('<!doctype html><div id="root"></div><script type="module" src="/fixture.js"></script>');
 }catch(e){console.error(e);json(res,500,{});}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));let browser;
try{
 browser=await playwright[engine].launch({headless:true,executablePath:process.env.WAVEYARD_PREFERENCE_BROWSER_EXECUTABLE||undefined,...(engine==="chromium"?{args:["--no-sandbox"]}:{})});
 const page=await browser.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")console.error("BROWSER",m.text());});
 await page.addInitScript(()=>{window.contexts=[];const Native=window.AudioContext;window.AudioContext=class extends Native{constructor(...args){super(...args);window.contexts.push(this);}};const connect=AudioNode.prototype.connect;AudioNode.prototype.connect=function(dest,...args){const result=connect.call(this,dest,...args);if(dest instanceof AudioDestinationNode&&this instanceof GainNode){const a=this.context.createAnalyser();a.fftSize=2048;connect.call(this,a);window.witness=a;}return result;};});
 await page.goto("http://127.0.0.1:"+server.address().port);
 await page.waitForFunction(()=>window.proposal&&window.binding);
 ({proposal,binding}=await page.evaluate(()=>({proposal:window.proposal,binding:window.binding})));
 const button=name=>page.getByRole("button",{name,exact:true});
 await page.getByLabel("Fitted vocal offset in milliseconds").fill("50");await button("Check offset").click();
 await button("Hear original").waitFor();
 assert.equal(await button("Prefer original").count(),0);
 // First start deliberately fails at its actual prepared source request.
 failPrepared=true;await button("Hear original").click();
 try{await page.getByText("This comparison did not start. Check the offset, playhead or saved loop and try again.").waitFor({timeout:15000});}catch(e){
  console.error("DRAFT_PREFERENCE_START_FAILURE",JSON.stringify({events,ranges,failPrepared,errors,state:await page.evaluate(()=>({body:document.body.innerText,starts:window.starts,contexts:window.contexts.map(c=>({state:c.state,currentTime:c.currentTime,sampleRate:c.sampleRate}))}))}));throw e;
 }
 assert.equal(await button("Prefer original").count(),0);assert.equal(await page.evaluate(()=>window.starts.length),0);
 await button("Hear original").click();
 await page.waitForFunction(()=>window.starts.length===1&&document.querySelector("#playing")?.textContent==="true");
 await page.waitForFunction(()=>{const a=window.witness;if(!a)return false;const data=new Float32Array(a.fftSize);a.getFloatTimeDomainData(data);return Math.sqrt(data.reduce((s,v)=>s+v*v,0)/data.length)>.02;});
 assert.equal(await button("Prefer original").count(),0);
 await button("Move visible playhead").click();await button("Hear checked offset").click();
 await page.waitForFunction(()=>window.starts.length===2&&document.querySelector("#playing")?.textContent==="true");
 await page.waitForFunction(()=>{const a=window.witness;if(!a)return false;const data=new Float32Array(a.fftSize);a.getFloatTimeDomainData(data);return Math.sqrt(data.reduce((s,v)=>s+v*v,0)/data.length)>.02;});
 const starts=await page.evaluate(()=>window.starts);assert.deepEqual(starts.map(x=>[x.mode,x.cue,x.position]),[["original",750,500],["offset",750,550]]);assert(starts.every(x=>x.source===binding));
 await button("Stop comparison").click();
 await button("Prefer original").waitFor();await page.getByLabel("Vocal comparison preference reason").selectOption("breathing-phrasing");await button("Prefer original").click();
 await page.getByText("Private preference saved. No arrangement changes or automatic learning.").waitFor();
 assert.equal(saved.preference,"original");assert.equal(saved.reason,"breathing-phrasing");
 assert.equal(events.find(x=>x.kind==="preference").x.auditionStartMs,750);
 await button("Neither sounds right").click();await page.getByText("Private preference saved. No arrangement changes or automatic learning.").waitFor();assert.equal(saved.preference,"neither");
 await button("View private listening preferences").click();await page.getByText("Neither sounds right · Breathing / phrasing · 500 → 550 ms · cue 750 ms · version 2").waitFor();
 await button("Remove this preference").click();await page.getByText("Private preference removed.").waitFor();assert.equal(saved,null);
 await button("Open saved short-loop fixture").click();await page.getByLabel("Fitted vocal offset in milliseconds").fill("50");await button("Check offset").click();
 await button("Hear original").click();await page.getByText("This comparison did not start. Check the offset, playhead or saved loop and try again.").waitFor();
 await button("Hear checked offset").click();await page.getByText("This comparison did not start. Check the offset, playhead or saved loop and try again.").waitFor();
 assert.equal(await button("Prefer original").count(),0);assert.equal(await page.evaluate(()=>window.starts.length),2);
 assert.equal(events.filter(x=>x.kind==="batch").length,2);assert.equal(events.filter(x=>x.kind==="preference").length,2);

 assert.equal(await page.evaluate(()=>window.initialState===window.stateNow()&&window.applied===0),true);assert.deepEqual(errors,[]);
 assert(ranges.length>=3);
 console.log(JSON.stringify({generatedOnly:true,engine,actualScheduledStarts:starts.map(({source,...x})=>x),sameSourceBinding:true,preparedRanges:ranges.length,preferenceWrites:2,arrangementWrites:0,preferenceDeleted:true,shortLoopExcludedBoth:true}));
}finally{await browser?.close();await new Promise(r=>server.close(r));}
