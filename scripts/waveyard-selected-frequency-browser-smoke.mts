import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import {createServer} from "node:net";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {createSelectedVocalFrequencyPlan} from "../lib/arena/src/lib/waveyard/studio/native-selected-vocal-rate";
import type {NativeRoleClock} from "../lib/arena/src/lib/waveyard/studio/native-lead-role-clock";
const root=resolve("."),app=resolve(root,"artifacts/arenaforge"),req=createRequire(resolve(app,"package.json"));
const port=await new Promise<number>((resolve,reject)=>{const s=createServer();s.once("error",reject);s.listen(0,"127.0.0.1",()=>{const p=(s.address() as any).port;s.close(()=>resolve(p));})});
process.env.PORT=String(port);process.env.BASE_PATH="/";
const {createServer:startVite}=await import(pathToFileURL(req.resolve("vite")).href);
const vite=await startVite({root:app,resolve:{dedupe:["react","react-dom"]},server:{host:"127.0.0.1",port,strictPort:true,watch:null,fs:{allow:[root]}}});
const h=(x:string)=>x.repeat(64);
const clock=(sourceId:string,sourceChecksumSha256:string,bpm:number,frames:number,stemChecksums:NativeRoleClock["stemChecksums"]):NativeRoleClock=>({sourceId,sourceChecksumSha256,bpm,frames,stemChecksums,sampleRate:44100,confidence:1,beatGridMs:Array.from({length:120},(_,i)=>i*60000/bpm),bpmCandidates:[bpm,bpm/2,bpm*2]});
const lead=clock("A",h("a"),123,44100*240,{drums:h("b"),bass:h("c"),other:h("d")}),donor=clock("B",h("e"),83.35,44100*100,{vocals:h("f")});
const pulse=(bpm:number,train:number)=>({bpm,train,maxPhaseDegrees:20,quarterStrengths:[.2,.2,.2,.12]});
const band={alternate:pulse(124,.35),nominal:pulse(83.35,.07),double:pulse(166.7,.09),runnerStrength:.21};
const evidence={phase:"unverified" as const,durationRatio:124/123,originalRatio:2*83.35/123,leadBpm:123,selectedVocalBpm:124,sourceEvidence:{vocalStartMs:1000,vocalEndMs:90000,retainedEnergyShare:.999,activeSeconds:80,thresholdDb:-32},leadPulse:{drums:pulse(123,.4),bass:pulse(123.04,.3)},voiceBands:{all:band,middle:band,upper:band},sources:{leadSourceId:"A",leadSourceChecksumSha256:h("a"),leadDrumChecksumSha256:h("b"),leadBassChecksumSha256:h("c"),leadOtherChecksumSha256:h("d"),donorSourceId:"B",donorSourceChecksumSha256:h("e"),donorVocalChecksumSha256:h("f")}};
const plan=createSelectedVocalFrequencyPlan(lead,donor,evidence);assert(plan);
const fingerprint=createHash("sha256").update(JSON.stringify(plan)).digest("hex"),bankFingerprint=h("1");
const v=plan.roles.find(r=>r.role==="vocals")!,end=v.preparedOutputFrames,from=end-100000,to=end-1000,removed=50000,outputFrames=to-from-removed;
const quiet={phase:"drum-anchor-hypothesis-not-musical-verification" as const,trimFrames:11000,durationFrames:plan.durationFrames,cycleFrames:end-removed,compactSpans:[{from,to,outputFrames}],drumTrainingMs:[210,220,215,210,220,215],heldout:["all","middle","upper"].map(band=>({quarter:3,band,beforeMs:220,afterMs:25,bassAfterMs:200})),quiet:{inputCapacityFrames:to-from,ratio:outputFrames/(to-from),leadingEnergyShare:1e-7}};
const quietFingerprint=createHash("sha256").update(JSON.stringify({frequencyPlan:plan,quietArrangement:quiet})).digest("hex");
const outro={status:"word-release-audition-unverified" as const,cutFrame:(quiet.durationFrames+quiet.trimFrames)%quiet.cycleFrames,extensionFrames:61740,echoFrames:Math.round(44100*60/plan.masterBpm)*4,previewFrames:0,sourceRmsDb:-24,preparedRmsDb:-24,beforeCut:{rmsDb:-12,peakDb:-5},afterCut:{rmsDb:-13,peakDb:-4}};outro.previewFrames=plan.durationFrames+outro.extensionFrames+outro.echoFrames;
const outroFingerprint=createHash("sha256").update(JSON.stringify({frequencyPlan:plan,quietArrangement:quiet,outro})).digest("hex");
const roles=["bass","drums","other","vocals"],bank=(sourceId:string)=>({sourceId,kind:"four",roles,jobId:sourceId+"-job",fingerprint:h(sourceId==="A"?"2":"3")});
const frames=plan.durationFrames;function silenceWav(frames:number){const wav=Buffer.alloc(44+frames*4);wav.write("RIFF",0);wav.writeUInt32LE(wav.length-8,4);wav.write("WAVEfmt ",8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(2,22);wav.writeUInt32LE(44100,24);wav.writeUInt32LE(176400,28);wav.writeUInt16LE(4,32);wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(frames*4,40);return wav;}
const wav=silenceWav(frames),outroWav=silenceWav(outro.previewFrames),quietWavSha=createHash("sha256").update(wav).digest("hex"),outroWavSha=createHash("sha256").update(outroWav).digest("hex");
let browser:any;const observed:any[]=[];
try{
 await vite.listen();
 const {chromium}=createRequire(resolve(root,"artifacts/api-server/package.json"))("playwright-core");
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||undefined,args:["--autoplay-policy=no-user-gesture-required","--mute-audio"]});
 const page=await browser.newPage();page.setDefaultTimeout(20000);const base="http://127.0.0.1:"+port;const errors:string[]=[];page.on("pageerror",(e:Error)=>errors.push(e.message));
 await page.route("**/*",async(r:any)=>{const u=new URL(r.request().url());if(u.origin!==base)return r.abort();if(!u.pathname.startsWith("/api/"))return r.continue();
 const body=r.request().postDataJSON(),reply=(status:number,v:unknown)=>r.fulfill({status,contentType:"application/json",body:JSON.stringify(v)});observed.push(body);
 if(body.action==="native-banks")return reply(200,{vocal:bank("B"),bed:bank("A"),nativeBankFingerprint:bankFingerprint});
 if(body.action==="plan"&&!body.nativeSelectedVocalFrequencyAudition)return reply(422,{error:"Fixture refusal with alternate frequency",nativeSelectedVocalFrequencyAvailable:true});
 if(body.action==="plan"&&body.nativeSelectedVocalOutroAudition){assert.equal(body.nativeSelectedVocalQuietArrangementAudition,true);return reply(200,{nativeRolePlan:plan,nativeSelectedVocalQuietArrangement:quiet,nativeSelectedVocalOutro:outro,nativePlanFingerprint:outroFingerprint,nativeBankFingerprint:bankFingerprint});}
 if(body.action==="plan"&&body.nativeSelectedVocalQuietArrangementAudition){assert.equal(body.nativeSelectedVocalFrequencyAudition,true);return reply(200,{nativeRolePlan:plan,nativeSelectedVocalQuietArrangement:quiet,nativePlanFingerprint:quietFingerprint,nativeBankFingerprint:bankFingerprint});}
 if(body.action==="plan"&&body.nativeSelectedVocalFrequencyAudition){assert.equal(body.nativeGroupBalance,false);assert.equal(body.nativeAutoVocalEnding,undefined);return reply(200,{nativeRolePlan:plan,nativePlanFingerprint:fingerprint,nativeBankFingerprint:bankFingerprint});}
 if(body.action==="render"&&body.nativeSelectedVocalFrequencyAudition){const receipt=body.nativeSelectedVocalOutroAudition?outroFingerprint:body.nativeSelectedVocalQuietArrangementAudition?quietFingerprint:fingerprint;assert.equal(body.nativePlanFingerprint,receipt);return r.fulfill({status:200,contentType:"audio/wav",body:body.nativeSelectedVocalOutroAudition?outroWav:wav,headers:{"x-waveyard-native-plan":receipt,"x-waveyard-native-lead":"A","x-waveyard-native-frames":String(body.nativeSelectedVocalOutroAudition?outro.previewFrames:frames),...(body.nativeSelectedVocalQuietArrangementAudition?{"x-waveyard-quiet-preview-sha256":body.nativeSelectedVocalOutroAudition?outroWavSha:quietWavSha}:{})}});}
 if(body.action==="save"){assert.equal(body.nativeSelectedVocalFrequencyAudition,true);assert.equal(body.nativeSelectedVocalQuietArrangementAudition,true);
  assert.equal(body.nativeSelectedVocalOutroAudition,true);assert.equal(body.nativePlanFingerprint,outroFingerprint);assert.equal(body.nativeQuietPreviewWavSha256,outroWavSha);
  return reply(201,{ok:true,nativePlanFingerprint:outroFingerprint,previewWavSha256:outroWavSha});}
 throw Error("Unexpected fixture route "+JSON.stringify(body));
 });
 await page.goto(base+"/selected-frequency-browser-fixture.html");
 await page.getByTestId("native-source-audition").locator("summary").click();
 await page.getByRole("button",{name:"Plan this blend",exact:true}).click();
 await page.getByTestId("native-selected-vocal-frequency-offer").waitFor();
 await page.getByRole("button",{name:"Audition selected vocal rate"}).click();
 const audio=page.getByLabel("Selected vocal frequency preview");await audio.waitFor();
 await page.waitForFunction(()=>Math.abs((document.querySelector('audio[aria-label="Selected vocal frequency preview"]') as HTMLAudioElement).duration-240)<.01);
 assert.equal(await page.getByRole("button",{name:"Keep in Studio",exact:true}).count(),0);
 assert.equal(await page.getByTestId("native-selected-vocal-quiet-keep").count(),0);
 await page.getByRole("button",{name:"Audition drum-anchored vocal and quiet-tail repeat"}).click();
 await page.getByText(/Drum-anchor and quiet-tail trial/).waitFor();
 await page.getByTestId("native-selected-vocal-quiet-keep").waitFor();
 assert.equal(await page.getByRole("button",{name:"Keep in Studio",exact:true}).count(),0);
 await page.getByRole("button",{name:"Audition vocal release and echo outro"}).click();
 await page.getByText(/Ending extends the actual vocal/).waitFor();
 await page.waitForFunction((seconds:number)=>Math.abs((document.querySelector('audio[aria-label="Selected vocal frequency preview"]') as HTMLAudioElement).duration-seconds)<.01,outro.previewFrames/44100);
 assert.equal(await page.getByRole("button",{name:"Keep in Studio",exact:true}).count(),0);
 // A distinct explicit Keep uses the actually rendered outro receipt, not
 // the preceding quiet or source-zero frequency preview.
 assert.equal(observed.filter(x=>x.action==="save").length,0);
 await page.getByTestId("native-selected-vocal-quiet-keep").click();
 await page.getByText(/Saved with original backing/).waitFor();
 assert.equal(await page.getByTestId("native-selected-vocal-quiet-keep").isDisabled(),true);
 // Replanning revokes both preview and that explicit Keep affordance.
 await page.getByRole("button",{name:"Plan this blend",exact:true}).click();
 await page.waitForFunction(()=>!document.querySelector('audio[aria-label="Selected vocal frequency preview"]'));
 assert.equal(await page.getByTestId("native-selected-vocal-quiet-keep").count(),0);
 assert.equal(observed.filter(x=>x.action==="save").length,1);
 assert.deepEqual(observed.filter(x=>x.action!=="native-banks").map(x=>[x.action,!!x.nativeSelectedVocalFrequencyAudition,!!x.nativeSelectedVocalQuietArrangementAudition,!!x.nativeSelectedVocalOutroAudition]),[["plan",false,false,false],["plan",true,false,false],["render",true,false,false],["plan",true,true,false],["render",true,true,false],["plan",true,true,true],["render",true,true,true],["save",true,true,true],["plan",false,false,false]]);
 assert.deepEqual(errors,[]);
 console.log("SELECTED_FREQUENCY_BROWSER_PASS: explicit frequency-only read, exact quiet/outro duration and WAV-bound Keep, stale audio removed");
}finally{await browser?.close();await vite.close();}
