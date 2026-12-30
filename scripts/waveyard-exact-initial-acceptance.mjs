import assert from "node:assert/strict";
import {describeExactWitnessMismatch} from "./waveyard-exact-witness-diagnostics.mjs";

// Generated diagnostic only. Tap the independent role buses into one
// silent worklet capture; every sample shares the same AudioContext frame.
export async function synchronousExactWitness(page,types,markerSample) {
  const proof=await page.evaluate(async(required)=>{
    const lanes=[...document.querySelectorAll('[data-role="current"] audio')],graphs=lanes.map((lane,i)=>{
      const src=window.audioProbe.sources.find(x=>x.probeMediaElement===lane&&x.probeConnections?.length);
      const gate=src.probeConnections.find(x=>x instanceof GainNode),bus=gate.probeConnections.find(x=>x instanceof GainNode);
      return {lane,bus,src,i};
    });
    const c=graphs[0].src.context, origin=window.__ordinarySharedProof;
    const code=`class Capture extends AudioWorkletProcessor{constructor(){super();this.buf=Array.from({length:${required}},()=>new Float32Array(2048));this.n=0;this.first=0;this.blocks=[];}process(inputs){const a=inputs[0];if(a.length!==${required}){this.port.postMessage({missing:{first:currentFrame,channels:a.length,frames:a[0]?.length??0}});return true;}if(this.n===0)this.first=currentFrame;this.blocks.push({first:currentFrame,frames:a[0].length});for(let ch=0;ch<${required};ch++)this.buf[ch].set(a[ch],this.n);this.n+=a[0].length;if(this.n>=2048){const data=this.buf.map(x=>x.buffer);this.port.postMessage({first:this.first,blocks:this.blocks,planes:data},data);this.blocks=[];this.buf=Array.from({length:${required}},()=>new Float32Array(2048));this.n=0;}return true;}}registerProcessor("native-sync-witness",Capture);`;
    const url=URL.createObjectURL(new Blob([code],{type:"text/javascript"}));await c.audioWorklet.addModule(url);URL.revokeObjectURL(url);
    const merge=c.createChannelMerger(required),w=new AudioWorkletNode(c,"native-sync-witness",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCount:required,channelCountMode:"explicit",channelInterpretation:"discrete"}),silent=c.createGain();silent.gain.value=0;
    const rows=[],missing=[];w.port.onmessage=e=>{const base=e.data;if(base.missing){missing.push(base.missing);return;}rows.push({first:base.first,blocks:base.blocks,planes:base.planes.map(b=>{const a=new Uint8Array(b);let s="";for(let i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s);})});};
    merge.connect(w);w.connect(silent);silent.connect(c.destination);for(const g of graphs)g.bus.connect(merge,0,g.i);
    try{await new Promise(r=>setTimeout(r,3600));return {rows,missing,rate:c.sampleRate,origin,
      diagnostic:{context:c.currentTime,state:c.state,pressed:document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed"),
      status:document.querySelector('[data-testid="native-pcm-status"]')?.dataset.clock,
      native:graphs.map(g=>({asset:window.audioProbe.assetUrl(g.lane),time:g.lane.currentTime,paused:g.lane.paused,gate:g.src.probeConnections.find(n=>n instanceof GainNode)?.gain.value})),
      nodes:window.audioProbe.buffers.filter(n=>n.initialPlaneWitness?.channels===required*2||n.buffer?.numberOfChannels===required*2)
        .map(n=>({scheduledWhen:n.scheduledWhen,startedOffset:n.startedOffset,stopCount:n.stopCount??0,frames:n.buffer?.length??null,initial:n.initialPlaneWitness?{at:n.initialPlaneWitness.at,channels:n.initialPlaneWitness.channels}:null})),
      alerts:[...document.querySelectorAll('[role="alert"]')].map(n=>n.textContent)}
    };}
    finally{for(const g of graphs)g.bus.disconnect(merge,0,g.i);merge.disconnect();w.disconnect();silent.disconnect();w.port.close();}
  },types.length);
  assert.equal(proof.rate,44100);assert.ok(proof.origin&&proof.rows.length>=40,"synchronous actual source windows required");
  let peakError=0,minRms=Infinity,commonOffset=null,firstDiagnostic=null;
  for(const [rowIndex,row] of proof.rows.entries()){
    const frame=proof.origin.frame+Math.round(row.first-proof.origin.origin*44100);
    const pcm=row.planes.map(s=>{const b=Buffer.from(s,"base64");return new Float32Array(b.buffer,b.byteOffset,b.byteLength/4);});
    // Allow a single context frame of scheduling rounding, never different
    // offsets per role or a different offset from one window to the next.
    const candidateOffsets=commonOffset===null?[-1,0,1]:[commonOffset];
    const matched=candidateOffsets.find(offset=>pcm.every((plane,ch)=>[0,16,1024].every(i=>{const q=markerSample(frame+offset+i,ch);return Math.abs(plane[i]-(q<0?q/32768:q/32767))<1e-6;})));
    if(matched===undefined)console.error("EXACT_INITIAL_SYNCHRONOUS_MISMATCH",JSON.stringify({stage:"origin",rowIndex,first:row.first,frame,commonOffset,prior:proof.rows[rowIndex-1]?.first??null,next:proof.rows[rowIndex+1]?.first??null,missing:proof.missing,graph:proof.diagnostic,...describeExactWitnessMismatch(pcm,frame,markerSample,commonOffset,row.blocks)}));
    assert.notEqual(matched,undefined,"every actual role must share the scheduled source origin");commonOffset=matched;
    let rowPeak=0,rowMinRms=Infinity;
    for(const [ch,plane] of pcm.entries()){
      let energy=0;for(const [i,v] of plane.entries()){const q=markerSample(frame+commonOffset+i,ch),expected=q<0?q/32768:q/32767;peakError=Math.max(peakError,Math.abs(v-expected));rowPeak=Math.max(rowPeak,Math.abs(v-expected));energy+=v*v;}minRms=Math.min(minRms,Math.sqrt(energy/plane.length));rowMinRms=Math.min(rowMinRms,Math.sqrt(energy/plane.length));
    }
    if(firstDiagnostic===null&&(rowPeak>=1e-5||rowMinRms<=.04))firstDiagnostic={stage:"samples",rowIndex,first:row.first,frame,commonOffset,rowPeak,rowMinRms,prior:proof.rows[rowIndex-1]?.first??null,next:proof.rows[rowIndex+1]?.first??null,missing:proof.missing,graph:proof.diagnostic,...describeExactWitnessMismatch(pcm,frame,markerSample,commonOffset,row.blocks)};
  }
  if(firstDiagnostic)console.error("EXACT_INITIAL_SYNCHRONOUS_MISMATCH",JSON.stringify(firstDiagnostic));
  assert.ok(peakError<1e-5&&minRms>.04,"all captured actual PCM samples, not clocks alone, must match source without gaps");
  console.log("EXACT_INITIAL_SYNCHRONOUS",JSON.stringify({roles:types.length,windows:proof.rows.length,frames:proof.rows.length*2048,peakError,minRms,commonOffset}));
}

export async function runExactInitialAcceptance({page,currentDeck,play,types,session,sessionId,assetRequestTrace,traceStart=0,capture,verifySharedRecovery,markerSample,setRejectRecoveryRange,setSessionRateInPage,mode,mobileBrowserEmulation}){
 const baseline=()=>page.evaluate(()=>window.audioProbe.buffers.length);
 const ready=()=>page.waitForFunction(()=>document.querySelector('[data-testid="native-pcm-status"][data-clock="shared"]')&&document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="true",null,{timeout:10000});
 const trackNativeCalls=()=>page.evaluate(()=>{const rows=[...document.querySelectorAll('[data-role="current"] audio')].map(element=>({element,loads:0,plays:0,seeks:[]}));const d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"currentTime");for(const r of rows){const load=r.element.load,start=r.element.play;r.element.load=function(){r.loads++;return load.call(this);};r.element.play=function(){r.plays++;return start.call(this);};Object.defineProperty(r.element,"currentTime",{configurable:true,get(){return d.get.call(this);},set(v){r.seeks.push(v);d.set.call(this,v);}});}window.__initialExactCalls={finish(){return rows.map(r=>{delete r.element.load;delete r.element.play;delete r.element.currentTime;return {asset:window.audioProbe.assetUrl(r.element),loads:r.loads,plays:r.plays,seeks:r.seeks};})}};});
 const assertNoNative=async()=>{const calls=await page.evaluate(()=>window.__initialExactCalls.finish());assert.ok(calls.length===types.length&&calls.every(r=>r.loads===0&&r.plays===0&&r.seeks.length===0),"initial exact play must avoid HTML decoder starts, reloads and seeks");const trace=assetRequestTrace.slice(traceStart).filter(r=>/^a-(vocals|drums|bass|other|guitar|piano)$/.test(r.id));assert.ok(trace.some(r=>r.nativeExactRange&&r.range));assert.equal(trace.filter(r=>!r.nativeExactRange).length,0,"untouched current exact bank must not issue native/whole-blob requests");console.log("EXACT_INITIAL_NATIVE_CALLS",JSON.stringify({calls,requests:trace.length,largestRange:Math.max(...trace.map(r=>{const [a,b]=r.range.replace("bytes=","").split("-").map(Number);return b-a+1;}))}));};
 if(["unverified","optout","rate","key"].includes(mode)){
  if(mode==="rate"||mode==="key"){
   const preloaded=await page.evaluate(()=>({sources:[...document.querySelectorAll('[data-role="current"] audio')].map(a=>({src:a.getAttribute("src"),preload:a.preload,ready:a.readyState,rate:a.playbackRate})),verifiedDisabled:document.querySelector('[data-testid="verified-original-clock"]')?.disabled??null}));
   assert.ok(preloaded.verifiedDisabled&&preloaded.sources.length===types.length&&preloaded.sources.every(a=>a.src&&a.preload==="auto"&&a.ready>=2),"preselected transform must use real native preload");
   if(mode==="rate")assert.ok(preloaded.sources.every(a=>Math.abs(a.rate-1.2)<.001));
   console.log("EXACT_INITIAL_PRESELECTED_TRANSFORM_PRELOAD",JSON.stringify({mode,preloaded}));
  }
  await play.click();await page.waitForFunction(()=>[...document.querySelectorAll('[data-role="current"] audio')].every(a=>!a.paused)&&document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="true",null,{timeout:10000});const proof=await capture();assert.ok(proof.rows.filter(r=>r.every(x=>!x.paused&&x.rms>=.003&&x.gate===1)).length>=6);assert.equal(assetRequestTrace.filter(r=>r.nativeExactRange).length,0);console.log("UNVERIFIED_INITIAL_NATIVE_FALLBACK_PASS");return false;
 }
 await trackNativeCalls();
 if(mode==="fallback"){
  setRejectRecoveryRange(true);await play.click();await page.waitForFunction(()=>document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="false"&&[...document.querySelectorAll('[role="alert"]')].some(n=>/Exact original stem clock could not be prepared/.test(n.textContent??"")),null,{timeout:10000});
  await page.waitForTimeout(150);const refusal=await capture();assert.ok(refusal.rows.every(r=>r.every(m=>m.paused&&m.rms<.001)));setRejectRecoveryRange(false);
 }
 const firstBaseline=await baseline(),began=Date.now();await play.click();await ready();console.log("EXACT_INITIAL_START_MS",Date.now()-began);await verifySharedRecovery(0,0,0,firstBaseline);
 if(mode==="fallback"){
  await assertNoNative();if(!mobileBrowserEmulation){
   await setSessionRateInPage(page,1.2);await page.waitForFunction(()=>document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="true"&&!document.querySelector('[data-testid="native-pcm-status"][data-clock="shared"]')&&[...document.querySelectorAll('[data-role="current"] audio')].every(a=>!a.paused&&Math.abs(a.playbackRate-1.2)<.001),null,{timeout:10000});const native=await capture();console.log("EXACT_INITIAL_TRANSFORM_NATIVE_PROOF",JSON.stringify(native.rows));assert.ok(native.rows.filter(r=>r.every(x=>!x.paused&&x.rms>=.003&&x.gate===1)).length>=6,"explicit transformed fallback must have audible native roles");
  }
  console.log("EXACT_INITIAL_REFUSAL_RETRY_FALLBACK_PASS");return false;
 }
 await synchronousExactWitness(page,types,markerSample);
 const pausedSave=page.waitForResponse(response=>response.url().endsWith(`/api/library/sessions/${sessionId}/state`)&&response.request().method()==="PUT");await play.click();await pausedSave;await page.waitForFunction(()=>document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="false");
 await page.waitForTimeout(150);const quiet=await capture();assert.ok(quiet.rows.every(r=>r.every(x=>x.rms<.001&&x.paused)));const pausedCue=session.positionSeconds;assert.ok(pausedCue>0);
 const resumeBaseline=await baseline(),warmStart=Date.now();await play.click();await ready();console.log("EXACT_INITIAL_WARM_START_MS",Date.now()-warmStart);await verifySharedRecovery(pausedCue,pausedCue,pausedCue,resumeBaseline);
 const seekBaseline=await baseline();await currentDeck.getByTestId("seek-deck-0").fill("8");const expected=types.flatMap((_,i)=>{const n=markerSample(8*44100,i),v=n<0?n/32768:n/32767;return [v,v];});
 await page.waitForFunction(({base,expected})=>document.querySelector('[data-testid="native-pcm-status"][data-clock="shared"]')&&window.audioProbe.buffers.slice(base).some(n=>n.initialPlaneWitness?.channels===expected.length&&expected.every((v,i)=>Math.abs(n.initialPlaneWitness.first[i][0]-v)<1e-6)),{base:seekBaseline,expected},{timeout:10000});await verifySharedRecovery(8,8,8,seekBaseline);
 await assertNoNative();return true;
}
