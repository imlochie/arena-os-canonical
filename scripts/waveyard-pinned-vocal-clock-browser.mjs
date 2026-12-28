import assert from "node:assert/strict";
import {test} from "node:test";
import path from "node:path";
import {createRequire} from "node:module";
import {pathToFileURL} from "node:url";
import {createServer} from "node:net";
test("saved vocal fit stays on the lead clock after a raw drum pick and cold reload",{timeout:180000},async()=>{
 const root=process.cwd(),app=path.join(root,"artifacts/arenaforge"),req=createRequire(path.join(app,"package.json"));
 const port=await new Promise((resolve,reject)=>{const s=createServer();s.once("error",reject);s.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>resolve(p))});});
 process.env.PORT=String(port);process.env.BASE_PATH="/";
 const {createServer:startVite}=await import(pathToFileURL(req.resolve("vite")).href);
 const vite=await startVite({root:app,resolve:{dedupe:["react","react-dom"]},server:{host:"127.0.0.1",port,strictPort:true,watch:null,fs:{allow:[root,path.resolve(req.resolve("vite/package.json"),"../../../..")]}}});
 const base="http://127.0.0.1:"+port,roles=["vocals","drums","bass","other"],sr=44100,frames=18*sr,bytes=new Map();
 const item=(key,position,bpm)=>({id:key,position,queueItemId:null,track:{id:key,title:"Test "+key,artist:"Diagnostic tones",durationSeconds:18},sourceAssetId:key+"-source",mixCorrectionAssetId:null,stems:roles.map(stemType=>({id:key+"-"+stemType,stemType,engine:"synthetic",durationSeconds:18})),playback:{kind:"stems",assetIds:roles.map(r=>key+"-"+r)},playbackPreference:"stems",stemMix:{vocals:1,drums:1,bass:1,other:1},transition:{mode:"manual",crossfadeSeconds:0,keepStems:[]},analysis:{bpm,bpmConfidence:1,beatConfidence:1,downbeatConfidence:1,keyConfidence:1,musicalKey:"C major",beatGridMs:Array.from({length:Math.floor(18*bpm/60)},(_,i)=>i*60000/bpm),downbeatGridMs:Array.from({length:8},(_,i)=>i*240000/bpm),isolatedDrumTempo:null,isolatedDrumTempoStatus:"unavailable",sections:null}});
 const tracks=[item("a",0,120),item("b",1,114),item("c",2,108)];
 const donor=(key)=>{const t=tracks.find(t=>t.id===key);return {id:key,title:t.track.title,durationSeconds:18,stems:t.stems,analysis:t.analysis}};
 const vocal={id:"saved-vocal",sessionTrackId:"a",stemType:"vocals",fromTrackId:"a",toTrackId:"b",fromStemAssetId:"a-vocals",toStemAssetId:"b-vocals",atSeconds:4,donorEntryOffsetMs:2400,passageShift:0,fittedStretchRatio:.95,grooveAnchorTrackId:"a",grooveAnchorStemAssetId:"a-vocals",grooveCorrection:null,createdAt:"2026-01-01T00:00:00Z",donorTrack:donor("b")};
 const session={id:"expanded-test",name:"Pinned vocal timing test",tracks,currentSessionTrackId:"a",positionSeconds:0,keyMatchMode:"match",keyShifts:{},swaps:[vocal],createdAt:"2026-01-01T00:00:00Z",updatedAt:"2026-01-01T00:00:00Z"};
 function wav(f){const b=Buffer.alloc(44+frames*4);b.write("RIFF");b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write("data",36);b.writeUInt32LE(frames*4,40);for(let i=0;i<frames;i++){const v=Math.round(3000*Math.sin(2*Math.PI*f*i/sr));b.writeInt16LE(v,44+i*4);b.writeInt16LE(v,46+i*4);}return b}
 for(const [i,key] of ["a","b","c"].entries())roles.forEach((r,j)=>bytes.set(key+"-"+r,wav(170+i*350+j*70)));
 let browser;const handoffs=[];
 try{
  await vite.listen();
  const {chromium}=createRequire(path.join(root,"artifacts/api-server/package.json"))("playwright-core");
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||process.env.CHROME_PATH||(process.platform==="win32"?"C:/Program Files/Google/Chrome/Application/chrome.exe":"/usr/bin/chromium"),args:["--autoplay-policy=no-user-gesture-required","--no-sandbox"]});
  const page=await browser.newPage({viewport:{width:1363,height:936}}),errors=[];page.setDefaultTimeout(25000);page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async r=>{const u=new URL(r.request().url());if(u.origin!==base)return r.abort();const json=b=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(b)});if(!u.pathname.startsWith("/api/"))return r.continue();const method=r.request().method();
   if(u.pathname==="/api/library/tracks")return json({tracks:[]});
   if(u.pathname==="/api/library/sessions/expanded-test")return json({session});
   if(u.pathname.endsWith("/studio-handoff")){handoffs.push(r.request().postDataJSON());return json({projectId:"test-project",remixSessionId:"test-remix",remixTrackCount:4,preservedSwapCount:session.swaps.length,preservedTransitionCount:0});}
   if(u.pathname.endsWith("/swaps")&&method==="POST"){const body=r.request().postDataJSON(),s=body.stemType;session.swaps=session.swaps.filter(x=>x.stemType!==s||x.sessionTrackId!==body.sessionTrackId);session.swaps.push({...body,id:"raw-"+s,fromTrackId:"a",fromStemAssetId:"a-"+s,toStemAssetId:body.toTrackId+"-"+s,donorTrack:donor(body.toTrackId),createdAt:new Date().toISOString(),grooveCorrection:null});return json({session});}
   if(u.pathname.startsWith("/api/assets/")){if(u.pathname.endsWith("/waveform"))return json({peaks:[],durationSeconds:18});const wav=bytes.get(u.pathname.split("/").at(-1));if(!wav)return r.fulfill({status:404});const range=r.request().headers().range?.match(/^bytes=(\d+)-(\d*)$/),s=range?Number(range[1]):0,e=range?.[2]?Math.min(Number(range[2]),wav.length-1):wav.length-1;return r.fulfill({status:range?206:200,contentType:"audio/wav",body:wav.subarray(s,e+1),headers:{"Accept-Ranges":"bytes","Content-Length":String(e-s+1),...(range?{"Content-Range":"bytes "+s+"-"+e+"/"+wav.length}:{})}});}
   if(u.pathname.endsWith("/state")&&method==="PUT"){Object.assign(session,r.request().postDataJSON());return json({saved:true});}
   if(u.pathname.includes("/tracks/")&&method==="PATCH"){const row=session.tracks.find(t=>t.id===u.pathname.split("/").at(-1));if(row)Object.assign(row,r.request().postDataJSON());return json({session});}
   return json({});
  });
  const load=async()=>{await page.goto(base+"/waveyard-expanded-player-test.html",{waitUntil:"commit",timeout:60000});await page.getByTestId("session-play").waitFor({timeout:75000});};
  const current=()=>page.locator('section[data-role="current"]');
  const readRate=()=>current().getByTestId("session-speed-value").textContent();
  const handoff=async()=>{const n=handoffs.length;await page.getByRole("button",{name:"Current only",exact:true}).click();const response=page.waitForResponse(r=>r.url().endsWith("/studio-handoff"),{timeout:25000});await page.getByTestId("session-handoff").click();await response;assert.equal(handoffs.length,n+1);return handoffs.at(-1).trackEdits.find(e=>e.sessionTrackId==="a").fittedTransforms.find(f=>f.stemType==="vocals");};
  await load();assert.equal(await readRate(),"1.00×");
  const before=await handoff();assert.equal(before.stemAssetId,"b-vocals");assert.equal(before.pitchShiftSemitones,0);assert(Math.abs(before.sourceRate-120/114)<1e-6);
  await current().getByTestId("open-live-swap-drums").click();
  const saved=page.waitForResponse(r=>r.url().endsWith("/swaps")&&r.request().method()==="POST");
  await current().getByTestId("live-swap-candidate-drums-c").click();await saved;
  await page.waitForFunction(()=>document.querySelector('[data-testid="session-tempo-master-status"]')?.textContent.includes("saved fitted passage"));
  assert.equal(await readRate(),"1.00×");
  assert.deepEqual(session.swaps.find(s=>s.stemType==="vocals"),vocal);
  const after=await handoff();assert.deepEqual(after,before);
  await load();await page.waitForFunction(()=>document.querySelector('[data-testid="session-tempo-master-status"]')?.textContent.includes("saved fitted passage"));
  assert.equal(await readRate(),"1.00×");assert.deepEqual(await handoff(),before);
  // The browser route is fixture-backed: this checks the actual player and
  // handoff request, not database persistence, Studio playback or WAV export.
  console.log(JSON.stringify({before,after,coldRate:await readRate(),pinnedVoice:session.swaps.find(s=>s.stemType==="vocals").id,errors}));
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await vite.close();}
});
