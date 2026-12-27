import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require=createRequire(new URL("../artifacts/api-server/package.json",import.meta.url));
const {chromium}=require("playwright-core"),{build}=require("esbuild");
const source=fileURLToPath(new URL("../lib/arena/src/lib/waveyard/native-bank-correction.ts",import.meta.url));

test("real OfflineAudioContext anchors future correction ramps and exact-cue rewinds", {timeout:60000}, async()=>{
 const compiled=await build({entryPoints:[source],bundle:true,write:false,platform:"browser",format:"iife",globalName:"NativeBank"});
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||process.env.CHROME_PATH||undefined,args:["--mute-audio","--autoplay-policy=no-user-gesture-required"]});
 try{
  const page=await browser.newPage();
  await page.setContent("<!doctype html><body></body>");
  await page.addScriptTag({content:compiled.outputFiles[0].text});
  const findings=await page.evaluate(async()=>{
   const sr=48000,length=24*sr;
   const rms=(data,lo,hi)=>{let sum=0;lo=Math.round(lo*sr);hi=Math.round(hi*sr);for(let i=lo;i<hi;i++)sum+=data[i]*data[i];return Math.sqrt(sum/(hi-lo));};
   async function render(roles,variant){
    const ctx=new OfflineAudioContext(1,length,sr),constant=ctx.createConstantSource();
    const router=new NativeBank.NativeBankCorrectionRouter();
    const identities=Object.fromEntries(roles.map(id=>[id,{}]));
    const gates=roles.map(id=>{router.registerNative(id,identities[id],0);return ctx.createGain();});
    constant.offset.value=.25;
    constant.connect(gates[0]);for(let i=0;i+1<gates.length;i++)gates[i].connect(gates[i+1]);gates.at(-1).connect(ctx.destination);
    router.registerCorrection("mix",roles,gates.map(g=>g.gain),0);
    const remove=(id,at,now=0)=>router.rampNative(id,identities[id],0,at,at+.04,now);
    const restore=(id,at,now=0)=>router.rampNative(id,identities[id],1,at-.04,at,now);
    constant.start(0);
    let action;
    if(variant==="exact"){
      remove("vocals",10);
      action=ctx.suspend(10).then(()=>{const t=ctx.currentTime;router.cancelNative("vocals",identities.vocals,t,1);remove("vocals",20,t);return ctx.resume();});
    }else if(variant==="overlap"){
      remove("vocals",4);remove("drums",5);restore("vocals",7);restore("drums",8);remove("bass",12);restore("bass",14);
    }else{
      remove("vocals",4);restore("vocals",7);remove("vocals",7.02);restore("vocals",10);
    }
    const audio=await ctx.startRendering();if(action)await action;
    const data=audio.getChannelData(0);
    if(variant==="exact")return {before:rms(data,9.8,9.9),boundary:rms(data,10.01,10.03),after:rms(data,10.1,10.2),beforeNext:rms(data,19.8,19.9),afterNext:rms(data,20.1,20.2)};
    if(variant==="overlap")return {before:rms(data,3,3.5),both:rms(data,5.1,6),afterOne:rms(data,7.2,7.8),afterBoth:rms(data,8.2,9),replacedAgain:rms(data,12.2,13),restored:rms(data,14.2,15)};
    return {before:rms(data,3,3.5),initialMute:rms(data,4.1,4.5),midRestore:rms(data,7.01,7.019),afterInterrupt:rms(data,7.1,7.2),afterRestore:rms(data,10.1,10.2)};
   }
   const four=["vocals","drums","bass","other"],six=[...four,"guitar","piano"];
   return {exactFour:await render(four,"exact"),exactSix:await render(six,"exact"),overlap:await render(four,"overlap"),rapid:await render(six,"rapid")};
  });
  const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-5,JSON.stringify(findings));
  for(const r of [findings.exactFour,findings.exactSix]){near(r.before,.25);near(r.boundary,.25);near(r.after,.25);near(r.beforeNext,.25);near(r.afterNext,0);}
  const o=findings.overlap;near(o.before,.25);near(o.both,0);near(o.afterOne,0);near(o.afterBoth,.25);near(o.replacedAgain,0);near(o.restored,.25);
  const r=findings.rapid;near(r.before,.25);near(r.initialMute,0);assert.ok(r.midRestore>0&&r.midRestore<.125);near(r.afterInterrupt,0);near(r.afterRestore,.25);
  console.log("REAL CORRECTION CLOCK",JSON.stringify(findings));
 }finally{await browser.close();}
});
