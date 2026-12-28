import type {DrumTextureEvent} from "./drum-texture-context";
const BANDS=["low","middle","high"] as const;
type Band=typeof BANDS[number];
type Witness={view:"mix"|"drums";band:Band;phaseMs:number;concentration:number;slots:number};
type Estimate={phaseMs:number;concentration:number;slots:number};
const mod=(x:number,p:number)=>((x%p)+p)%p;
const distance=(a:number,b:number,p:number)=>Math.abs(mod(a-b+p/2,p)-p/2);
const meanPhase=(x:number[],p:number)=>mod(Math.atan2(x.reduce((s,v)=>s+Math.sin(2*Math.PI*v/p),0),x.reduce((s,v)=>s+Math.cos(2*Math.PI*v/p),0))*p/(2*Math.PI),p);
function estimate(events:readonly DrumTextureEvent[],band:Band,a:number,b:number,p:number):Estimate{
 // A broad impact may contain distinct kick-like and upper-frequency
 // novelty peaks several analysis hops apart. The grouped timestamp is
 // selected by the strongest band; copying it to every other band can
 // invent timing disagreements when separation changes relative levels.
 // Use the exact independently measured band attack where available.
 const includes=(name:string)=>band==="middle"?name==="low-mid"||name==="mid":name===band;
 const rows=events.flatMap(e=>{
  if(e.bandAttacks!==undefined){
   const candidates=e.bandAttacks.filter(t=>includes(t.band)&&e.bands.includes(t.band)&&
    Number.isFinite(t.timestampMs)&&Math.abs(t.timestampMs-e.timestampMs)<=21&&Number.isFinite(t.strength)&&t.strength>=.2&&t.strength<=1&&
    Number.isFinite(t.energyShare)&&t.energyShare>=.025&&t.energyShare<=1);
   // The collapsed middle band may include both low-mid and mid. Preserve
   // one strongest observation per grouped event, not two votes for it.
   const strongest=candidates.sort((x,y)=>y.strength*Math.sqrt(y.energyShare)-x.strength*Math.sqrt(x.energyShare))[0];
   return strongest?[{timestampMs:strongest.timestampMs,strength:strongest.strength,share:strongest.energyShare}]:[];
  }
  if(!e.bands.some(includes)||e.strength<.2)return [];
  return [{timestampMs:e.timestampMs,strength:e.strength,share:band==="low"?e.energyShares[0]:band==="middle"?e.energyShares[1]+e.energyShares[2]:e.energyShares[3]}];
 }).filter(e=>e.timestampMs>=a&&e.timestampMs<b);
 let re=0,im=0,mass=0;const slots=new Set<number>();
 for(const e of rows){
  if(!Number.isFinite(e.share)||e.share<.025||e.share>1||!Number.isFinite(e.strength)||e.strength>1)continue;
  const w=e.strength*Math.sqrt(e.share),angle=2*Math.PI*mod(e.timestampMs,p)/p;
  re+=w*Math.cos(angle);im+=w*Math.sin(angle);mass+=w;slots.add(Math.floor(e.timestampMs/p));
 }
 return {phaseMs:mod(Math.atan2(im,re)*p/(2*Math.PI),p),concentration:mass?Math.hypot(re,im)/mass:0,slots:slots.size};
}
export type LocalBandPhaseReport={status:"verified"|"unverified";reason:string;phaseMs:number|null;periodMs:number;training:Witness[];heldOut:{mix:number;drums:number;shared:number}[];grid:number[]|null};
/**
 * Supply a candidate period from the exact accepted stable source clock.
 * The actual original and checksum-current drums must separately support
 * band-specific onset phase at that period.
 * Unlike broadband peak counts, recurring offbeats in a different band
 * cannot vote down a consistent rhythmic anchor merely by being loud.
 * This is intentionally not a new tempo, meter or phrase-placement claim.
 */
export function inspectLocalBandPhase(input:{mix:readonly DrumTextureEvent[];drums:readonly DrumTextureEvent[];periodMs:number;startMs:number;endMs:number;durationMs:number}):LocalBandPhaseReport{
 const {mix,drums,periodMs:p,startMs:a,endMs:b,durationMs:d}=input;
 const res:LocalBandPhaseReport={status:"unverified",reason:"Unverified local phase geometry.",phaseMs:null,periodMs:p,training:[],heldOut:[],grid:null};
 if(![p,a,b,d].every(Number.isFinite)||p<250||p>1500||a<0||b>d||b-a<16000||b-a>45000||mix===drums||
  [mix,drums].some(v=>v.some((e,i)=>!Number.isFinite(e.timestampMs)||e.timestampMs<0||e.timestampMs>d+20||i>0&&e.timestampMs<=v[i-1]!.timestampMs)))return res;
 const w=(b-a)/4,quarter=(q:number)=>[a+q*w,a+(q+1)*w] as const;
 // Distinct occupied pulse slots rather than a dominant roll or a long decay.
 const qualifies=(x:Estimate)=>x.slots>=Math.max(6,Math.floor(w/p*.35))&&x.concentration>=.25;
 const views=[["mix",mix],["drums",drums]] as const;
 for(const [view,events] of views)for(const band of BANDS){
  const one=estimate(events,band,...quarter(0),p),three=estimate(events,band,...quarter(2),p);
  if(!qualifies(one)||!qualifies(three)||distance(one.phaseMs,three.phaseMs,p)>Math.min(30,p*.08))continue;
  res.training.push({view,band,phaseMs:meanPhase([one.phaseMs,three.phaseMs],p),concentration:Math.min(one.concentration,three.concentration),slots:one.slots+three.slots});
 }
 const counts=(xs:Witness[])=>({mix:xs.filter(x=>x.view==="mix").length,drums:xs.filter(x=>x.view==="drums").length,shared:BANDS.filter(k=>xs.some(x=>x.view==="mix"&&x.band===k)&&xs.some(x=>x.view==="drums"&&x.band===k)).length});
 const enough=(xs:Witness[])=>{const c=counts(xs);return c.mix>=2&&c.drums>=2&&c.shared>=1;};
 const clusters=res.training.map(s=>res.training.filter(x=>distance(x.phaseMs,s.phaseMs,p)<=Math.min(25,p*.07))).filter(enough).sort((x,y)=>y.length-x.length);
 const best=clusters[0];if(!best)return {...res,reason:"No common multi-band training phase."};
 const phase=meanPhase(best.map(x=>x.phaseMs),p);
 if(best.some(x=>distance(x.phaseMs,phase,p)>Math.min(20,p*.06))||clusters.slice(1).some(x=>x.length===best.length&&distance(meanPhase(x.map(y=>y.phaseMs),p),phase,p)>Math.min(25,p*.07)))return {...res,reason:"Competing or inconsistent training phase."};
 // Freeze every band and the cluster origin before scoring the other
 // two quarters; no held-out retuning or changing which bands count.
 for(const q of [1,3]){
  const good=best.filter(s=>{const events=s.view==="mix"?mix:drums,x=estimate(events,s.band,...quarter(q),p);return qualifies(x)&&distance(x.phaseMs,s.phaseMs,p)<=Math.min(30,p*.08)&&distance(x.phaseMs,phase,p)<=Math.min(30,p*.08);});
  res.heldOut.push(counts(good));
  if(!enough(good))return {...res,reason:"The frozen band phase did not survive both held-out quarters."};
 }
 const grid:number[]=[];for(let i=Math.max(0,Math.floor((a-phase)/p));phase+i*p<=Math.min(d,b+p);i++)grid.push(phase+i*p);
 return {...res,status:"verified",reason:"The same fixed phase survived independent mix and drum spectral bands in both withheld quarters.",phaseMs:phase,grid};
}
