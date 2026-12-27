import assert from "node:assert/strict";
import {test} from "node:test";
import {createServer} from "node:http";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import path from "node:path";
const require=createRequire(new URL("../artifacts/api-server/package.json",import.meta.url));
const {chromium}=require("playwright-core"),{build}=require("esbuild");
const sector=fileURLToPath(new URL("../lib/arena/src/lib/waveyard/",import.meta.url));
const modules=fileURLToPath(new URL("../artifacts/arenaforge/node_modules/",import.meta.url));
const roles=["vocals","drums","bass","other"],correction="mix-correction",ids=[...roles,correction],sr=44100,frames=sr*18;
function wav(f,a,extra=[]){const b=Buffer.alloc(44+frames*4);b.write("RIFF");b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write("data",36);b.writeUInt32LE(frames*4,40);for(let i=0;i<frames;i++){const v=Math.round(32767*(a*Math.sin(2*Math.PI*f*i/sr)+extra.reduce((sum,[freq,amp])=>sum+amp*Math.sin(2*Math.PI*freq*i/sr),0)));b.writeInt16LE(v,44+i*4);b.writeInt16LE(v,46+i*4);}return b;}
const bytes=new Map([["vocals",wav(1000,.12)],["drums",wav(180,.13)],["bass",wav(110,.11)],["other",wav(550,.09)],[correction,wav(1500,.06,[[1000,.08],[110,.04]])],["donor-vocals",wav(2000,.18)],["donor-other",wav(2200,.14)],["donor-alt",wav(2600,.17)]]);
const bankOption=[{correctionId:correction,nativeIds:roles}];
const fixture=[
"import React,{useEffect,useCallback} from 'react';import {createRoot} from 'react-dom/client';import {useStemTransport} from './useStemTransport';",
"const roles=['vocals','drums','bass','other'], correction='mix-correction', ids=[...roles,correction];",
"function App(){const t=useStemTransport(ids,18,ids,undefined,undefined,"+JSON.stringify(bankOption)+",true);",
"const register=useCallback((id,el)=>t.register(id,el),[t.register]);",
"useEffect(()=>{window.deck=t;window.mix=(c)=>t.applyMix(Object.fromEntries(ids.map(id=>[id,{volume:id===correction?c:1,pan:0,muted:false,solo:false}])));window.swap=(id,donor,cue)=>t.replaceStem(id,'/api/assets/'+donor,1,undefined,0,0,{snapRequested:true,savedPassageStartSeconds:cue,resolveActivationTime:()=>t.contextTimeAtPosition(cue)??undefined});},[t]);",
"return <><button onClick={()=>{window.mix(1);t.setMasterVolume(1);void t.play();}}>Play</button><button onClick={()=>t.pause()}>Pause</button>{ids.map(id=><audio key={id} ref={el=>register(id,el)} preload='auto' src={'/api/assets/'+id}/>) }<output id='playing'>{String(t.playing)}</output><output id='position'>{t.position}</output><output id='error'>{t.error??''}</output></>;}createRoot(document.getElementById('root')).render(<App/>);"
].join("\n");
test("actual live transport shares one sample clock across native lanes, donor swaps and seek",{timeout:90000},async()=>{
 const workers=new Map();
 const bundle=await build({stdin:{contents:fixture,resolveDir:sector,loader:"tsx"},bundle:true,write:false,platform:"browser",format:"esm",jsx:"automatic",nodePaths:[modules],define:{"process.env.NODE_ENV":'"development"'},plugins:[{name:"worklet-url",setup(b){b.onResolve({filter:/\?worker&url$/},args=>({path:path.resolve(args.resolveDir,args.path.split("?")[0]),namespace:"worklet-url"}));b.onLoad({filter:/.*/,namespace:"worklet-url"},async args=>{const id=path.basename(args.path)+".js";if(!workers.has(id)){const w=await build({entryPoints:[args.path],bundle:true,write:false,platform:"browser",format:"esm",nodePaths:[modules]});workers.set(id,w.outputFiles[0].contents);}return {loader:"js",contents:"export default "+JSON.stringify("/worklets/"+id)};});}}]});
 const server=createServer((req,res)=>{const url=new URL(req.url,"http://localhost");if(url.pathname==="/fixture.js"){res.setHeader("Content-Type","text/javascript");return res.end(bundle.outputFiles[0].contents);}if(url.pathname.startsWith("/worklets/")){const b=workers.get(url.pathname.split("/").at(-1));if(!b){res.writeHead(404);return res.end();}res.setHeader("Content-Type","text/javascript");return res.end(b);}if(url.pathname.startsWith("/api/assets/")){const b=bytes.get(url.pathname.split("/").at(-1));if(!b){res.writeHead(404);return res.end();}const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range??"");const lo=range?Number(range[1]):0,hi=range?.[2]?Math.min(Number(range[2]),b.length-1):b.length-1;if(lo>hi){res.writeHead(416,{"Content-Range":"bytes */"+b.length});return res.end();}res.writeHead(range?206:200,{"Content-Type":"audio/wav","Content-Length":hi-lo+1,"Accept-Ranges":"bytes",...(range?{"Content-Range":"bytes "+lo+"-"+hi+"/"+b.length}:{})});return res.end(b.subarray(lo,hi+1));}res.setHeader("Content-Type","text/html");res.end('<!doctype html><div id="root"></div><script type="module" src="/fixture.js"></script>');});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||process.env.CHROME_PATH||undefined,args:["--autoplay-policy=no-user-gesture-required","--no-sandbox"]});const page=await browser.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(()=>{const connect=AudioNode.prototype.connect;AudioNode.prototype.connect=function(destination,...rest){const result=connect.call(this,destination,...rest);if(destination instanceof AudioDestinationNode&&this instanceof GainNode){const a=this.context.createAnalyser();a.fftSize=8192;a.smoothingTimeConstant=0;connect.call(this,a);window.__liveCorrectionAnalyser=a;}return result;};});
  await page.goto("http://127.0.0.1:"+server.address().port);await page.getByRole("button",{name:"Play",exact:true}).click();await page.waitForFunction(()=>document.querySelector("#playing")?.textContent==="true"&&window.deck.currentPosition()>.7);
  const markers=()=>page.evaluate(()=>{const a=window.__liveCorrectionAnalyser;if(!a)throw Error("missing master analyser");const pcm=new Float32Array(a.fftSize);a.getFloatTimeDomainData(pcm);const sr=a.context.sampleRate;const mag=f=>{let re=0,im=0,sum=0;for(let i=0;i<pcm.length;i++){const t=2*Math.PI*f*i/sr,w=.5-.5*Math.cos(2*Math.PI*i/(pcm.length-1));sum+=w;re+=pcm[i]*w*Math.cos(t);im+=pcm[i]*w*Math.sin(t);}return 2*Math.hypot(re,im)/sum;};return Object.fromEntries([110,180,550,1000,1500,2000,2200,2600,1425,950,171].map(f=>[f,mag(f)]));});
  const wait=async t=>{await page.waitForFunction(t=>window.deck.currentPosition()>t,t);return markers();};
  const near=(x,f,a,tol=.004)=>assert.ok(Math.abs(x[f]-a)<tol,JSON.stringify(x));
  const silent=(x,f)=>assert.ok(x[f]<.0015,JSON.stringify(x));
  assert.equal(await page.evaluate(()=>window.deck.nativePcmStatus),"shared");assert.equal(await page.evaluate(()=>[...document.querySelectorAll("audio")].every(a=>a.paused)),true);
  const native=await markers();near(native,1500,.06);near(native,1000,.20);near(native,110,.15);near(native,180,.13);
  await page.evaluate(()=>{window.swaps=[window.swap("vocals","donor-vocals",3),window.swap("other","donor-other",4.5)];window.swaps.forEach(p=>p.catch(e=>{window.swapError=String(e)}));});
  const pending=await wait(1.8);near(pending,1500,.06);near(pending,1000,.20);near(pending,110,.15);near(pending,550,.09);silent(pending,2000);
  const first=await wait(3.45);silent(first,1500);silent(first,1000);near(first,2000,.18);near(first,550,.09);near(first,180,.13);near(first,110,.11);
  const second=await wait(4.95);silent(second,1500);silent(second,550);near(second,2000,.18);near(second,2200,.14);near(second,180,.13);
  // Both donors are already installed. Rewind to the verified native prefix.
  await page.evaluate(()=>window.deck.seek(1));const rewind=await wait(1.75);near(rewind,1500,.06);near(rewind,1000,.20);near(rewind,110,.15);near(rewind,550,.09);silent(rewind,2000);silent(rewind,2200);
  await page.getByRole("button",{name:"Pause",exact:true}).click();const pausedAt=await page.evaluate(()=>window.deck.currentPosition());await page.waitForTimeout(1600);assert.ok(Math.abs((await page.evaluate(()=>window.deck.currentPosition()))-pausedAt)<.08);
  await page.getByRole("button",{name:"Play",exact:true}).click();await page.waitForFunction(()=>document.querySelector('#playing')?.textContent==='true');const resumed=await wait(2.3);near(resumed,1500,.06);near(resumed,1000,.20);near(resumed,110,.15);silent(resumed,2000);
  const replay=await wait(3.45);silent(replay,1500);near(replay,2000,.18);near(replay,550,.09);
  await wait(4.95);await page.evaluate(()=>window.deck.replaceStem("vocals",null));const restoredOne=await wait(5.55);silent(restoredOne,1500);near(restoredOne,1000,.12);near(restoredOne,2200,.14);
  await page.evaluate(()=>window.mix(.5));const stillClosed=await wait(5.85);silent(stillClosed,1500);near(stillClosed,2200,.14);near(stillClosed,180,.13);
  await page.evaluate(()=>window.deck.replaceStem("other",null));const restoredAll=await wait(6.5);near(restoredAll,1500,.03);near(restoredAll,1000,.16);near(restoredAll,110,.13);near(restoredAll,550,.09);silent(restoredAll,2200);
  await page.evaluate(()=>window.mix(1));const restoredUnity=await wait(6.9);near(restoredUnity,1500,.06);near(restoredUnity,1000,.20);near(restoredUnity,110,.15);near(restoredUnity,180,.13);
  await page.evaluate(()=>{window.swap("vocals","donor-vocals",10).catch(e=>{window.swapError=String(e)});});await wait(7.4);
  await page.evaluate(()=>{window.swap("vocals","donor-alt",11).catch(e=>{window.swapError=String(e)});});
  const obsolete=await wait(10.45);near(obsolete,1500,.06);near(obsolete,1000,.20);near(obsolete,110,.15);silent(obsolete,2000);silent(obsolete,2600);
  const latest=await wait(11.5);silent(latest,1500);silent(latest,1000);silent(latest,2000);near(latest,2600,.17);near(latest,180,.13);
  await page.evaluate(()=>window.deck.replaceStem("vocals",null));const allLatest=await wait(12.2);near(allLatest,1000,.20);near(allLatest,1500,.06);
  await page.evaluate(()=>window.deck.setPlaybackRate(.95));await page.waitForFunction(()=>window.deck.nativePcmStatus==="fallback"&&document.querySelector("#playing")?.textContent==="true");const fallback=await wait(13);silent(fallback,1425);near(fallback,950,.12,.008);near(fallback,171,.13,.008);assert.ok(await page.evaluate(()=>[...document.querySelectorAll("audio")].some(a=>!a.paused)));
  await page.getByRole("button",{name:"Pause",exact:true}).click();await page.evaluate(()=>window.deck.setPlaybackRate(1));await page.getByRole("button",{name:"Play",exact:true}).click();await page.waitForFunction(()=>window.deck.nativePcmStatus==="shared"&&document.querySelector("#playing")?.textContent==="true");const sharedAgain=await wait(13.7);near(sharedAgain,1000,.20);near(sharedAgain,110,.15);near(sharedAgain,1500,.06);
  await page.evaluate(()=>window.deck.seek(17.25));await page.waitForFunction(()=>window.deck.nativePcmEndCount===1&&document.querySelector('#playing')?.textContent==='false');await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>window.deck.nativePcmEndCount),1);
  assert.equal(await page.evaluate(()=>window.swapError??null),null);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({native,pending,first,second,rewind,resumed,replay,restoredOne,stillClosed,restoredAll,restoredUnity,obsolete,latest,allLatest,fallback,sharedAgain}));
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
