import type { DrumTextureEvent } from "./drum-texture-context";

type Span = { startMs: number; endMs: number };
type Signature = { span: Span; attacks: number; temporal: number[]; texture: number[] };
const CELLS = 16;
const BANDS = 4;
const cosine = (a: number[], b: number[]) => {
  const d = Math.sqrt(a.reduce((s, x) => s + x*x, 0) * b.reduce((s, x) => s + x*x, 0));
  return d ? a.reduce((s,x,i) => s+x*b[i]!,0)/d : 0;
};
/** Measure actual recurring acoustic drum patterns, keeping onset rhythm
 * separate from spectral distribution. Assumes supplied bar boundaries;
 * never claims an unverified meter, instrument or playing technique.
 * Soft binning is for comparison only: no quantization of source audio. */
export function measureDrumPatternEvidence(events: readonly DrumTextureEvent[], spans: readonly Span[]) {
  if (spans.length < 5 || spans.some((s,i) => !Number.isFinite(s.startMs) ||
    !Number.isFinite(s.endMs) || s.endMs-s.startMs < 300 ||
    s.startMs < 0 || (i>0 && Math.abs(s.startMs-spans[i-1]!.endMs)>1))) return [];
  const hits = events.filter(e => Number.isFinite(e.timestampMs) && e.strength>=.2 &&
    Number.isFinite(e.strength) && e.energyShares.length===BANDS &&
    e.energyShares.every(v=>Number.isFinite(v)&&v>=0&&v<=1) &&
    Math.abs(e.energyShares.reduce((s,x)=>s+x,0)-1)<.01).sort((a,b)=>a.timestampMs-b.timestampMs);
  const rows: Signature[] = [];
  let cursor=0;
  for (const span of spans) {
    const temporal = Array<number>(CELLS).fill(0), texture = Array<number>(CELLS*BANDS).fill(0);
    while(cursor<hits.length && hits[cursor]!.timestampMs<span.startMs) cursor++;
    let attacks=0;
    while(cursor<hits.length && hits[cursor]!.timestampMs<span.endMs) {
      const hit=hits[cursor++]!, phase=(hit.timestampMs-span.startMs)/(span.endMs-span.startMs)*CELLS;
      const cell=Math.min(CELLS-1,Math.floor(phase)), frac=phase-cell, strength=Math.min(1,hit.strength);
      for(const [at,weight] of [[cell,1-frac],[Math.min(CELLS-1,cell+1),frac]] as const) {
        temporal[at]!+=strength*weight;
        for(let b=0;b<BANDS;b++)texture[at*BANDS+b]!+=strength*weight*Math.sqrt(hit.energyShares[b]!);
      }
      attacks++;
    }
    rows.push({span,attacks,temporal,texture});
  }
  const compare=(a:Signature,b:Signature)=>({temporal:cosine(a.temporal,b.temporal),texture:cosine(a.texture,b.texture)});
  return rows.map((row,i)=>{
    const candidates=rows.slice(Math.max(0,i-8),i).concat(rows.slice(i+1,i+9)).filter(x=>x.attacks>=4);
    const peers=row.attacks>=4?candidates.map(x=>({startMs:x.span.startMs,...compare(row,x)})):[];
    const matches=peers.filter(x=>x.temporal>=.80&&x.texture>=.78);
    const contrasting=peers.filter(x=>x.temporal>=.80&&x.texture<=.62);
    const status=row.attacks<4?"sparse-acoustic-evidence":matches.length>=2?"repeated-band-pattern":
      contrasting.length>=2?"similar-pulse-different-texture":"unverified";
    return {...row.span,attackCount:row.attacks,status,
      repeatedPeers:matches.length,contrastingPeers:contrasting.length,
      bestMatch:matches.sort((a,b)=>b.texture-a.texture)[0]??null,
      strongestContrast:contrasting.sort((a,b)=>b.temporal-a.temporal)[0]??null};
  });
}

/** Unknown downbeat origin: only expose a changing texture interval if
 * every tested origin agrees on an overlapping interval. This is still
 * acoustic evidence, not a verified fill or a new arrangement cue. */
export function consensusDrumTextureRegions(origins: readonly {origin:number;rows:ReturnType<typeof measureDrumPatternEvidence>}[]) {
  if(origins.length<2 || new Set(origins.map(x=>x.origin)).size!==origins.length ||
    origins.some(x=>!x.rows.length)) return [];
  const groups=origins.map(o=>o.rows.filter(r=>r.status==="similar-pulse-different-texture"));
  let common:Span[]=groups[0]!.map(r=>({startMs:r.startMs,endMs:r.endMs}));
  for(const group of groups.slice(1)) {
    common=common.flatMap(a=>group.flatMap(b=>{
      const startMs=Math.max(a.startMs,b.startMs),endMs=Math.min(a.endMs,b.endMs);
      return endMs-startMs>=150?[{startMs,endMs}]:[];
    }));
  }
  return common.sort((a,b)=>a.startMs-b.startMs).reduce((out:Span[],r)=>{
    const last=out.at(-1);
    if(last&&r.startMs<=last.endMs)last.endMs=Math.max(last.endMs,r.endMs);
    else out.push({...r});
    return out;
  },[]);
}

/** Four-beat hypotheses for a trusted beat grid without verified bar
 * origin. A consensus is conditional on this meter hypothesis. */
export function measureFourBeatPatternHypotheses(events:readonly DrumTextureEvent[],grid:readonly number[]) {
  if(grid.length<24 || grid.some((t,i)=>!Number.isFinite(t)||t<0||(i>0&&t<=grid[i-1]!)))return [];
  return [0,1,2,3].map(origin=>{
    const spans:Span[]=[];
    for(let i=origin;i+4<grid.length;i+=4)spans.push({startMs:grid[i]!,endMs:grid[i+4]!});
    return {origin,meterStatus:"unverified" as const,rows:measureDrumPatternEvidence(events,spans)};
  });
}
