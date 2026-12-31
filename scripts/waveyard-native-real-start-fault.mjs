
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { summarizeGeneratedNativeStartup } from "./waveyard-native-startup-trace-summary.mjs";
import {synchronousExactWitness} from "./waveyard-exact-initial-acceptance.mjs";
import {classifyNativeStartupFault} from "./waveyard-native-startup-fault-classification.mjs";

let diagnosticSequence = 0;

// Generated diagnostic only. The existing source graph is tapped, never
// reopened or forced to resume. Native properties and calls retain semantics.
export async function runActualNativeStartup({page,currentDeck,play,types,assetRequestTrace,capture,verifySharedRecovery,markerSample,mode,session,requestedCue=0,allowHealthy=false}){
  const pref=page.getByTestId("verified-original-clock");
  const prefValue=await page.evaluate(()=>localStorage.getItem("waveyard-exact-original-clock-v1"));
  assert.notEqual(prefValue,"1");
  if(mode!=="unverified"){await pref.waitFor();assert.equal(await pref.getAttribute("aria-pressed"),"false");}
  assert.equal(session.positionSeconds??0,requestedCue,"requested source cue is the persisted original position");
  assert.ok(allowHealthy||requestedCue===0,"legacy actual startup fault controls remain fresh cue-zero only");
  assert.equal(assetRequestTrace.filter(x=>x.nativeExactRange).length,0);
  const base=await page.evaluate(()=>window.audioProbe.buffers.length);
  await page.evaluate(()=>{
    const lanes=Array.from(document.querySelectorAll('[data-role="current"] audio'));
    const proto=HTMLMediaElement.prototype,d=Object.getOwnPropertyDescriptor(proto,"currentTime");
    const rows=[],calls=[],requests=[],meters=new Map(),listeners=[];
    let click=null,stopped=false;
    const sourceId=a=>window.audioProbe.assetUrl(a).split("/").at(-1);
    const clockPanel=()=>document.querySelector('[data-testid="native-pcm-status"]')?.dataset.clock??null;
    const btn=()=>document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed");
    const alerts=()=>Array.from(document.querySelectorAll('[role="alert"]')).map(n=>n.textContent);
    const firstPlay=new Map();
    function refresh(){
      for(const a of lanes){
        if(meters.has(a))continue;
        const source=window.audioProbe.sources.find(s=>s.probeMediaElement===a&&s.probeConnections?.length);
        const gate=source?.probeConnections.find(n=>n instanceof GainNode);
        const bus=gate?.probeConnections.find(n=>n instanceof GainNode);
        if(!source||!gate||!bus)continue;
        const c=source.context,m=c.createAnalyser(),sink=c.createGain();
        m.fftSize=1024;sink.gain.value=0;
        bus.connect(m);m.connect(sink);sink.connect(c.destination);
        meters.set(a,{gate,bus,c,m,sink});
      }
    }
    function mark(kind){
      refresh();
      const row={kind,at:performance.now(),click,pressed:btn(),status:clockPanel(),alerts:alerts(),marks:lanes.map(a=>{
        const g=meters.get(a),id=sourceId(a),lane=["vocals","drums","bass","other","guitar","piano"].indexOf(id.split("-").at(-1));
        if(!g)return {id,lane,context:null,gate:null,rms:null,t:null,paused:a.paused,ready:a.readyState,seeking:a.seeking,ended:a.ended,dom:d.get.call(a),play:firstPlay.get(a)??null};
        const pcm=new Float32Array(g.m.fftSize);g.m.getFloatTimeDomainData(pcm);
        const rms=Math.sqrt(pcm.reduce((sum,v)=>sum+v*v,0)/pcm.length),z=[];
        for(let i=1;i<pcm.length;i++)if(pcm[i-1]<=0&&pcm[i]>0)z.push(i-1-pcm[i-1]/(pcm[i]-pcm[i-1]));
        const f=z[0],l=z.at(-1),hz=(z.length-1)*g.c.sampleRate/(l-f);
        const t=z.length>=5?(hz-(400+lane*80))/250+(1023/2-(f+l)/2)/g.c.sampleRate:null;
        return {id,lane,context:g.c.currentTime,contextState:g.c.state,rate:g.c.sampleRate,gate:g.gate.gain.value,rms,t,paused:a.paused,ready:a.readyState,seeking:a.seeking,ended:a.ended,dom:d.get.call(a),play:firstPlay.get(a)??null};
      })};
      rows.push(row);return row;
    }
    const clickHandler=e=>{if(e.target.closest('[data-testid="session-play"]')&&click===null){click=performance.now();mark("user-dispatch");}};
    document.addEventListener("click",clickHandler,true);
    const originalFetch=window.fetch;
    window.fetch=function(...args){
      const u=typeof args[0]==="string"?args[0]:args[0]?.url??"";
      if(String(u).includes("nativeRecovery=")){
        const parsed=new URL(u,location.href);
        const row=mark("exact-fetch");requests.push({at:row.at,id:parsed.pathname.split("/").at(-1),row});
      }
      return originalFetch.apply(this,args);
    };
    for(const [i,a] of lanes.entries()){
      const original={play:a.play,pause:a.pause,load:a.load};
      for(const name of ["play","pause","load"]){
        a[name]=function(...args){
          const before=mark("before-"+name),m=meters.get(this);
          calls.push({name,i,at:before.at,dom:d.get.call(this),context:m?.c.currentTime??null,status:clockPanel()});
          if(name==="play"&&!firstPlay.has(this))firstPlay.set(this,{at:before.at,context:m?.c.currentTime??null});
          return original[name].apply(this,args);
        };
      }
      Object.defineProperty(a,"currentTime",{configurable:true,get(){return d.get.call(this);},set(v){const r=mark("before-seek");calls.push({name:"seek",i,at:r.at,dom:d.get.call(this),to:v});d.set.call(this,v);}});
      listeners.push(()=>{for(const name of ["play","pause","load","currentTime"])delete a[name];});
    }
    const timer=setInterval(()=>{if(!stopped)mark("poll");},10);
    mark("armed");
    window.__actualNativeStartup={
      finish(){stopped=true;clearInterval(timer);mark("finished");document.removeEventListener("click",clickHandler,true);window.fetch=originalFetch;for(const remove of listeners)remove();
        for(const g of meters.values()){g.bus.disconnect(g.m);g.m.disconnect();g.sink.disconnect();}
        return {rows,calls,requests,click,roles:lanes.length};}
    };
  });
  // Observe quiet preload with default-native preference still Off.
  await page.waitForTimeout(350);
  await play.click();
  // Real app may start healthy, stop in fail-closed mode, or auto-recover.
  // Do not click again or inject anything to manufacture a failure.
  await page.waitForTimeout(4500);
  const trace=await page.evaluate(()=>window.__actualNativeStartup.finish());
  console.log("ACTUAL_NATIVE_START_TRACE",JSON.stringify(trace));
  assert.equal(trace.roles,types.length);
  assert.ok(Number.isFinite(trace.click)&&trace.calls.filter(c=>c.name==="play").length>=types.length,
    "genuine native dispatch required, not initial exact opt-in");
  const pre=trace.rows.filter(r=>r.at<=trace.click);
  assert.ok(pre.length>=10&&pre.every(r=>r.marks.every(m=>m.paused&&(m.rms===null||m.rms<.001))),
    "native preload must not produce audible output");
  // Include same-source bus state up to that lane's own first true play.
  // null graph is not PCM evidence; require a tap at dispatch for every lane.
  for(const [i,type] of types.entries()){
    const first=trace.calls.find(c=>c.name==="play"&&c.i===i);
    assert.ok(first&&Number.isFinite(first.context),"capture graph before each native play");
    const preLane=trace.rows.filter(r=>r.at<=first.at).map(r=>r.marks.find(m=>m.id==="a-"+type));
    assert.ok(preLane.filter(m=>m?.rms!==null).length>0&&preLane.every(m=>m&&(m.rms===null||m.rms<.001)),
      "no source-bus leak before actual lane dispatch");
  }
  const firstFetch=trace.requests[0]?.at??Infinity;
  const firstNativeDispatch=Math.max(...trace.calls.filter(c=>c.name==="play").reduce((a,c)=>a.some(x=>x.i===c.i)?a:[...a,c],[]).map(c=>c.at));
  const firstStop=trace.rows.find(r=>r.at>firstNativeDispatch&&r.marks.every(m=>m.paused)&&r.alerts.some(a=>/clocks no longer agree/.test(a??"")));
  // Use physical chirp coordinates, not DOM. Reject a late fault after a
  // known-good opening: restarting zero is specifically a startup policy.
  const initialNative=trace.rows.filter(r=>r.at>trace.click&&r.at<firstFetch&&r.at<(firstStop?.at??Infinity)&&r.marks.every(m=>m.play&&m.gate===1&&!m.paused));
  const full=initialNative.filter(r=>r.marks.every(m=>m.rms>=.003&&m.t!==null&&Number.isFinite(m.play.context)&&m.context-m.play.context>=1024/m.rate+.006));
  const phaseSpread=r=>Math.max(...r.marks.map(m=>m.t))-Math.min(...r.marks.map(m=>m.t));
  const lead=m=>m.t-(requestedCue+m.context-m.play.context-512/m.rate);
  const fullBad=full.filter(r=>phaseSpread(r)>.075||r.marks.some(m=>lead(m)>.15));
  // A genuine partially silent bank may never produce an all-role full
  // window. Wait beyond initial decoder warmup and require simultaneous
  // independently audible and silent lanes on this continuous marker.
  const partialBad=initialNative.filter(r=>r.at-firstNativeDispatch>=250&&r.marks.some(m=>m.t!==null&&m.rms>=.003)&&r.marks.some(m=>m.rms!==null&&m.rms<.001)&&r.marks.every(m=>Number.isFinite(m.play.context)&&m.context-m.play.context>=.25));
  const bad=[...new Set([...fullBad,...partialBad])].sort((a,b)=>a.at-b.at).reduce((a,r)=>!a.length||r.marks.every((m,i)=>m.context-a.at(-1).marks[i].context>=1024/m.rate)?[...a,r]:a,[]);
  const good=full.filter(r=>phaseSpread(r)<=.075&&r.marks.every(m=>Math.abs(lead(m))<=.075));
  console.log("ACTUAL_NATIVE_START_CLASSIFICATION",JSON.stringify({nativeRows:initialNative.length,fullRows:full.length,badRows:bad.length,goodRows:good.length,firstStop:firstStop?.at??null,firstFetch:Number.isFinite(firstFetch)?firstFetch:null}));
  // A startup fault can be either an impossible source origin or a measured
  // cross-lane PCM split. Requiring the former alone mislabeled the latter as
  // noncoverage even when the bank had already produced repeated bad windows.
  // Elapsed since user dispatch is deliberately larger than elapsed since
  // actual native Play when checking an impossible origin.
  const firstPause=trace.calls.find(c=>c.name==="pause"&&c.at>firstNativeDispatch);
  const reportedImpossible=firstPause?initialNative.filter(r=>r.at<=firstPause.at&&r.marks.every(m=>m.ready>=2&&!m.seeking&&!m.ended&&Number.isFinite(m.dom)
    &&m.dom>requestedCue+Math.max((r.at-trace.click)/1000,m.context-m.play.context)+.15)):[];
  const startupFault=classifyNativeStartupFault({reportedImpossibleCount:reportedImpossible.length,badRows:bad,firstPauseAt:firstPause?.at});
  const firstFaultAt=startupFault==="impossible-source-origin"?reportedImpossible[0]?.at:bad.find(r=>r.at<=firstPause?.at)?.at;
  // The hosted runner clips each raw trace line. Persist a separate bounded,
  // generated-only summary BEFORE the unchanged strict coverage assertions,
  // including the missing/partial pre-stop cases that need diagnosis most.
  const diagnosticDirectory=process.env.WAVEYARD_NATIVE_STARTUP_DIAGNOSTIC_DIR;
  if(diagnosticDirectory){
    try{
      const summary=summarizeGeneratedNativeStartup({trace,requestedCue,types,firstNativeDispatch,firstPause,firstStop,firstFetch,initialNative,full,fullBad,partialBad,bad,good,reportedImpossible});
      mkdirSync(diagnosticDirectory,{recursive:true});
      const name=`native-${types.length}-${++diagnosticSequence}-${requestedCue===0?"cue-zero":"resume"}.json`;
      writeFileSync(join(diagnosticDirectory,name),`${JSON.stringify(summary,null,2)}\n`);
      console.log("GENERATED_NATIVE_STARTUP_DIAGNOSTIC",JSON.stringify({file:name,counts:summary.counts,rows:summary.rows.length}));
    }catch(error){
      // Diagnostic writing is not an acceptance gate or a reason to skip it.
      console.warn("GENERATED_NATIVE_STARTUP_DIAGNOSTIC_UNAVAILABLE",error?.code??"write-failed");
    }
  }
  // A separate lifecycle mode may genuinely open on native source PCM.
  // It does not count as a native fault pass. Prove the *actual* opening near
  // requested source origin, full native phase and continued advancement.
  // A single plausible DOM report or healthy-looking RMS cannot qualify.
  if(allowHealthy&&!firstPause&&trace.requests.length===0){
    const disjoint=full.reduce((a,r)=>!a.length||r.marks.every((m,i)=>m.context-a.at(-1).marks[i].context>=1024/m.rate)?[...a,r]:a,[]);
    const first=disjoint[0],last=disjoint.at(-1);
    assert.ok(disjoint.length>=9&&bad.length===0&&first.marks.every(m=>m.t>=requestedCue-.075&&m.t<=requestedCue+.15)
      &&disjoint.every(r=>phaseSpread(r)<=.075&&r.marks.every((m,i)=>Math.abs(m.t-first.marks[i].t-(m.context-first.marks[i].context))<=.075))
      &&last.marks.every((m,i)=>m.t-first.marks[i].t>=.2),
      "NONCOVERAGE: no physically verified healthy native opening or actual origin recovery");
    assert.equal(assetRequestTrace.filter(r=>r.nativeExactRange).length,0);
    assert.equal(await play.getAttribute("aria-pressed"),"true");
    assert.equal(await pref.getAttribute("aria-pressed"),"false");
    assert.equal(await page.evaluate(()=>localStorage.getItem("waveyard-exact-original-clock-v1")),prefValue);
    console.log("VERIFIED_LOCAL_HEALTHY_NATIVE_START",JSON.stringify({roles:types.length,requestedCue,windows:disjoint.length,first:first.marks,last:last.marks,actualFaultCoverage:false}));
    return {kind:"healthyNative",cue:requestedCue,faultCoverage:false};
  }
  assert.ok(firstPause,"actual native startup fault never stopped the bank");
  assert.ok(startupFault,"NONCOVERAGE: no impossible source origin or repeated independent PCM clock-split evidence before pause");
  assert.ok(!good.some(r=>r.at<firstFaultAt),"NONCOVERAGE: a previously corroborated opening makes this a later clock fault, not a startup fault");
  assert.ok(trace.calls.filter(c=>c.at>firstNativeDispatch).every(c=>c.name==="pause"),"native origin failure must not seek, load or restart native decoders");
  console.log("ACTUAL_NATIVE_START_FAULT_CLASSIFIED",JSON.stringify({cause:startupFault,firstImpossible:reportedImpossible[0]??null,firstMeasuredBad:bad.find(r=>r.at<=firstPause.at)??null,firstPause,pcmBadWindows:bad.length}));
  // This intentionally fails if the DOM guard does not recognize a physical
  // source skip. We must never treat unanimous wrong DOM as safe progress.
  assert.ok(firstStop||trace.requests[0]?.row.marks.every(m=>m.paused&&m.gate===0),"physical fault must trigger existing strict stop, not continue silently");
  if(mode==="unverified"){
    assert.equal(trace.requests.length,0);assert.equal(assetRequestTrace.filter(r=>r.nativeExactRange).length,0);
    const quiet=await capture();assert.ok(quiet.rows.every(row=>row.every(m=>m.paused&&m.rms<.001)));
    const refusal=await page.evaluate(()=>({button:document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")??null,
      pcm:document.querySelector('[data-testid="native-pcm-status"]')?.dataset.clock??null,
      text:[...document.querySelectorAll('[role="alert"]')].map(n=>n.textContent??"").concat(document.querySelector('[data-testid="session-status"]')?.textContent??"")}));
    assert.ok(refusal.button==="false"&&refusal.pcm===null,
      "without verified local PCM, the player must remain stopped instead of inventing a source clock");
    assert.ok(refusal.text.some(s=>/clock|stem/i.test(s)),"fail-closed refusal must be visible to the user");
    console.log("ACTUAL_NATIVE_START_UNVERIFIED_FAIL_CLOSED_PASS");return;
  }
  assert.ok(trace.requests.length>0,"strict real startup fault did not start automatic exact recovery");
  const first=trace.requests[0].row;
  assert.ok(first.marks.every(m=>m.paused&&m.gate===0),
    "all native lanes paused and gated before first verified local range fetch");
  assert.ok(bad.every(r=>r.at<first.at));
  assert.ok(trace.calls.filter(c=>c.at>=first.at).every(c=>c.name==="pause"),
    "never reopen native decoders or seek to a guessed correction during shared recovery");
  assert.equal(await pref.getAttribute("aria-pressed"),"false");assert.equal(await page.evaluate(()=>localStorage.getItem("waveyard-exact-original-clock-v1")),prefValue);
  assert.match(await currentDeck.getByTestId("native-pcm-status").innerText(),/Recovered from native stem clock disagreement/);
  const exact=assetRequestTrace.filter(r=>r.nativeExactRange);
  assert.ok(exact.length>types.length&&exact.every(r=>r.responseStatus===206&&/^bytes=\d+-\d+$/.test(r.range??"")&&Number(r.range.split("-")[1])-Number(r.range.split("=")[1].split("-")[0])+1<=352800));
  assert.deepEqual([...new Set(exact.map(r=>r.id))].sort(),types.map(t=>"a-"+t).sort());
  await verifySharedRecovery(requestedCue,requestedCue,requestedCue,base);
  await synchronousExactWitness(page,types,markerSample);
  console.log(requestedCue===0?"ACTUAL_NATIVE_START_AUTOMATIC_EXACT_CUE_ZERO_PASS":"ACTUAL_NATIVE_START_AUTOMATIC_EXACT_CUE_PASS",JSON.stringify({roles:types.length,rangeRequests:exact.length,prefValue,requestedCue}));
  return {kind:"recovered",cue:requestedCue,faultCoverage:true};
}
