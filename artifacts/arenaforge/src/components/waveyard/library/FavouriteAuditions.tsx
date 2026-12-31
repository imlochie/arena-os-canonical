"use client";

import {useEffect,useMemo,useRef,useState} from "react";
import type {LibraryTrackSummary} from "@workspace/api-client-react";
import {discoverySourceEvidence,type DiscoveryEvidence,type DiscoveryKeyProjection} from "@workspace/arena/lib/waveyard/library/camelot-wheel";
import {rankFavouriteAuditions} from "@workspace/arena/lib/waveyard/library/favourite-auditions";

/** Explicit, bounded curation retrieval. Opening this shelf never changes a
 * session, transport, preference value or the default discovery ranking. */
export default function FavouriteAuditions({lead,currentLabels,excludedTrackIds,projectKey,disabled,onAddNext}:{
  lead:DiscoveryEvidence;currentLabels:readonly string[];excludedTrackIds:readonly string[];
  projectKey?:(key:string)=>DiscoveryKeyProjection;disabled:boolean;onAddNext:(id:string)=>Promise<void>;
}) {
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(false);
  const [tracks,setTracks]=useState<LibraryTrackSummary[]>([]),[limit,setLimit]=useState(12),[pending,setPending]=useState<string|null>(null);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  async function load() {
    request.current?.abort();const controller=new AbortController();request.current=controller;
    setBusy(true);setError(false);setLimit(12);
    try {
      const response=await fetch("/api/library/tracks?favourites=true&limit=100",{cache:"no-store",signal:controller.signal});
      if(!response.ok)throw new Error("Favourite discovery unavailable");
      const body=await response.json() as {tracks?:LibraryTrackSummary[]};
      if(!Array.isArray(body.tracks))throw new Error("Favourite discovery response invalid");
      if(!controller.signal.aborted)setTracks(body.tracks);
    }catch{
      if(!controller.signal.aborted){setTracks([]);setError(true);}
    }finally{if(!controller.signal.aborted)setBusy(false);}
  }
  const rows=useMemo(()=>rankFavouriteAuditions({lead,currentLabels,excludedTrackIds,projectKey,tracks:tracks.map(track=>({
    id:track.id,title:track.title,artist:track.artist,rating:track.rating,labels:track.labels,
    ...discoverySourceEvidence(track.analysis,{selectedDrumStemId:track.analysis?.isolatedDrumTempo?.stemAssetId??null,
      selectedVocalStemId:track.analysis?.vocalRoleCoverage?.stemAssetId??null,selectedDrumTextureStemId:track.analysis?.drumTextureTargetStemId??null}),
  }))}),[tracks,lead,currentLabels,excludedTrackIds,projectKey]);
  return <div className="wy-camelot-hint" aria-label="Taste discovery">
    <button type="button" className="wy-camelot-next" aria-expanded={open} onClick={()=>{
      if(open){request.current?.abort();setOpen(false);setBusy(false);}else{setOpen(true);void load();}
    }}>{open?"Hide your favourites":"Find your favourites to audition"}</button>
    {open&&<>
      <p>Up to 100 songs you rated four or five stars from across your library, not just recent imports. Your current track's shared labels help order ties. Ratings and labels reflect your taste, not proven mashup fit.</p>
      {busy?<p role="status">Loading your favourites…</p>:error?<p role="status">Couldn't load your favourites.</p>:rows.length===0?<p role="status">No rated favourites outside this session in this shortlist yet. Rate songs four or five stars in your library to use this view, or keep exploring the regular suggestions.</p>:<ul className="wy-camelot-matches" aria-label="Favourite songs to audition">
        {rows.slice(0,limit).map(row=><li key={row.track.id}><span><b>{row.track.title}</b><small>{row.track.artist||"Unknown artist"} · You rated {row.track.rating} stars</small>{row.commonLabels.length>0&&<small>Shared labels: {row.commonLabels.join(", ")}</small>}<small>{row.keyLabel} · {row.tempoLabel}</small></span>
          <button type="button" className="wy-camelot-next" disabled={disabled||pending!==null} aria-label={`Add favourite ${row.track.title} as next`} onClick={async()=>{setPending(row.track.id);try{await onAddNext(row.track.id);}finally{setPending(null);}}}>{pending===row.track.id?"Adding…":"Add next"}</button></li>)}
      </ul>}
      {!busy&&rows.length>limit&&<button type="button" className="wy-camelot-next" onClick={()=>setLimit(n=>n+12)}>Show more favourites ({rows.length-limit})</button>}
      {!busy&&<button type="button" className="wy-camelot-next" onClick={()=>void load()}>Refresh ratings</button>}
    </>}
  </div>;
}
