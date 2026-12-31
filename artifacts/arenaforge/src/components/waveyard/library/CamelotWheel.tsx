"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CAMELOT_CELLS,
  camelotCodeForKey,
  camelotCompatibleCodes,
  hasDiscoveryConfidence,
  discoveryDrumTextureComparable,
  rankCamelotDiscovery,
  type DiscoveryEvidence,
  type DiscoveryTrack,
  type DiscoveryRoleFocus,
  type DiscoveryDrumTextureDirection,
  type DiscoveryDrumTextureTarget,
} from "@workspace/arena/lib/waveyard/library/camelot-wheel";

import FavouriteAuditions from "./FavouriteAuditions";
import {resolveSessionKeyMatch,type SessionKeyMode} from "@workspace/arena/lib/waveyard/library/session-key-matching";

type CamelotTrack = DiscoveryTrack;

export default function CamelotWheel({
  currentTrackId,
  currentEvidence,
  currentTasteLabels=[],
  tasteExcludedTrackIds=[],
  currentContext,
  contextualDrumTexture=false,
  onMeasureDrumTexture,
  onMeasureCandidateDrumTexture,
  drumTextureBusyStemId,
  candidateDrumTextureNotice,
  measuringDrumTexture=false,
  drumTextureNotice,
  nextTrackId,
  nextEvidence,
  tracks,
  libraryTracks,
  disabled = false,
  keyMode = "off",
  keyCorrectionAvailable = false,
  onSetNext,
  onAddNext,
}: {
  currentTrackId: string;
  currentEvidence: DiscoveryEvidence;
  currentTasteLabels?:readonly string[];
  tasteExcludedTrackIds?:readonly string[];
  currentContext: { leadLabel: string; tempoLabel: string; keyLabel: string; drumTextureTitle: string|null };
  contextualDrumTexture?:boolean;
  onMeasureDrumTexture?:()=>Promise<void>;
  onMeasureCandidateDrumTexture?:(target:DiscoveryDrumTextureTarget)=>Promise<void>;
  drumTextureBusyStemId?:string|null;
  candidateDrumTextureNotice?:{stemId:string;message:string}|null;
  measuringDrumTexture?:boolean;
  drumTextureNotice?:string|null;
  nextTrackId: string | null;
  nextEvidence: DiscoveryEvidence;
  tracks: CamelotTrack[];
  libraryTracks: CamelotTrack[];
  disabled?: boolean;
  keyMode?: SessionKeyMode;
  keyCorrectionAvailable?: boolean;
  onSetNext: (sessionTrackId: string) => Promise<void>;
  onAddNext: (trackId: string) => Promise<void>;
}) {
  const [roleFocus,setRoleFocus]=useState<DiscoveryRoleFocus>("any");
  const [drumTextureDirection,setDrumTextureDirection]=useState<DiscoveryDrumTextureDirection>("closer");
  const [chosenCode, setChosenCode] = useState<CamelotCellCode | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [sessionLimit,setSessionLimit]=useState(24);
  const [libraryLimit,setLibraryLimit]=useState(24);
  const currentKey = currentEvidence.key;
  const nextKey = nextEvidence.key;
  const currentCode = camelotCodeForKey(currentKey);
  const nextCode = camelotCodeForKey(nextKey);
  const supportedLead = currentCode !== null && hasDiscoveryConfidence(currentEvidence.keyConfidence);
  const supportedNext = nextCode !== null && hasDiscoveryConfidence(nextEvidence.keyConfidence);
  const focusCode = chosenCode ?? (supportedLead ? currentCode : null);
  const currentCompatible = useMemo(() => new Set(camelotCompatibleCodes(currentCode)), [currentCode]);
  const projectKey = useMemo(() => keyCorrectionAvailable && (keyMode === "camelot" || keyMode === "match")
    ? (sourceKey:string) => resolveSessionKeyMatch(keyMode,currentEvidence.key,sourceKey) : undefined,
    [keyCorrectionAvailable,keyMode,currentEvidence.key]);
  const matches = useMemo(() => rankCamelotDiscovery({lead:currentEvidence,tracks,currentTrackId,chosenCode,projectKey,roleFocus,contextualDrumTexture,drumTextureDirection}),
    [currentEvidence,tracks,currentTrackId,chosenCode,projectKey,roleFocus,contextualDrumTexture,drumTextureDirection]);
  const libraryMatches = useMemo(() => rankCamelotDiscovery({lead:currentEvidence,tracks:libraryTracks,chosenCode,projectKey,roleFocus,contextualDrumTexture,drumTextureDirection}),
    [currentEvidence,libraryTracks,chosenCode,projectKey,roleFocus,contextualDrumTexture,drumTextureDirection]);
  useEffect(() => setChosenCode(null), [currentTrackId]);
  const chooseKey=(code:CamelotCellCode|null)=>{
    setChosenCode(code);setSessionLimit(24);setLibraryLimit(24);
  };

  const nextIsCompatible = supportedLead && supportedNext && nextCode !== null && currentCompatible.has(nextCode);
  const keyStatus = currentCode === null || nextCode === null
    ? "Current or next key unavailable."
    : !supportedLead || !supportedNext
      ? "Key estimates are tentative; audition to confirm."
      : nextIsCompatible
        ? "Next key is in the Camelot neighborhood."
        : "Next key is outside the Camelot neighbors.";

  const measureCandidate=(track:CamelotTrack)=>roleFocus==="drums"&&track.drumTextureTarget&&onMeasureCandidateDrumTexture?(
    <div><button type="button" className="wy-camelot-next" disabled={disabled||measuringDrumTexture}
      aria-label={`Analyze drum character for ${track.title}`} onClick={()=>void onMeasureCandidateDrumTexture(track.drumTextureTarget!)}>
      {drumTextureBusyStemId===track.drumTextureTarget.stemId?"Analyzing…":"Analyze drums"}
    </button>{candidateDrumTextureNotice?.stemId===track.drumTextureTarget.stemId&&<small role="status">{candidateDrumTextureNotice.message}</small>}</div>
  ):null;
  return (
    <section className="wy-camelot-panel" aria-label="Camelot harmonic matching" data-testid="session-camelot-wheel">
      <div className="wy-camelot-heading">
        <div>
          <span className="eyebrow">Harmonic mixing</span>
          <h3>Camelot wheel</h3>
        </div>
        <span className={nextIsCompatible ? "wy-camelot-status compatible" : "wy-camelot-status"}>
          {keyStatus}
        </span>
      </div>
      <div className="wy-camelot-hint" data-testid="discovery-reference" aria-label="Discovery reference">
        <p data-testid="discovery-mode"><b>{chosenCode ? `Browsing ${chosenCode} · not a fit to this mix` : "Suggestions for current mix"}</b></p>
        <p data-testid="discovery-lead-reference">Lead: {currentContext.leadLabel}</p>
        <p data-testid="discovery-tempo-reference">Rhythm: {currentContext.tempoLabel}</p>
        <p data-testid="discovery-key-reference">Key: {currentContext.keyLabel}</p>
      </div>
      <label className="wy-camelot-hint">Audition focus <select aria-label="Discovery audition focus" value={roleFocus} onChange={e=>{setRoleFocus(e.target.value as DiscoveryRoleFocus);setSessionLimit(24);setLibraryLimit(24);}}>
        <option value="any">Any role</option><option value="vocal">Vocal donor</option><option value="backing">Backing source</option><option value="drums">Drums donor</option>
      </select></label>
      {(roleFocus==="vocal"||roleFocus==="backing")&&<p className="wy-camelot-hint">Prioritizes measured vocal-role signal within the same key and tempo neighborhood. Sparse signal is not proof a song is instrumental.</p>}
      {roleFocus==="drums"&&<>
        <p className="wy-camelot-hint" data-testid="discovery-drum-reference">{currentContext.drumTextureTitle
          ?`Drum texture reference: ${currentContext.drumTextureTitle} selected source · ${discoveryDrumTextureComparable(currentEvidence.drumTexture)?"measured texture distance reorders only within the same key and tempo tier.":"incomplete band evidence; ranking is unchanged."}`
          :"Current drum texture unverified · ranking is unchanged."} Source-time, unwarped texture, not confirmed drum patterns, groove or quality. Contrast remains available to audition.</p>
        {contextualDrumTexture&&discoveryDrumTextureComparable(currentEvidence.drumTexture)&&<label className="wy-camelot-hint">Drum texture order <select aria-label="Drum texture order" value={drumTextureDirection} onChange={e=>setDrumTextureDirection(e.target.value as DiscoveryDrumTextureDirection)}>
          <option value="closer">Closer measured texture</option><option value="contrast">More texture contrast</option><option value="none">Do not sort by texture</option>
        </select></label>}
        {onMeasureDrumTexture&&<button type="button" className="wy-camelot-next" disabled={disabled||measuringDrumTexture} onClick={()=>void onMeasureDrumTexture()}>{measuringDrumTexture?"Analyzing…":"Analyze drum character"}</button>}
        {drumTextureNotice&&<p role="status" className="wy-camelot-hint">{drumTextureNotice}</p>}
      </>}
      <p className="wy-camelot-pair">
        <span>Lead <b>{currentCode ?? "—"}</b>{currentKey ? ` · ${currentKey}` : " · key unknown"}</span>
        <span aria-hidden="true">→</span>
        <span>Next <b>{nextCode ?? "—"}</b>{nextKey ? ` · ${nextKey}` : " · key unknown"}</span>
      </p>
      <div className="wy-camelot-wheel" role="group" aria-label="Choose a key neighborhood for session and library tracks">
        <div className="wy-camelot-core" aria-hidden="true"><b>KEY</b><span>A / B</span></div>
        {CAMELOT_CELLS.map((cell) => {
          const angle = ((cell.number - 1) * 30 - 90) * Math.PI / 180;
          const radius = cell.mode === "B" ? 104 : 66;
          const left = 50 + Math.sin(angle) * radius / 2.45;
          const top = 50 - Math.cos(angle) * radius / 2.45;
          const isCurrent = cell.code === currentCode;
          const isNext = cell.code === nextCode;
          const isCompatible = supportedLead && currentCompatible.has(cell.code);
          const isChosen = cell.code === focusCode;
          return (
            <button
              key={cell.code}
              type="button"
              className={[
                "wy-camelot-cell",
                cell.mode === "A" ? "minor" : "major",
                isCompatible ? "compatible" : "",
                isCurrent ? "current" : "",
                isNext ? "next" : "",
                isChosen ? "chosen" : "",
              ].filter(Boolean).join(" ")}
              style={{ left: `${left}%`, top: `${top}%` }}
              title={`${cell.code} · ${cell.key}${isCompatible ? " · neighbor of current key estimate" : ""}`}
              aria-label={`Choose ${cell.code}, ${cell.key}`}
              aria-pressed={isChosen}
              data-testid={`camelot-key-${cell.code}`}
              onClick={() => chooseKey(cell.code)}
            >
              <b>{cell.code}</b>
              <small>{cell.key.split(" ")[0]}</small>
            </button>
          );
        })}
      </div>
      <p className="wy-camelot-hint">
        {chosenCode
          ? `Browsing ${chosenCode}; ranked by tempo evidence. This is not a fit to the current mix.`
          : supportedLead
            ? projectKey ? "Ranked by key and tempo; includes modest shifts in your active key mode. Tap a key to browse originals."
              : "Ranked by key and tempo evidence. Tap any key to browse."
            : "Current key is unconfirmed: tempo-first discovery. Tap any key to narrow results."}
      </p>
      {chosenCode !== null && <button type="button" className="wy-camelot-next" onClick={() => chooseKey(null)}>Back to current mix</button>}
      {roleFocus==="any"&&chosenCode===null&&contextualDrumTexture&&!currentEvidence.manualTempo&&discoveryDrumTextureComparable(currentEvidence.drumTexture)&&
        <p className="wy-camelot-hint" data-testid="discovery-context-texture">Within the same key and tempo tier, the closest measured drum texture comes first. The distance compares source-time event rate, activity, relative band level and event gaps over the full track and four quarters. It is not a musical fit or quality score.</p>}
      <p className="wy-camelot-hint">Source estimates guide auditioning, not confirmed phrase, chord, or rhythmic alignment.</p>
      <FavouriteAuditions lead={currentEvidence} currentLabels={currentTasteLabels} excludedTrackIds={tasteExcludedTrackIds} projectKey={projectKey} disabled={disabled||pendingId!==null} onAddNext={async id=>{setPendingId(`library:${id}`);try{await onAddNext(id);}finally{setPendingId(null);}}}/>
      {matches.length > 0 && (
        <>
          <p className="wy-camelot-hint">In this session</p>
          <ul className="wy-camelot-matches" aria-label="Suggested tracks in this session">
          {matches.slice(0,sessionLimit).map((track) => {
            const code = camelotCodeForKey(track.key);
            const alreadyNext = track.id === nextTrackId;
            return (
              <li key={track.id} data-discovery-tempo={track.tempo} data-discovery-key={track.harmonic} data-discovery-drum-texture={track.drumTextureRelation} data-discovery-texture-distance={track.contextualTextureDistance}>
                <span><b>{track.title}</b><small>{code && track.key ? `${code} · ${track.key}` : "Key unknown"} · {track.keyLabel}</small><small>{track.tempoLabel}</small>{track.vocalRoleLabel&&<small>{track.vocalRoleLabel}</small>}{track.drumTextureLabel&&<small>{track.drumTextureLabel}</small>}{track.contextualTextureLabel&&<small data-testid="discovery-contextual-texture-label">{track.contextualTextureLabel}</small>}</span>
                {measureCandidate(track)}
                <button
                  type="button"
                  className="wy-camelot-next"
                  disabled={disabled || pendingId !== null || alreadyNext}
                  aria-label={alreadyNext ? `${track.title} is already next` : `Set ${track.title} as next`}
                  onClick={async () => {
                    setPendingId(track.id);
                    try {
                      await onSetNext(track.id);
                    } finally {
                      setPendingId(null);
                    }
                  }}
                >
                  {pendingId === track.id ? "Moving…" : alreadyNext ? "Up next" : "Set next"}
                </button>
              </li>
            );
          })}
          </ul>
          {matches.length>sessionLimit&&<button type="button" className="wy-camelot-next" onClick={()=>setSessionLimit(n=>n+24)}>Show more session tracks ({matches.length-sessionLimit})</button>}
        </>
      )}
      {libraryMatches.length > 0 && (
        <>
          <p className="wy-camelot-hint">From your library</p>
          <ul className="wy-camelot-matches" aria-label="Suggested tracks in your library">
            {libraryMatches.slice(0,libraryLimit).map((track) => {
              const code = camelotCodeForKey(track.key);
              const pendingKey = `library:${track.id}`;
              return (
                <li key={track.id} data-discovery-tempo={track.tempo} data-discovery-key={track.harmonic} data-discovery-drum-texture={track.drumTextureRelation} data-discovery-texture-distance={track.contextualTextureDistance}>
                  <span><b>{track.title}</b><small>{code && track.key ? `${code} · ${track.key}` : "Key unknown"} · {track.keyLabel}{track.artist ? ` · ${track.artist}` : ""}</small><small>{track.tempoLabel}</small>{track.vocalRoleLabel&&<small>{track.vocalRoleLabel}</small>}{track.drumTextureLabel&&<small>{track.drumTextureLabel}</small>}{track.contextualTextureLabel&&<small data-testid="discovery-contextual-texture-label">{track.contextualTextureLabel}</small>}</span>
                  {measureCandidate(track)}
                  <button
                    type="button"
                    className="wy-camelot-next"
                    disabled={disabled || pendingId !== null}
                    aria-label={`Add ${track.title} as next`}
                    onClick={async () => {
                      setPendingId(pendingKey);
                      try {
                        await onAddNext(track.id);
                      } finally {
                        setPendingId(null);
                      }
                    }}
                  >
                    {pendingId === pendingKey ? "Adding…" : "Add next"}
                  </button>
                </li>
              );
            })}
          </ul>
          {libraryMatches.length>libraryLimit&&<button type="button" className="wy-camelot-next" onClick={()=>setLibraryLimit(n=>n+24)}>Show more library tracks ({libraryMatches.length-libraryLimit})</button>}
        </>
      )}
      {matches.length === 0 && libraryMatches.length === 0 && (
        <p className="wy-camelot-empty">
          {chosenCode || supportedLead
            ? `No tracks in this key neighborhood. Choose another key to explore.`
            : "No other candidates in this session or library yet."}
        </p>
      )}
    </section>
  );
}

type CamelotCellCode = (typeof CAMELOT_CELLS)[number]["code"];
