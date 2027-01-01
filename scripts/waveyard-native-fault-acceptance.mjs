import assert from 'node:assert/strict';
import {synchronousExactWitness} from './waveyard-exact-initial-acceptance.mjs';

// A diagnostic native clock report fault is not proof of decoded PCM fault.
// The real generated waveforms play first; only the existing authority guard
// may initiate the bounded local exact recovery. Never set the preference.
export async function runNativeFaultRecovery({page,currentDeck,play,types,assetRequestTrace,capture,verifySharedRecovery,markerSample,setRejectRecoveryRange,armRecoveryDelay,delayDonor,mode,session,sessionId,engineName}){
 const pref=page.getByTestId('verified-original-clock'),prefValue=await page.evaluate(()=>localStorage.getItem('waveyard-exact-original-clock-v1'));
  const prefVisible=await pref.count()===1;
  assert.notEqual(prefValue,'1');
  // This explicit source-clock control is WebKit-only. Firefox still proves
  // that ordinary native playback stays default-Off and recovers without it.
  if(engineName==='webkit'){assert.ok(prefVisible);assert.equal(await pref.getAttribute('aria-pressed'),'false');}
  else assert.equal(prefVisible,false);
 await play.click();await page.waitForFunction(()=>document.querySelector('[data-testid="session-play"]')?.getAttribute('aria-pressed')==='true'&&[...document.querySelectorAll('[data-role="current"] audio')].every(a=>!a.paused),null,{timeout:10000});
 const native=await capture();const audible=native.rows.filter(row=>row.every(x=>!x.paused&&x.rms>=.003&&x.gate===1&&x.t!==null));
 console.log('FAULT_RECOVERY_NATIVE_BASELINE',JSON.stringify({rows:native.rows}));
 assert.ok(audible.length===native.rows.length&&audible.length>=9&&audible.every(row=>Math.max(...row.map(x=>x.t))-Math.min(...row.map(x=>x.t))<=.075)&&audible.at(-1).every((x,i)=>x.t-audible[0][i].t>=.20),'actual native phase baseline required before injected clock fault');
 assert.equal(assetRequestTrace.filter(x=>x.nativeExactRange).length,0,'healthy default-Off native playback must not use exact source ranges');
 if(mode==='refusal')setRejectRecoveryRange(true);if(mode==='cancel')armRecoveryDelay();
 if(mode==='picker'){
  await currentDeck.getByTestId('open-live-swap-vocals').click();
  await currentDeck.getByTestId('live-swap-candidate-vocals-b').waitFor();
  armRecoveryDelay();
 }
 if(mode==='donor'){
  await currentDeck.getByTestId('open-live-swap-vocals').click();await currentDeck.getByTestId('live-swap-candidate-vocals-b').click();
  const manual=currentDeck.getByTestId('staged-donor-entry-slider');await manual.waitFor();await manual.fill('0');assert.equal(session.swaps.length,0);
  delayDonor();const saved=page.waitForResponse(r=>r.url().endsWith('/swaps')&&r.request().method()==='POST');await currentDeck.getByTestId('button-apply-manual-entry').click();assert.ok((await saved).ok());
  assert.equal(session.swaps.find(x=>x.stemType==='vocals')?.toTrackId,'b');
 }
 const start=await page.evaluate(()=>{
  const lanes=[...document.querySelectorAll('[data-role="current"] audio')],d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
  const base=d.get.call(lanes[0]),initial=lanes.map(a=>d.get.call(a)),began=performance.now(),writes=[],loads=[],plays=[];
  for(const [i,e]of lanes.entries()){
   const l=e.load,p=e.play;e.load=function(){loads.push(i);return l.call(this);};e.play=function(){plays.push(i);return p.call(this);};
   Object.defineProperty(e,'currentTime',{configurable:true,get(){const step=Math.floor((performance.now()-began)/40),offset=(lanes.length===4?(step%2===0?[0,.08,.16,.24]:[0,.08,.20,.28]):(step%2===0?[0,.04,.08,.16,.20,.24]:[0,.04,.08,.20,.24,.28]))[i];return base+step*.04+offset;},set(v){writes.push({i,v});d.set.call(this,v);}});
  }
  const rows=[];const timer=setInterval(()=>rows.push({at:performance.now()-began,actual:lanes.map(a=>d.get.call(a)),reported:lanes.map(a=>a.currentTime),paused:lanes.map(a=>a.paused),status:document.querySelector('[data-testid="native-pcm-status"]')?.dataset.clock??null,pressed:document.querySelector('[data-testid="session-play"]')?.getAttribute('aria-pressed')}),25);
  window.__nativeFault={hasStopped(){return rows.some(row=>row.paused.every(Boolean));},finish(){clearInterval(timer);for(const e of lanes){delete e.currentTime;delete e.load;delete e.play;}return {rows,writes,loads,plays};}};
  return {initial,base,bufferBase:window.audioProbe.buffers.length};
 });
 if(mode==='donor')assert.equal(start.bufferBase,0,'saved fixture donor has not scheduled any buffer when the fault starts');
 const shared=()=>page.waitForFunction(()=>document.querySelector('[data-testid="native-pcm-status"][data-clock="shared"]')&&document.querySelector('[data-testid="session-play"]')?.getAttribute('aria-pressed')==='true',null,{timeout:12000});
 if(mode==='picker'){
  await page.waitForFunction(()=>document.querySelector('[data-testid="native-pcm-status"][data-clock="preparing"]'),null,{timeout:3000});
  const candidate=currentDeck.getByTestId('live-swap-candidate-vocals-b');
  const before=await candidate.evaluate(e=>({disabled:e.disabled,ariaDisabled:e.getAttribute('aria-disabled'),clock:document.querySelector('[data-testid="native-pcm-status"]')?.dataset.clock}));
  const box=await candidate.boundingBox();assert.ok(box,'candidate remains visible during exact clock recovery');
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();await page.mouse.up();
  const during=await page.evaluate(()=>({review:!!document.querySelector('[data-testid="staged-donor-entry-slider"]'),clock:document.querySelector('[data-testid="native-pcm-status"]')?.dataset.clock}));
  console.log('NATIVE_FAULT_PICKER_INTERACTION',JSON.stringify({before,during,swaps:session.swaps.length}));
  assert.equal(before.clock,'preparing');assert.equal(during.clock,'preparing');
  assert.ok(before.disabled||before.ariaDisabled==='true','candidate must announce unavailable selection during exact clock recovery');
  assert.equal(during.review,false,'recovery interaction must not silently stage another donor');
  assert.equal(session.swaps.length,0);
  await shared();
 }else if(mode==='cancel'){
  await page.waitForFunction(()=>document.querySelector('[data-testid="native-pcm-status"][data-clock="preparing"]'),null,{timeout:3000});
  await play.click();await page.waitForFunction(()=>document.querySelector('[data-testid="session-play"]')?.getAttribute('aria-pressed')==='false');await page.waitForTimeout(2200);
 }else if(mode==='refusal'||mode==='unverified'){
  await page.waitForFunction(wantRefusal=>document.querySelector('[data-testid="session-play"]')?.getAttribute('aria-pressed')==='false'&&[...document.querySelectorAll('[role="alert"]')].some(n=>wantRefusal?/Exact original stem recovery failed/.test(n.textContent??''):/The stem clocks no longer agree/.test(n.textContent??'')),mode==='refusal',{timeout:12000});
 }else await shared();
 // The error/pressed render can reach the test before the next 25 ms
 // trace tick. Require the actual all-native pause observation rather than
 // destroying its sampler on that UI state change. The original strict
 // 500–1300 ms stop deadline below is unchanged.
 await page.waitForFunction(()=>window.__nativeFault.hasStopped(),null,{timeout:500});
 const fault=await page.evaluate(()=>window.__nativeFault.finish());console.log('NATIVE_FAULT_RECOVERY_TRACE',JSON.stringify({mode,start,...fault}));
 assert.ok(fault.rows.length>=15&&fault.rows.some(r=>r.paused.every(Boolean)),'native fault must be bounded and stop the bank');
 const stopped=fault.rows.find(r=>r.paused.every(Boolean));assert.ok(stopped.at>=500&&stopped.at<=1300,'preserve existing sustained authority-loss deadline');
 assert.deepEqual(fault.writes,[]);assert.deepEqual(fault.plays,[]);assert.deepEqual(fault.loads,[]);
 if(mode==='unverified'){
  assert.equal(assetRequestTrace.filter(x=>x.nativeExactRange).length,0);const proof=await capture();assert.ok(proof.rows.every(row=>row.every(x=>x.paused&&x.rms<.001)), 'without verified local capability remain silent');console.log('NATIVE_FAULT_UNVERIFIED_FAIL_CLOSED_PASS');return false;
 }
 if(mode==='refusal'||mode==='cancel'){
  if(mode==='refusal')assert.ok(assetRequestTrace.some(x=>x.nativeExactRange&&x.id==='a-other'&&x.responseStatus===422),'exact bound source refusal required');
  const proof=await capture();assert.ok(proof.rows.every(row=>row.every(x=>x.paused&&x.rms<.001)),'cancelled/refused automatic retry must remain silent');
  if(prefVisible)assert.equal(await pref.getAttribute('aria-pressed'),'false');
  setRejectRecoveryRange(false);const bufferBase=await page.evaluate(()=>window.audioProbe.buffers.length);await play.click();await shared();await verifySharedRecovery(Math.min(...start.initial)-.25,Math.max(...start.initial)+.25,undefined,bufferBase);console.log(`NATIVE_FAULT_${mode.toUpperCase()}_EXPLICIT_RETRY_PASS`);return false;
 }
 const cue=await verifySharedRecovery(Math.min(...start.initial)-.25,Math.max(...start.initial)+.25,undefined,start.bufferBase);
 await synchronousExactWitness(page,types,markerSample);
 if(mode==='picker'){
  const candidate=currentDeck.getByTestId('live-swap-candidate-vocals-b');
  assert.equal(await candidate.getAttribute('aria-disabled')==='true'||await candidate.isDisabled(),false);
  await candidate.click();
  const manual=currentDeck.getByTestId('staged-donor-entry-slider');await manual.waitFor();await manual.fill('0');
  assert.equal(session.swaps.length,0,'explicit review must not implicitly commit a donor');
  const saved=page.waitForResponse(r=>r.url().endsWith('/swaps')&&r.request().method()==='POST');
  await currentDeck.getByTestId('button-apply-manual-entry').click();assert.ok((await saved).ok());
  assert.equal(session.swaps.find(x=>x.stemType==='vocals')?.toTrackId,'b');
  console.log('NATIVE_FAULT_PICKER_RECOVERED_REVIEW_PASS');
 }
 if(mode==='donor'||mode==='picker'){
  await currentDeck.getByTestId('restore-live-swap-vocals').waitFor();
  // A real donor oscillator must reach its actual audio graph after the
  // recipient's automatic failure recovery, not merely be saved/decoded.
  await page.waitForFunction(base=>window.audioProbe.buffers.slice(base).some(n=>n.buffer?.numberOfChannels<=2&&n.buffer?.duration>=7&&n.buffer?.duration<=9.5&&n.inputNode?.gain?.value>.03&&!(n.stopCount??0)),start.bufferBase,{timeout:15000});
  const donor=await page.evaluate(async(base)=>{
   const n=window.audioProbe.buffers.slice(base).find(n=>n.buffer?.numberOfChannels<=2&&n.buffer?.duration>=7&&n.buffer?.duration<=9.5&&n.inputNode?.gain?.value>.03&&!(n.stopCount??0));if(!n)throw Error('Missing live donor graph');const c=n.context,m=c.createAnalyser(),sink=c.createGain();m.fftSize=2048;sink.gain.value=0;n.inputNode.connect(m);m.connect(sink);sink.connect(c.destination);const rows=[];try{for(let i=0;i<8;i++){await new Promise(r=>setTimeout(r,40));const x=new Float32Array(2048);m.getFloatTimeDomainData(x);const rms=Math.sqrt(x.reduce((s,v)=>s+v*v,0)/x.length),z=[];for(let j=1;j<x.length;j++)if(x[j-1]<=0&&x[j]>0)z.push(j-1-x[j-1]/(x[j]-x[j-1]));rows.push({rms,hz:(z.length-1)*c.sampleRate/(z.at(-1)-z[0]),gain:n.inputNode.gain.value});}return rows;}finally{n.inputNode.disconnect(m);m.disconnect();sink.disconnect();}
  },start.bufferBase);console.log('NATIVE_FAULT_PENDING_DONOR_AUDIO',JSON.stringify(donor));assert.ok(donor.filter(r=>r.rms>=.003&&r.gain>.03&&r.hz>=210&&r.hz<=250).length>=6,'saved native-tempo fixture donor must be audibly present in its graph');assert.equal(session.swaps.find(x=>x.stemType==='vocals')?.toTrackId,'b');if(prefVisible)assert.equal(await pref.getAttribute('aria-pressed'),'false');console.log(mode==='picker'?'NATIVE_FAULT_PICKER_PHYSICAL_DONOR_PASS':'NATIVE_FAULT_PENDING_DONOR_PASS');return false;
 }
 if(prefVisible)assert.equal(await pref.getAttribute('aria-pressed'),'false');assert.equal(await page.evaluate(()=>localStorage.getItem('waveyard-exact-original-clock-v1')),prefValue);
 assert.match(await currentDeck.getByTestId('native-pcm-status').innerText(),/Recovered from native stem clock disagreement/);
 const local=assetRequestTrace.filter(r=>r.nativeExactRange);assert.ok(local.length>types.length&&local.every(r=>r.range&&Number(r.range.split('-')[1])-Number(r.range.split('=')[1].split('-')[0])+1<=352800));
 const pausedSave=page.waitForResponse(response=>response.url().endsWith(`/api/library/sessions/${sessionId}/state`)&&response.request().method()==='PUT');await play.click();await pausedSave;await page.waitForFunction(()=>document.querySelector('[data-testid="session-play"]')?.getAttribute('aria-pressed')==='false');
 const pausedCue=session.positionSeconds;assert.ok(pausedCue>cue);
 const retryBase=await page.evaluate(()=>window.audioProbe.buffers.length);await play.click();await shared();await verifySharedRecovery(pausedCue,pausedCue,pausedCue,retryBase);
 console.log('NATIVE_FAULT_AUTOMATIC_VERIFIED_PASS',JSON.stringify({roles:types.length,stoppedMs:stopped.at,cue,preference:prefValue,rangeRequests:local.length}));return true;
}
