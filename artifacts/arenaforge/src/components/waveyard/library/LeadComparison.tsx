import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "@/routing/Link";
import type { LeadGroove } from "@workspace/arena/lib/waveyard/library/lead-groove";
import type { LeadClockWitness } from "@workspace/arena/lib/waveyard/library/lead-clock-witness";

export type LeadPreview = {
  groove: LeadGroove;
  /** Exact clocks heard in the preview; legacy reopened copies can derive one. */
  witness: LeadClockWitness | null;
  hostBeatGridMs: number[];
  partnerBpm: number;
  parkOriginal: boolean;
  drumBreaks: number[];
  start: number;
  speed: number;
  vocal?: { source: number; at: number };
};

type Props = {
  original: string;
  partner: string;
  parts: { name: string; fromPartner: boolean }[];
  disabled: boolean;
  onPark: (park: boolean) => void;
  onChoosePart: (role: string) => void;
  plan: (cue?: number) => LeadPreview | string;
  earlierCue: number;
  save: (preview: LeadPreview) => Promise<string>;
  renderDeck: (preview: LeadPreview) => ReactNode;
};

export function leadTime(seconds: number) {
  const ticks = Math.round(seconds * 100);
  return Math.floor(ticks / 6000) + ":" + ((ticks % 6000) / 100).toFixed(2).padStart(5, "0");
}

export function LeadComparison({ original, partner, parts, disabled, onPark, onChoosePart, plan, earlierCue, save, renderDeck }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [comparison, setComparison] = useState<LeadPreview | string | null>(null);
  const [alternative, setAlternative] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [copy, setCopy] = useState<string>();
  const [error, setError] = useState<string>();
  const compare = (cue?: number) => {
    const result = plan(cue);
    setCopy(undefined);
    setError(undefined);
    setComparison(result);
    setAlternative(typeof result === "string" && typeof plan(earlierCue) !== "string" ? earlierCue : null);
  };
  const preview = typeof comparison === "string" ? null : comparison;
  useEffect(() => {
    if (!preview) return;
    dialog.current?.showModal();
    if (!preview.parkOriginal) return;
    onPark(true);
    return () => onPark(false);
  }, [preview, onPark]);
  const vocal = preview?.vocal;
  const sources = <ul>{parts.map(part => <li key={part.name}>
    {part.name} <strong>{part.fromPartner ? "B" : "A"}</strong>
  </li>)}</ul>;
  return (
    <section className="wy-ab" aria-label="Compare leads">
      <div><small>A · Original lead</small><strong>{original}</strong></div>
      <div><small>B · Alternate lead</small><strong>{partner}</strong></div>
      {sources}
      <button type="button" className="button" disabled={disabled} data-testid="preview-lead"
        onClick={() => compare()}>{disabled ? "Pause to compare" : "Preview B lead"}</button>
      {typeof comparison === "string" && <p role="alert" data-testid="lead-refusal">{comparison} Original blend kept.</p>}
      {alternative !== null && !preview && <button type="button" className="button secondary"
        disabled={disabled} data-testid="earlier-lead" onClick={() => compare(alternative)}>
        Try these takes from A · {leadTime(alternative)}
      </button>}
      <dialog ref={dialog} aria-label="Preview B lead" onCancel={event => { if (saving) event.preventDefault(); }} onClose={() => setComparison(null)}>
        {preview && <>
          <small>B · Lead comparison</small>
          <h2>{partner}</h2>
          <p>A · {original}</p>
          {sources}
          {vocal && <p data-testid="lead-vocal-cue">
            B vocal take · {leadTime(vocal.source)}.{" "}
            {vocal.at > preview.start ? <>
              A sings first. B enters {((preview.groove.leadAt(vocal.at * 1000)
                - preview.groove.leadAt(preview.start * 1000)) / 1000 / preview.speed).toFixed(2)} s
              after Play instead of {((vocal.at - preview.start) / preview.speed).toFixed(2)} s.
            </> : "Already active at this cue."}
          </p>}
          <p>{preview.groove.limit} at {leadTime(preview.groove.leadAt(preview.groove.endMs) / 1000)} on B. Your mix stays on A.</p>
          {preview.drumBreaks.length > 0 && <p data-testid="lead-drum-rests">
            The selected drums go quiet on B at {preview.drumBreaks.slice(0, 3).map(leadTime).join(", ")}
            {preview.drumBreaks.length > 3 ? " and later" : ""}.
            <button type="button" className="button secondary" onClick={() => {
              dialog.current?.close();
              onChoosePart("drums");
            }}>Back to A · Try another drum passage</button>
          </p>}
          {renderDeck(preview)}
          {copy
            ? <Link className="button secondary" data-testid="open-lead-copy" href={`/waveyard/session/${copy}`}>Open saved B blend</Link>
            : <button type="button" data-testid="save-lead-copy" disabled={saving || preview.speed !== 1}
                className="button secondary" onClick={async () => {
                  setSaving(true);
                  setError(undefined);
                  try { setCopy(await save(preview)); }
                  catch (e) { setError(e instanceof Error ? e.message : "Could not save this blend."); }
                  finally { setSaving(false); }
                }}>{saving ? "Saving…" : preview.speed !== 1 ? "Reset manual speed to save B" : "Keep this lead · Save B separately"}</button>}
          {error && <p role="alert">{error}</p>}
          <button type="button" className="button secondary" disabled={saving} onClick={() => dialog.current?.close()} data-testid="return-lead">
            Back to A · {original}
          </button>
        </>}
      </dialog>
    </section>
  );
}
