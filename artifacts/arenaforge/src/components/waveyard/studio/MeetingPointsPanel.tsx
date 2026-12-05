"use client";

import type { MusicalMeetingPoint } from "@workspace/arena/lib/waveyard/types";

export function MeetingPointsPanel({ points, busyId, message, onAccept }: {
  points: MusicalMeetingPoint[];
  busyId: string | null;
  message: string | null;
  onAccept: (point: MusicalMeetingPoint) => void;
}) {
  if (!points.length && !message) return null;
  return <section className="meeting-points-panel" aria-label="Musical meeting points">
    <div className="panel-title"><div><span className="eyebrow">Editing assistant</span><h3>Where this fits</h3></div><span>{points.length} placement{points.length === 1 ? "" : "s"}</span></div>
    {points.length ? <div className="meeting-points-grid">{points.map((point) => <article className={`meeting-point ${point.state}`} key={point.id} data-testid={`meeting-point-${point.id}`}>
      <div className="meeting-point-block"><span>{point.state.toUpperCase()}</span><b>{point.barCount !== null ? `${point.barCount} BARS` : `${(point.target.durationMs / 1000).toFixed(1)}s PHRASE`}</b><small>Timeline {(point.target.timelineStartMs / 1000).toFixed(1)}–{((point.target.timelineStartMs + point.target.durationMs) / 1000).toFixed(1)}s</small></div>
      <div><h4>{point.sectionAligned ? "Section aligned here" : "Timeline window"}</h4><p>{point.reasons.slice(0, 4).join(" · ")}</p><dl><dt>Tempo</dt><dd>{point.tempoSyncEnabled ? `${point.tempoRatio?.toFixed(4)}× transform` : "Native"}</dd><dt>Key</dt><dd>{point.keyShiftSemitones === null ? "Unavailable" : point.keySyncEnabled ? `${point.keyShiftSemitones >= 0 ? "+" : ""}${point.keyShiftSemitones} semitones` : "Native"}</dd><dt>Phrase</dt><dd>{point.phraseAligned ? "Boundary aligned" : "Not asserted"}</dd>
        {point.vocalCollisionEvidence && <><dt>Both vocal performances</dt><dd>{point.vocalCollisionEvidence.status === "measured"
          ? `${Math.round(point.vocalCollisionEvidence.overlapRatio * 100)}% of incoming active vocals overlap host vocals (${(point.vocalCollisionEvidence.collisionMs / 1000).toFixed(1)}s / ${(point.vocalCollisionEvidence.donorActiveMs / 1000).toFixed(1)}s)`
          : point.vocalCollisionEvidence.status === "no-donor-activity"
            ? "No confident incoming vocal activity; not treated as a clear fit"
            : "Paired activity unavailable; host-window evidence shown separately"}</dd></>}
        {(point.target.backingClipIds?.length ?? 0) > 1 && <><dt>Backing continuity</dt><dd>{point.target.backingClipIds!.length} source-continuous clips; vocal phrase stays intact</dd></>}
        {point.vocalSlotEvidence && <><dt>Host vocal layer</dt><dd>{point.vocalSlotEvidence.status === "measured"
          ? `${Math.round(point.vocalSlotEvidence.overlapRatio * 100)}% confidence-qualified activity in this window`
          : point.vocalSlotEvidence.status === "no-existing-vocal-clip" ? "No potentially audible existing vocal clip" : "Activity uncertain or unavailable"}</dd></>}
      </dl>
      {point.vocalSlotEvidence && <small>Paired overlap follows tempo adjustment and saved volume automation, excluding incoming rests and explicit fader silence. Muted and solo-excluded tracks are ignored. Silent backing windows are omitted; partial dropouts remain available. These are activity cues, not lyric timing, leakage detection, or a quality verdict.</small>}
      <button className="button" disabled={busyId !== null || point.state === "experimental"} onClick={() => onAccept(point)}>{busyId === point.id ? "Adding…" : "Add here"}</button></div>
    </article>)}</div> : <p className="notice">{message}</p>}
    {message && points.length > 0 && <p className="notice" role="status">{message}</p>}
  </section>;
}
