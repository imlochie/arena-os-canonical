import assert from "node:assert/strict";
import {test} from "node:test";
import path from "node:path";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
import {createServer} from "node:net";

test("actual Waveyard session uses the shared native source clock through seek, isolation and queue crossfade",{timeout:180000},async()=>{
 const root=process.cwd(),app=path.join(root,"artifacts/arenaforge"),req=createRequire(path.join(app,"package.json"));
 const port=await new Promise((resolve,reject)=>{const s=createServer();s.once("error",reject);s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>resolve(p))});});
 process.env.PORT=String(port);process.env.BASE_PATH="/";
 const {createServer:startVite}=await import(pathToFileURL(req.resolve("vite")).href);
 const vite=await startVite({root:app,resolve:{dedupe:["react","react-dom"]},server:{host:"127.0.0.1",port,strictPort:true,watch:null,fs:{allow:[root,path.resolve(req.resolve("vite/package.json"),"../../../..")]}}});
 const base="http://127.0.0.1:"+port,roles=["vocals","drums","bass","other"],bank=[...roles,"mix-correction"];
 const item=(key,position)=>({id:key,position,queueItemId:null,track:{id:"track-"+key,title:"Test "+key,artist:"Synthetic exact-frame markers",durationSeconds:18},sourceAssetId:key+"-source",mixCorrectionAssetId:key+"-mix-correction",stems:roles.map(stemType=>({id:key+"-"+stemType,stemType,engine:"synthetic",durationSeconds:18})),playback:{kind:"stems",assetIds:bank.map(r=>key+"-"+r)},playbackPreference:"stems",stemMix:{vocals:1,drums:1,bass:1,other:1},transition:{mode:"manual",crossfadeSeconds:0,keepStems:[]},analysis:{bpm:120,bpmConfidence:1,musicalKey:"C major",beatGridMs:Array.from({length:36},(_,i)=>i*500)}});
 const session={id:"expanded-test",name:"Native sample clock test",tracks:[item("a",0),item("b",1)],currentSessionTrackId:"a",positionSeconds:0,swaps:[],createdAt:"2026-01-01T00:00:00Z",updatedAt:"2026-01-01T00:00:00Z"};
 const sr=44100,frames=sr*18,bytes=new Map();
 function wav(tones){const b=Buffer.alloc(44+frames*4);b.write("RIFF");b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write("data",36);b.writeUInt32LE(frames*4,40);for(let i=0;i<frames;i++){const v=Math.round(32767*tones.reduce((sum,[f,a])=>sum+a*Math.sin(2*Math.PI*f*i/sr),0));b.writeInt16LE(v,44+i*4);b.writeInt16LE(v,46+i*4);}return b;}
 for(const [key,v,d,b,o,c] of [["a",1000,180,110,550,1500],["b",1300,240,125,730,1700]])for(const [role,tones] of [["vocals",[[v,.12]]],["drums",[[d,.13]]],["bass",[[b,.11]]],["other",[[o,.09]]],["mix-correction",[[v,.08],[b,.04],[c,.06]]]])bytes.set(key+"-"+role,wav(tones));
 let browser;
 try{
  await vite.listen();
  const {chromium}=createRequire(path.join(root,"artifacts/api-server/package.json"))("playwright-core");browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||process.env.CHROME_PATH||(process.platform==="win32"?"C:/Program Files/Google/Chrome/Application/chrome.exe":"/usr/bin/chromium"),args:["--autoplay-policy=no-user-gesture-required","--no-sandbox"]});const page=await browser.newPage({viewport:{width:1363,height:936}}),errors=[];page.setDefaultTimeout(25000);page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(()=>{const connect=AudioNode.prototype.connect;AudioNode.prototype.connect=function(destination,...rest){const result=connect.call(this,destination,...rest);if(destination instanceof AudioDestinationNode){const a=this.context.createAnalyser();a.fftSize=8192;a.smoothingTimeConstant=0;connect.call(this,a);window.__sessionNativeAnalyser=a;}return result;};});
  await page.route("**/*",async r=>{const u=new URL(r.request().url());if(u.origin!==base)return r.abort();const json=b=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(b)});if(!u.pathname.startsWith("/api/"))return r.continue();const method=r.request().method();
  if(u.pathname==="/api/library/tracks")return json({tracks:[]});if(u.pathname==="/api/library/sessions/expanded-test")return json({session});
  if(u.pathname.startsWith("/api/assets/")){if(u.pathname.endsWith("/waveform"))return json({peaks:[],durationSeconds:18});const wav=bytes.get(u.pathname.split("/").at(-1));if(!wav)return r.fulfill({status:404});const range=r.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/),s=range?Number(range[1]):0,e=range?.[2]?Math.min(Number(range[2]),wav.length-1):wav.length-1;return r.fulfill({status:range?206:200,contentType:"audio/wav",body:wav.subarray(s,e+1),headers:{"Accept-Ranges":"bytes","Content-Length":String(e-s+1),...(range?{"Content-Range":"bytes "+s+"-"+e+"/"+wav.length}:{})}});}
  if(u.pathname.endsWith("/state")&&method==="PUT"){Object.assign(session,r.request().postDataJSON());return json({saved:true});}
  if(u.pathname.includes("/tracks/")&&method==="PATCH"){const row=session.tracks.find(t=>t.id===u.pathname.split("/").at(-1));if(row)Object.assign(row,r.request().postDataJSON());return json({session});}
  return json({});});
  await page.goto(base+"/waveyard-expanded-player-test.html",{waitUntil:"commit",timeout:60000});await page.getByTestId("session-play").waitFor({timeout:75000});await page.getByTestId("session-play").click();
  const current=()=>page.locator('section[data-role="current"]');
  const clock=()=>page.getByTestId("session-native-pcm-clock");
  await clock().waitFor();await page.waitForFunction(()=>document.querySelector('[data-testid="session-native-pcm-clock"]')?.getAttribute("data-clock")==="shared"&&Number(document.querySelector('input[aria-label="Seek current track"]')?.value)>1);
  const markers=()=>page.evaluate(()=>{const a=window.__sessionNativeAnalyser;if(!a)throw Error("no actual session output");const pcm=new Float32Array(a.fftSize);a.getFloatTimeDomainData(pcm);const mag=f=>{let re=0,im=0,sum=0;for(let i=0;i<pcm.length;i++){const t=2*Math.PI*f*i/a.context.sampleRate,w=.5-.5*Math.cos(2*Math.PI*i/(pcm.length-1));sum+=w;re+=pcm[i]*w*Math.cos(t);im+=pcm[i]*w*Math.sin(t);}return 2*Math.hypot(re,im)/sum;};return Object.fromEntries([1000,180,110,550,1500,1300,240,125,730,1700].map(f=>[f,mag(f)]));});
  const ratio=(x,f,d,target)=>assert.ok(Math.abs(x[f]/x[d]-target)<.05,JSON.stringify(x));
  const original=await markers();assert.ok(original[180]>.05);ratio(original,1000,180,.20/.13);ratio(original,110,180,.15/.13);ratio(original,1500,180,.06/.13);
  await page.getByRole("slider",{name:"Seek current track",exact:true}).fill("4.5");
  await page.waitForFunction(()=>document.querySelector('[data-testid="session-native-pcm-clock"]')?.getAttribute("data-clock")==="shared"&&Number(document.querySelector('input[aria-label="Seek current track"]')?.value)>5.2);
  const afterSeek=await markers();ratio(afterSeek,1000,180,.20/.13);ratio(afterSeek,110,180,.15/.13);ratio(afterSeek,1500,180,.06/.13);
  assert.ok(await current().locator("audio").evaluateAll(elements=>elements.every(e=>e.paused)));
  await page.getByTestId("session-expand-player").click();await page.getByTestId("expanded-isolate-vocals").waitFor();
  await page.getByTestId("expanded-isolate-vocals").click();await page.waitForTimeout(450);const isolated=await markers();assert.ok(isolated[1500]<.0015&&isolated[180]<.0015,JSON.stringify(isolated));assert.ok(isolated[1000]>.06);
  await page.getByTestId("expanded-restore-stems").click();await page.waitForTimeout(450);const restored=await markers();ratio(restored,1000,180,.20/.13);ratio(restored,1500,180,.06/.13);
  await page.getByTestId("expanded-transition-short").click();await page.getByTestId("session-transition").click();await page.getByRole("button",{name:"Finish",exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector(".wy-live-source-a strong")?.textContent==="Test b");
  await page.waitForFunction(()=>document.querySelector('[data-testid="session-native-pcm-clock"]')?.getAttribute("data-clock")==="shared"&&Number(document.querySelector('input[aria-label="Seek current track"]')?.value)>1.2);
  const next=await markers();assert.ok(next[240]>.05);ratio(next,1300,240,.20/.13);ratio(next,125,240,.15/.13);ratio(next,1700,240,.06/.13);assert.ok(next[1500]<.0015,JSON.stringify(next));assert.deepEqual(errors,[]);
  console.log(JSON.stringify({original,afterSeek,isolated,restored,next}));
 }finally{await browser?.close();await vite.close();}
});
