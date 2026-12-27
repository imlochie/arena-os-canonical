import type { TimedLyricSegment } from "../transcription/lyric-recurrence";

const MAX_BYTES=1_000_000,MAX_CUES=2000;
function seconds(raw:string):number|null {
 const m=raw.match(/^(?:(\d{1,3}):)?(\d{2}):(\d{2})[.,](\d{3})$/);
 if(!m)return null;
 const h=Number(m[1]??0),minutes=Number(m[2]),s=Number(m[3]);
 return minutes<60&&s<60?h*3600+minutes*60+s+Number(m[4])/1000:null;
}
/** Strict local import of user-supplied SRT/VTT. No time invention,
 * downloading, or inferring per-word timestamps from a caption span.
 * Reject malformed/overlapping or wrong-duration cues rather than fixing
 * them silently. Text stays in the local UI. */
export function parseLocalSubtitleContext(raw:string,durationMs:number):{ok:true;segments:TimedLyricSegment[]}|{ok:false;reason:string}{
 if(!Number.isFinite(durationMs)||durationMs<=0||raw.length>MAX_BYTES)return {ok:false,reason:"Invalid source duration or subtitle file is too large."};
 const normalized=raw.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n").trim();
 const vtt=/^WEBVTT(?:[ \t].*)?\n/.test(normalized);
 const content=vtt?normalized.replace(/^WEBVTT[^\n]*\n+/,""):normalized;
 const segments:TimedLyricSegment[]=[];
 for(const block of content.split(/\n[ \t]*\n+/)){
  const lines=block.split("\n").map(l=>l.trim()).filter(Boolean);
  if(!lines.length)continue;
  if(vtt&&/^(NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0]!))continue;
  const idx=lines.findIndex(l=>l.includes("-->"));
  if(idx<0||idx>1||idx===1&&!vtt&&!/^\d+$/.test(lines[0]!))return {ok:false,reason:"A subtitle cue is missing a valid timing line."};
  const timing=lines[idx]!.match(/^(\S+)\s+-->\s+(\S+)(?:\s+.*)?$/);
  if(!timing)return {ok:false,reason:"A subtitle cue has an invalid timecode."};
  const start=seconds(timing[1]!),end=seconds(timing[2]!);
  const text=lines.slice(idx+1).join(" ").replace(/<[^>]*>/g,"").trim();
  if(start===null||end===null||end<=start||end*1000>durationMs+1||!text||
    (segments.length&&start<segments.at(-1)!.end))return {ok:false,reason:"Cue timing overlaps, is malformed, or exceeds this source."};
  segments.push({start,end,text});
  if(segments.length>MAX_CUES)return {ok:false,reason:"Subtitle contains too many cues."};
 }
 return segments.length?{ok:true,segments}:{ok:false,reason:"No timestamped cues found."};
}
