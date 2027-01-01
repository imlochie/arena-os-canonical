// Real browser interaction with actual picker, generated metadata only.
// Authority states are explicit fixture props, not an actual PCM recovery.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {createServer} from "node:http";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
const root=fileURLToPath(new URL("../",import.meta.url)),app=join(root,"artifacts/arenaforge");
const require=createRequire(join(root,"artifacts/api-server/package.json"));
const {build}=require("esbuild"),{firefox,chromium}=require("playwright-core");
const result=await build({stdin:{resolveDir:app,loader:"tsx",contents:`
import React,{useState,useLayoutEffect,useRef} from "react";
import {createRoot} from "react-dom/client";
import Picker from "./src/components/waveyard/library/LiveStemSwapPicker";
const noop=()=>{},choices=[],opened=[];
const candidates=Array.from({length:6},(_,i)=>({id:"donor"+i,title:"Generated source "+i,artist:"Fixture",bpm:100,bpmConfidence:1,automaticBpm:100,tempoCorrected:false,beatConfidence:1,musicalKey:"C",keyConfidence:1,durationSeconds:20,collection:"session"}));
function Demo(){
 const [blocked,setBlocked]=useState(false),[open,setOpen]=useState(true),[selected,setSelected]=useState(false);
 const latest=useRef(blocked),epoch=useRef(0);latest.current=blocked;
 const beginChoice=()=>{if(latest.current)return null;const accepted=epoch.current;return()=>!latest.current&&accepted===epoch.current;};
 useLayoutEffect(()=>{window.setBlocked=value=>{if(value!==latest.current){epoch.current++;latest.current=value;}setBlocked(value);};window.setSelected=setSelected;window.choices=choices;window.opened=opened;window.oldApplies=[];},[]);
 return <Picker stemType="vocals" currentTrackId="recipient" currentTrackTitle="Generated recipient" currentBpm={100} mixMasterBpm={100} currentAutomaticBpm={100} currentTempoCorrected={false} currentBpmConfidence={1} currentBeatConfidence={1} currentKey="C" currentKeyConfidence={1} currentPositionSeconds={0} currentPlaying={false} selectionDeferred={blocked} canChooseNow={()=>!latest.current} beginChoice={beginChoice} sessionPlaybackRate={1}
 candidates={candidates} preparationCandidates={[]} preparingTrackIds={new Set()} selectedDonorId={selected?"donor0":null} selectedDonorTitle={selected?"Generated source 0":null} pendingDonorTitle={null} warmingDonorId={null} swapStatus={null} vocalHealthMessage={null} isOpen={open} pending={false} busy={false} onToggle={()=>setOpen(!open)} onClose={()=>setOpen(false)}
 onChoose={(id,offset)=>{choices.push([id,offset??null]);if(window.holdChoice)return new Promise(resolve=>{window.releaseChoice=()=>resolve(false);});return offset!==undefined&&offset!==null;}} onPauseForEntryReview={noop} onGetEntryCandidates={id=>{opened.push(id);return {candidates:[],donorStemDurationMs:20000,vocalActivityStartsMs:null,voicedPhraseStartsMs:null,sections:null};}} onResolvePreviewAsset={async()=>null} onWarm={noop} onPrefetch={noop} onPrepare={noop} onTempoCorrection={noop} selectedDonorDurationSeconds={selected?20:null} selectedDonorEntryOffsetMs={selected?1000:null} selectedDonorSections={null} selectedDonorVocalActivityStartsMs={null} selectedDonorVoicedPhraseStartsMs={null} onApplyDonorEntryOffset={v=>window.oldApplies.push(v)} onRestore={noop}/>;
}
createRoot(document.getElementById("root")).render(<Demo/>);
`},bundle:true,write:false,format:"iife",jsx:"automatic",platform:"browser",alias:{"@":join(app,"src")},define:{"process.env.NODE_ENV":'"production"'}});
const js=result.outputFiles[0].text;
const server=createServer((req,res)=>{if(req.url==="/fixture.js"){res.setHeader("content-type","application/javascript");res.end(js);}else{res.setHeader("content-type","text/html");res.end('<!doctype html><html><body><div id="root"></div><script src="/fixture.js"></script></body></html>');}});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));let browser;
try{
 const engine=process.argv.includes("--engine=firefox")?firefox:chromium;
 browser=await engine.launch({headless:true,...(engine===chromium?{args:["--no-sandbox"]}:{})});
 const page=await browser.newPage({viewport:{width:1280,height:900}});await page.goto("http://127.0.0.1:"+server.address().port);
 const target=page.getByTestId("live-swap-candidate-vocals-donor0"),status=page.getByTestId("live-swap-clock-choice-status");
 await target.waitFor();
 const search=page.getByRole("searchbox");await search.fill("Generated source 0");
 const count=()=>page.evaluate(()=>({choices:window.choices.length,opened:window.opened.length}));
 const location=async()=>{const box=await target.boundingBox();assert(box);return {x:box.x+box.width/2,y:box.y+box.height/2};};
 await page.evaluate(()=>window.setBlocked(true));await page.waitForFunction(()=>document.querySelector('[data-testid="live-swap-candidate-vocals-donor0"]')?.getAttribute("aria-disabled")==="true");
 assert.match(await status.innerText(),/Wait to choose/);const a=await location();await page.mouse.click(a.x,a.y);await target.focus();await page.keyboard.press("Enter");
 assert.deepEqual(await count(),{choices:0,opened:0});assert.equal(await search.inputValue(),"Generated source 0");
 await page.evaluate(()=>window.setBlocked(false));await page.waitForFunction(()=>document.querySelector('[data-testid="live-swap-candidate-vocals-donor0"]')?.getAttribute("aria-disabled")!=="true");
 const b=await location();await page.mouse.move(b.x,b.y);await page.mouse.down();await page.evaluate(()=>window.setBlocked(true));
 await page.waitForFunction(()=>document.querySelector('[data-testid="live-swap-candidate-vocals-donor0"]')?.getAttribute("aria-disabled")==="true");
 await page.evaluate(()=>window.setBlocked(false));await page.waitForFunction(()=>document.querySelector('[data-testid="live-swap-candidate-vocals-donor0"]')?.getAttribute("aria-disabled")!=="true");
 await page.mouse.up();assert.deepEqual(await count(),{choices:0,opened:0});assert.match(await status.innerText(),/Choose the donor again/);
 await page.evaluate(()=>window.holdChoice=true);await target.click();await page.waitForFunction(()=>typeof window.releaseChoice==="function");
 await page.evaluate(()=>window.setBlocked(true));await page.waitForFunction(()=>document.querySelector('[data-testid="live-swap-candidate-vocals-donor0"]')?.getAttribute("aria-disabled")==="true");
 await page.evaluate(()=>window.setBlocked(false));await page.waitForFunction(()=>document.querySelector('[data-testid="live-swap-candidate-vocals-donor0"]')?.getAttribute("aria-disabled")!=="true");
 await page.evaluate(()=>{window.holdChoice=false;window.releaseChoice();});
 await page.waitForFunction(()=>document.querySelector('[data-testid="live-swap-clock-choice-status"]')?.textContent.includes("Choose the donor again"));
 assert.deepEqual(await count(),{choices:1,opened:0},"completed recovery invalidates suspended async review even after readiness returns");
 await target.click();await page.getByTestId("staged-donor-entry-slider").waitFor();assert.deepEqual(await count(),{choices:2,opened:1});
 // Existing selected-donor controls must honor the same guard.
 await page.reload();await target.waitFor();await page.evaluate(()=>window.setSelected(true));
 const oldSlider=page.getByTestId("vocal-entry-time-slider"),oldApply=page.getByTestId("button-apply-vocal-entry"),oldAuto=page.getByTestId("button-auto-vocal-entry");
 await oldSlider.fill("2000");await page.evaluate(()=>window.setBlocked(true));await page.waitForFunction(()=>document.querySelector('[data-testid="button-apply-vocal-entry"]')?.getAttribute("aria-disabled")==="true");
 for(const button of [oldApply,oldAuto]){await button.focus();await page.keyboard.press("Enter");const box=await button.boundingBox();assert(box);await page.mouse.click(box.x+box.width/2,box.y+box.height/2);}
 assert.deepEqual(await page.evaluate(()=>window.oldApplies),[]);
 await page.evaluate(()=>window.setBlocked(false));await page.waitForFunction(()=>document.querySelector('[data-testid="button-auto-vocal-entry"]')?.getAttribute("aria-disabled")!=="true");
 await oldAuto.click();assert.deepEqual(await page.evaluate(()=>window.oldApplies),[null]);
 console.log("PICKER_AUTHORITY_GESTURE_PASS blocked pointer/keyboard, invalidated down/up and async review, old Apply/Auto, fresh trusted review, typed search preserved");
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
