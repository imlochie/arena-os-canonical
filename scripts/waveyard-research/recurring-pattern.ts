/** Recurrence from detected attacks, not a reconstruction of a rhythm or a
 * semantic drum transcription. No downbeat/measure placement is inferred.
 * The independently measured physical pulse is an explicit input. */
export type Attack={timeMs:number;strength:number};
export type Observation={durationMs:number;sourceSha256:string;channels:Record<string,readonly Attack[]>};
export type PatternPeriod=0.5|1|2|3|4|6|8;
const PERIODS:PatternPeriod[]=[.5,1,2,3,4,6,8];
const BANDS=["low","mid","high"] as const;
type Band=(typeof BANDS)[number];
export type PatternWindow={startMs:number;endMs:number;periodBeats:PatternPeriod|null;sourcePeriodBeats:PatternPeriod|null;drumsPeriodBeats:PatternPeriod|null;support:Band[];bestSource:number|null;bestDrums:number|null;reason:"verified-recurrence"|"no-common-pattern"|"weak-clock"|"insufficient-attacks"};
type Envelope={data:Float64Array;count:number};
const DT=10;
function envelope(events:readonly Attack[],start:number,end:number):Envelope{
  const n=Math.floor((end-start)/DT),data=new Float64Array(n);let count=0;
  // Symmetric bounded blur gives ~30ms alignment tolerance without snapping
  // or changing any actual source attack. Cap coincident nominations.
  for(const e of events){
    if(!Number.isFinite(e.timeMs)||!Number.isFinite(e.strength)||e.strength<=0||e.strength>1||e.timeMs<start||e.timeMs>=end)continue;
    const at=Math.round((e.timeMs-start)/DT);count++;
    for(let j=-3;j<=3;j++){
      const k=at+j;if(k<0||k>=n)continue;
      data[k]=Math.max(data[k]!,e.strength*Math.exp(-.5*(j/1.8)**2));
    }
  }
  return {data,count};
}
function cosineAt(x:Float64Array,lagMs:number):number{
  const lag=Math.round(lagMs/DT);
  if(lag<1||lag>=x.length-20)return 0;
  let a=0,b=0,dot=0;
  for(let i=0;i<x.length-lag;i++){
    const u=x[i]!,v=x[i+lag]!;a+=u*u;b+=v*v;dot+=u*v;
  }
  return a>0&&b>0?dot/Math.sqrt(a*b):0;
}
function median(x:number[]):number{const y=[...x].sort((a,b)=>a-b);return y.length?y[Math.floor(y.length/2)]!:0;}
type Row={period:PatternPeriod;source:number;drums:number;support:Band[]};
function scoreBand(e:Envelope,period:PatternPeriod,beat:number){
  if(e.count<8)return null;
  const p=period*beat,score=cosineAt(e.data,p);
  const nullScore=median([-.37,-.23,-.13,.13,.23,.37].map(d=>cosineAt(e.data,p+d*beat)));
  return {score,excess:score-nullScore};
}
export function inspectPatternWindow(source:Observation,drums:Observation,beatMs:number,startMs:number,endMs:number,clockVerified:boolean):PatternWindow{
  const none=(reason:PatternWindow["reason"]):PatternWindow=>({startMs,endMs,periodBeats:null,sourcePeriodBeats:null,drumsPeriodBeats:null,support:[],bestSource:null,bestDrums:null,reason});
  if(!clockVerified||!Number.isFinite(beatMs)||beatMs<250||beatMs>1000||source.sourceSha256!==drums.sourceSha256
    ||!/^[0-9a-f]{64}$/.test(source.sourceSha256)||!Number.isFinite(source.durationMs)||!Number.isFinite(drums.durationMs)
    ||source.durationMs<=0||drums.durationMs<=0||Math.abs(source.durationMs-drums.durationMs)>1)return none("weak-clock");
  if(startMs<0||endMs>Math.min(source.durationMs,drums.durationMs)||endMs-startMs<24*beatMs)return none("insufficient-attacks");
  const views=BANDS.map(b=>({b,source:envelope(source.channels[b]??[],startMs,endMs),drums:envelope(drums.channels[b]??[],startMs,endMs)}));
  if(views.filter(v=>v.source.count>=8&&v.drums.count>=8).length<2)return none("insufficient-attacks");
  const rows:Row[]=[];
  const independent={source:[] as {period:PatternPeriod;support:Band[];score:number}[],drums:[] as {period:PatternPeriod;support:Band[];score:number}[]};
  for(const period of PERIODS){
    const support:Band[]=[];const a:number[]=[],b:number[]=[];
    const sourceOnly:Band[]=[],drumsOnly:Band[]=[],ss:number[]=[],ds:number[]=[];
    for(const view of views){
      const s=scoreBand(view.source,period,beatMs),d=scoreBand(view.drums,period,beatMs);
      const sp=!!s&&s.score>=.58&&s.excess>=.13,dp=!!d&&d.score>=.58&&d.excess>=.13;
      if(sp){sourceOnly.push(view.b);ss.push(s!.score);}
      if(dp){drumsOnly.push(view.b);ds.push(d!.score);}
      if(sp&&dp){support.push(view.b);a.push(s!.score);b.push(d!.score);}
    }
    if(sourceOnly.length>=2)independent.source.push({period,support:sourceOnly,score:median(ss)});
    if(drumsOnly.length>=2)independent.drums.push({period,support:drumsOnly,score:median(ds)});
    if(support.length>=2)rows.push({period,source:median(a),drums:median(b),support});
  }
  // Require the minimum strongly corroborated cycle of both views to agree.
  // A two-beat and three-beat pattern both recur at six, but that common
  // multiple isn't evidence that they have the same rhythmic pattern.
  const choose=(x:typeof independent.source)=>{
    if(!x.length)return null;
    const maxSupport=Math.max(...x.map(r=>r.support.length));
    const broad=x.filter(r=>r.support.length===maxSupport);
    const best=Math.max(...broad.map(r=>r.score));
    return broad.filter(r=>r.score>=best-.08).sort((a,b)=>a.period-b.period)[0]!.period;
  };
  const sp=choose(independent.source),dp=choose(independent.drums);
  if(sp===null||sp!==dp)return {...none("no-common-pattern"),sourcePeriodBeats:sp,drumsPeriodBeats:dp};
  const chosen=rows.find(r=>r.period===sp);
  if(!chosen)return {...none("no-common-pattern"),sourcePeriodBeats:sp,drumsPeriodBeats:dp};
  return {startMs,endMs,periodBeats:chosen.period,sourcePeriodBeats:sp,drumsPeriodBeats:dp,support:chosen.support,bestSource:chosen.source,bestDrums:chosen.drums,reason:"verified-recurrence"};
}
export function inspectPatternTrack(source:Observation,drums:Observation,beatMs:number,clockVerified:boolean){
  const length=32*beatMs,windows:PatternWindow[]=[];
  if(!Number.isFinite(length)||length<=0||!Number.isFinite(source.durationMs)||!Number.isFinite(drums.durationMs)||source.durationMs<=0||drums.durationMs<=0||Math.min(source.durationMs,drums.durationMs)/length>10000)return {windows,training:{},holdout:{},stablePeriods:[] as number[],drumLaneTraining:{},drumLaneHoldout:{},drumLaneStablePeriods:[] as number[]};
  for(let start=0;start+length<=Math.min(source.durationMs,drums.durationMs);start+=length)
    windows.push(inspectPatternWindow(source,drums,beatMs,start,start+length,clockVerified));
  // No training on held-out windows; report the recurrence distribution and
  // only call a period repeated if found on independently withheld blocks.
  const training:Record<string,number>={},holdout:Record<string,number>={};
  windows.forEach((w,i)=>{const target=i%2===0?training:holdout;const key=w.periodBeats??"unverified";target[key]=(target[key]??0)+1;});
  const stablePeriods=PERIODS.filter(p=>(training[p]??0)>=2&&(holdout[p]??0)>=2);
  // Isolated-lane recurrence is descriptive evidence only. The full mix
  // can have different recurring accents due to other instruments. Do not
  // use a drum-lane-only pattern to move a vocal or assert meter/downbeats.
  const drumLaneTraining:Record<string,number>={},drumLaneHoldout:Record<string,number>={};
  windows.forEach((w,i)=>{const target=i%2===0?drumLaneTraining:drumLaneHoldout;const key=w.drumsPeriodBeats??"unverified";target[key]=(target[key]??0)+1;});
  const drumLaneStablePeriods=PERIODS.filter(p=>(drumLaneTraining[p]??0)>=2&&(drumLaneHoldout[p]??0)>=2);
  return {windows,training,holdout,stablePeriods,drumLaneTraining,drumLaneHoldout,drumLaneStablePeriods};
}
