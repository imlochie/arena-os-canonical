import assert from "node:assert/strict";
// Generated-only paused queue handoff after exact A source recovery. No B Play.
export async function runPausedNextCueControl({page,session,capture,crossBankStateTrace}){
 assert.equal(session.currentSessionTrackId,"a");
 assert.equal(session.keyMatchMode,"off");assert.equal(session.swaps.length,0);
 await page.waitForFunction(()=>document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="false");
 const quiet=await capture();assert.ok(quiet.rows.every(row=>row.every(x=>x.paused&&x.rms<.001)));
 await page.evaluate(()=>{
  const lanes=[...document.querySelectorAll('[data-role="current"] audio')],src=lanes.map(a=>window.audioProbe.sources.find(s=>s.probeMediaElement===a&&s.probeConnections?.length));
  if(src.some(s=>!s||s.context!==src[0].context))throw Error("A common context required");
  window.__crossBankContext=src[0].context;
 });
 let next=page.getByTestId("expanded-skip-next");
 if(!await next.isVisible())await page.getByTestId("session-expand-player").click();
 await next.waitFor();
 const cueSnapshot=async(label)=>({
   label,at:Date.now(),server:{trackId:session.currentSessionTrackId,position:session.positionSeconds},
   browser:await page.evaluate(()=>{
     const seek=document.querySelector('input[aria-label="Seek current track"]');
     return {seek:seek?.value??null,seekMin:seek?.min??null,seekMax:seek?.max??null,
       paused:document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")??null,
       visibility:document.visibilityState,
       contextState:window.__crossBankContext?.state??null,
       lanes:[...document.querySelectorAll('[data-role="current"] audio')].map(a=>({asset:window.audioProbe.assetUrl(a).split("/").at(-1),time:a.currentTime,paused:a.paused,ready:a.readyState}))};
   })
 });
 const timeline=[await cueSnapshot("A-paused-before-next")],clickAt=Date.now();
 await next.click(); timeline.push(await cueSnapshot("after-next"));
 await page.waitForFunction(()=>{const a=[...document.querySelectorAll('[data-role="current"] audio')];return a.length===4&&a.every(e=>e.paused&&e.readyState===4&&window.audioProbe.assetUrl(e).includes("/api/assets/b-"))&&document.querySelector('[data-testid="session-play"]')?.getAttribute("aria-pressed")==="false";},null,{timeout:15000});
 timeline.push(await cueSnapshot("B-DOM-ready"));
 await page.waitForTimeout(500);timeline.push(await cueSnapshot("B-idle-500ms"));
 await page.waitForTimeout(10500);timeline.push(await cueSnapshot("B-idle-11s"));
 const compactRequests=crossBankStateTrace.map(({request,...x})=>x);
 console.log("PAUSED_NEXT_CUE_DIAGNOSTIC",JSON.stringify({clickAt,timeline,requests:compactRequests}));
 const afterNext=compactRequests.filter(x=>x.requestAt>=clickAt&&x.trackId==="b");
 assert.ok(afterNext.some(x=>x.status===200&&x.position===0),"actual B zero-cue state write expected");
 assert.ok(afterNext.every(x=>x.position===0),"no B save may inherit the outgoing A cue");
 assert.equal(session.currentSessionTrackId,"b");assert.equal(session.positionSeconds,0);
 assert.ok(timeline.slice(2).every(s=>s.browser.seek!==null&&Number(s.browser.seek)===0
   &&s.browser.paused==="false"&&s.browser.visibility==="visible"
   &&s.browser.lanes.length===4&&s.browser.lanes.every(m=>m.asset.startsWith("b-")&&m.paused&&m.time===0)),"B actual paused cue zero and stable");
 assert.equal(await page.getByTestId("verified-original-clock").getAttribute("aria-pressed"),"false");
 assert.notEqual(await page.evaluate(()=>localStorage.getItem("waveyard-exact-original-clock-v1")),"1");
 console.log("PAUSED_NEXT_ZERO_CUE_PROVEN_NO_B_PLAY");
}
