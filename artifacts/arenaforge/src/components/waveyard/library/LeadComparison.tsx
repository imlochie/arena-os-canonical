import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LeadGroove } from "@workspace/arena/lib/waveyard/library/lead-groove";

export type LeadPreview = {
  groove: LeadGroove;
  start: number;
  speed: number;
  vocal?: { source: number; at: number };
};

type Props = {
  original: string;
  partner: string;
  parts: { name: string; fromPartner: boolean }[];
  disabled: boolean;
  plan: () => LeadPreview | string;
  renderDeck: (preview: LeadPreview) => ReactNode;
};

export function leadTime(seconds: number) {
  const ticks = Math.round(seconds * 100);
  return Math.floor(ticks / 6000) + ":" + ((ticks % 6000) / 100).toFixed(2).padStart(5, "0");
}

export function LeadComparison({ original, partner, parts, disabled, plan, renderDeck }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [comparison, setComparison] = useState<LeadPreview | string | null>(null);
  const preview = typeof comparison === "string" ? null : comparison;
  useEffect(() => {
    if (preview) dialog.current?.showModal();
  }, [preview]);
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
        onClick={() => setComparison(plan())}>{disabled ? "Pause to compare" : "Preview B lead"}</button>
      {typeof comparison === "string" && <p role="alert" data-testid="lead-refusal">{comparison} Original blend kept.</p>}
      <dialog ref={dialog} aria-label="Preview B lead" onClose={() => setComparison(null)}>
        {preview && <>
          <small>B · Lead preview</small>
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
          <p>Preview this timing with the same takes. Your mix stays on A.</p>
          {renderDeck(preview)}
          <button type="button" className="button secondary" onClick={() => dialog.current?.close()} data-testid="return-lead">
            Back to A · {original}
          </button>
        </>}
      </dialog>
    </section>
  );
}
