import assert from "node:assert/strict";
import {test} from "node:test";
import {createServer} from "node:http";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
const req=createRequire(new URL("../artifacts/api-server/package.json",import.meta.url));
const {chromium}=req("playwright-core"),{build}=req("esbuild");
const sector=fileURLToPath(new URL("../lib/arena/src/lib/waveyard/",import.meta.url));
const sr=44100,frames=sr*12;
function wav(tones,n=frames){const b=Buffer.alloc(44+n*4);b.write("RIFF");b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(2,22);b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*4,28);b.writeUInt16LE(4,32);b.writeUInt16LE(16,34);b.write("data",36);b.writeUInt32LE(n*4,40);for(let i=0;i<n;i++){const v=Math.round(32767*tones.reduce((a,[f,l])=>a+l*Math.sin(2*Math.PI*f*i/sr),0));b.writeInt16LE(v,44+i*4);b.writeInt16LE(v,46+i*4);}return b;}
const bytes=new Map([["v",wav([[1000,.12]])],["d",wav([[180,.13]])],["b",wav([[110,.11]])],["o",wav([[550,.09]])],["c",wav([[1000,.08],[110,.04],[1500,.06]])],["g",wav([[770,.08]])],["p",wav([[910,.07]])],["bad",wav([[1500,.06]],frames-10)]]);
const fixture=[
"import {NativePcmBankClock} from './native-pcm-bank-clock';",
"const ctx=new AudioContext(),a=ctx.createAnalyser();a.fftSize=8192;a.smoothingTimeConstant=0;a.connect(ctx.destination);window.analyser=a;",
"const clock=new NativePcmBankClock(ctx,(e,f)=>window.fault={message:String(e),frame:f},()=>window.ended=true);window.clock=clock;",
"window.go=async(pos,bad=false,deep=false)=>{await ctx.resume();const lanes=['v','d','b','o',...(deep?['g','p']:[]),bad?'bad':'c'].map(id=>({id,url:'/wav/'+id,input:a}));return clock.start(lanes,pos)};",
"document.getElementById('play').onclick=()=>window.go(0).catch(e=>window.fault={message:String(e)});"
].join("\n");
test("one multichannel PCM source per window preserves native reconstruction across windows and seek",{timeout:60000},async()=>{
 const bundle=await build({stdin:{contents:fixture,resolveDir:sector,loader:"ts"},bundle:true,write:false,platform:"browser",format:"esm"});
 const requests=[];let stall=false,slowHeader=false;const server=createServer((q,r)=>{const url=new URL(q.url,"http://localhost");if(url.pathname==="/fixture.js"){r.setHeader("Content-Type","text/javascript");return r.end(bundle.outputFiles[0].contents);}if(url.pathname.startsWith("/wav/")){const id=url.pathname.split("/").at(-1),b=bytes.get(id),m=/^bytes=(\d+)-(\d+)$/.exec(q.headers.range??"");if(!b||!m){r.writeHead(400);return r.end();}const lo=Number(m[1]),hi=Number(m[2]);if(hi>=b.length){r.writeHead(416);return r.end();}requests.push({id,lo,hi});const delay=stall&&lo>=44+sr*4*4?6500:slowHeader&&lo===0?150:id==="c"?35:5;const timer=setTimeout(()=>{r.writeHead(206,{"Content-Type":"audio/wav","Content-Length":hi-lo+1,"Content-Range":"bytes "+lo+"-"+hi+"/"+b.length});r.end(b.subarray(lo,hi+1));},delay);q.on("aborted",()=>clearTimeout(timer));r.on("close",()=>clearTimeout(timer));return;}r.setHeader("Content-Type","text/html");r.end('<button id="play">Play</button><script type="module" src="/fixture.js"></script>');});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));let browser;
 try{browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||process.env.CHROME_PATH||undefined,args:["--autoplay-policy=no-user-gesture-required","--no-sandbox"]});const page=await browser.newPage();const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.addInitScript(()=>{window.starts=[];const make=AudioContext.prototype.createBufferSource;AudioContext.prototype.createBufferSource=function(){const n=make.call(this),until=performance.now()+4;while(performance.now()<until){}return n;};const start=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(when,offset,duration){window.starts.push(when);return start.call(this,when,offset,duration);};});
 await page.goto("http://127.0.0.1:"+server.address().port);await page.getByRole("button",{name:"Play"}).click();
 const sample=async(t)=>{await page.waitForFunction(t=>window.clock.positionSeconds()>t||window.fault,t);const x=await page.evaluate(()=>{const a=window.analyser,pcm=new Float32Array(a.fftSize);a.getFloatTimeDomainData(pcm);const mag=f=>{let re=0,im=0,sum=0;for(let i=0;i<pcm.length;i++){const t=2*Math.PI*f*i/a.context.sampleRate,w=.5-.5*Math.cos(2*Math.PI*i/(pcm.length-1));sum+=w;re+=pcm[i]*w*Math.cos(t);im+=pcm[i]*w*Math.sin(t);}return 2*Math.hypot(re,im)/sum;};return {fault:window.fault??null,sourceCount:window.clock.scheduledSourceCount,vocal:mag(1000),bass:mag(110),drums:mag(180),correction:mag(1500)};});assert.equal(x.fault,null,JSON.stringify(x));for(const [key,value] of Object.entries({vocal:.20,bass:.15,drums:.13,correction:.06}))assert.ok(Math.abs(x[key]-value)<.004,JSON.stringify(x));assert.ok(x.sourceCount<=4,JSON.stringify(x));return x;};
 const before=await sample(.6),w1=await sample(2.25),w2=await sample(4.25),w3=await sample(6.25);
 const count=await page.evaluate(()=>window.starts.length);
 assert.ok(count>=4);
 const original=await page.evaluate(()=>window.starts.slice());for(let i=1;i<original.length;i++)assert.ok(Math.abs(original[i]-original[i-1]-2)<1e-7,JSON.stringify(original));
 await page.evaluate(()=>window.go(1.15));const seek=await sample(1.8),seekWindow=await sample(3.45);
 const restarted=await page.evaluate(i=>window.starts.slice(i),count);for(let i=1;i<restarted.length;i++)assert.ok(Math.abs(restarted[i]-restarted[i-1]-2)<1e-7,JSON.stringify(restarted));
 slowHeader=true;const superseded=await page.evaluate(async()=>{const old=window.go(0).then(()=>null,e=>String(e));await new Promise(r=>setTimeout(r,20));const latest=await window.go(2.5);return {old:await old,latest};});slowHeader=false;assert.match(superseded.old,/AbortError|cancelled|superseded/i);assert.equal(superseded.latest.startFrame,110250);await sample(3.1);
 const deep=await page.evaluate(()=>window.go(.25,false,true));assert.equal(deep.startFrame,11025);await sample(.8);
 const bad=await page.evaluate(async()=>{try{await window.go(0,true);return null;}catch(e){return String(e);}});assert.match(bad,/geometry disagrees/);assert.equal(await page.evaluate(()=>window.clock.scheduledSourceCount),0);
 stall=true;await page.evaluate(()=>{window.fault=null;return window.go(0)});await page.waitForFunction(()=>window.fault!==null);const underrun=await page.evaluate(()=>({fault:window.fault,count:window.clock.scheduledSourceCount,held:window.clock.currentFrame(),active:window.clock.active}));assert.equal(underrun.fault.frame,sr*4,JSON.stringify(underrun));assert.equal(underrun.held,sr*4);assert.equal(underrun.count,0);assert.equal(underrun.active,false);stall=false;
 assert.ok(requests.every(q=>q.hi-q.lo+1<=1048576));assert.ok(requests.some(q=>q.lo>44));assert.deepEqual(errors,[]);console.log(JSON.stringify({before,w1,w2,w3,seek,seekWindow,sourceStarts:original,restarted,ranges:requests.length,bad,superseded,deep,underrun}));
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
