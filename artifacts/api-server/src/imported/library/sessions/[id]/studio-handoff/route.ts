
import { isUuid } from "@workspace/arena/lib/api/ids";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import {
  SessionNotFoundError,
  StudioHandoffSelectionError,
  StemSwapRefusedError,
  sendSessionToStudio,
} from "@workspace/arena/lib/waveyard/library/session-service";

export const runtime = "nodejs";

/**
 * POST /api/library/sessions/[id]/studio-handoff — derive an explicit Studio
 * object (project + remix session with tracks REFERENCING the existing stems)
 * from the listening session. No audio is copied; originals are never
 * modified.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    if (!isUuid(id)) return Response.json({ error: "Invalid id parameter." }, { status: 400 });
    let selectedSessionTrackIds: string[] | undefined;
    let keptClock: { startMs: number; endMs: number; rate: number } | undefined;
    let trackEdits: Array<{
      sessionTrackId: string;
      stemMix: Record<string, number>;
      fittedTransforms?: Array<{
        stemType: string;
        stemAssetId: string;
        sourceRate: number;
        pitchShiftSemitones: number;
        fittedGain?: number;
      }>;
    }> | undefined;
    const rawBody = await request.text();
    if (rawBody.trim().length > 0) {
      let body: unknown;
      try {
        body = JSON.parse(rawBody);
      } catch {
        return Response.json({ error: "Invalid handoff request body." }, { status: 400 });
      }
      if (body === null || typeof body !== "object" || Array.isArray(body)) {
        return Response.json({ error: "Invalid handoff request body." }, { status: 400 });
      }
      const requestBody = body as { sessionTrackIds?: unknown; trackEdits?: unknown; keptClock?: unknown };
      if (requestBody.keptClock !== undefined) {
        const c = requestBody.keptClock as { startMs?: number; endMs?: number; rate?: number } | null;
        if (!c || [c.startMs, c.endMs, c.rate].some(n => typeof n !== "number" || !Number.isFinite(n))) {
          return Response.json({ error: "The saved lead clock is invalid." }, { status: 400 });
        }
        keptClock = { startMs: c.startMs!, endMs: c.endMs!, rate: c.rate! };
      }
      const requestedIds = requestBody.sessionTrackIds;
      if (requestedIds !== undefined) {
        if (!Array.isArray(requestedIds) || !requestedIds.every((trackId) => typeof trackId === "string" && isUuid(trackId))) {
          return Response.json({ error: "sessionTrackIds must be an array of session track IDs." }, { status: 400 });
        }
        selectedSessionTrackIds = requestedIds;
      }
      if (requestBody.trackEdits !== undefined) {
        if (!Array.isArray(requestBody.trackEdits) || requestBody.trackEdits.length > 500) {
          return Response.json({ error: "trackEdits must be an array with at most 500 entries." }, { status: 400 });
        }
        const parsedEdits: NonNullable<typeof trackEdits> = [];
        for (const entry of requestBody.trackEdits) {
          if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
            return Response.json({ error: "Each track edit must include a session track ID and mixer values." }, { status: 400 });
          }
          const edit = entry as { sessionTrackId?: unknown; stemMix?: unknown; fittedTransforms?: unknown };
          if (typeof edit.sessionTrackId !== "string" || !isUuid(edit.sessionTrackId)) {
            return Response.json({ error: "Each track edit must include a valid session track ID." }, { status: 400 });
          }
          if (edit.stemMix === null || typeof edit.stemMix !== "object" || Array.isArray(edit.stemMix)) {
            return Response.json({ error: "Each track edit must include mixer values." }, { status: 400 });
          }
          const stemMix: Record<string, number> = {};
          for (const [stemType, value] of Object.entries(edit.stemMix)) {
            if (stemType.length === 0 || stemType.length > 64 || typeof value !== "number" || !Number.isFinite(value)) {
              return Response.json({ error: "Mixer values must be finite numbers keyed by stem type." }, { status: 400 });
            }
            stemMix[stemType] = value;
          }
          let fittedTransforms: NonNullable<NonNullable<typeof trackEdits>[number]["fittedTransforms"]> | undefined;
          if (edit.fittedTransforms !== undefined) {
            if (!Array.isArray(edit.fittedTransforms) || edit.fittedTransforms.length > 32) {
              return Response.json({ error: "Fitted transforms must be an array with at most 32 entries." }, { status: 400 });
            }
            const seenRoles = new Set<string>();
            fittedTransforms = [];
            for (const rawFit of edit.fittedTransforms) {
              if (rawFit === null || typeof rawFit !== "object" || Array.isArray(rawFit)) {
                return Response.json({ error: "Each fitted transform must identify one saved donor stem." }, { status: 400 });
              }
              const fit = rawFit as {
                stemType?: unknown;
                stemAssetId?: unknown;
                sourceRate?: unknown;
                pitchShiftSemitones?: unknown;
                fittedGain?: unknown;
              };
              if (typeof fit.stemType !== "string" || fit.stemType.length === 0 || fit.stemType.length > 64
                || seenRoles.has(fit.stemType)
                || typeof fit.stemAssetId !== "string" || !isUuid(fit.stemAssetId)
                || typeof fit.sourceRate !== "number" || !Number.isFinite(fit.sourceRate)
                || fit.sourceRate < 0.5 || fit.sourceRate > 2
                || typeof fit.pitchShiftSemitones !== "number"
                || !Number.isSafeInteger(fit.pitchShiftSemitones)
                || Math.abs(fit.pitchShiftSemitones) > 11) {
                return Response.json({ error: "A fitted transform has invalid stem, source rate, or pitch values." }, { status: 400 });
              }
              if (fit.fittedGain !== undefined && (typeof fit.fittedGain !== "number"
                || !Number.isFinite(fit.fittedGain) || fit.fittedGain <= 0 || fit.fittedGain > 2)) {
                return Response.json({ error: "A fitted stem has an invalid level trim." }, { status: 400 });
              }
              seenRoles.add(fit.stemType);
              fittedTransforms.push({
                stemType: fit.stemType,
                stemAssetId: fit.stemAssetId,
                sourceRate: fit.sourceRate,
                pitchShiftSemitones: fit.pitchShiftSemitones,
                fittedGain: typeof fit.fittedGain === "number" ? fit.fittedGain : undefined,
              });
            }
          }
          parsedEdits.push({ sessionTrackId: edit.sessionTrackId, stemMix, fittedTransforms });
        }
        trackEdits = parsedEdits;
      }
    }
    const result = await sendSessionToStudio(user.id, id, selectedSessionTrackIds, trackEdits, keptClock);
    return Response.json({ handoff: result }, { status: 201 });
  } catch (error) {
    if (error instanceof SessionNotFoundError) return Response.json({ error: "Session not found." }, { status: 404 });
    if (error instanceof StudioHandoffSelectionError) return Response.json({ error: error.message }, { status: 400 });
    if (error instanceof StemSwapRefusedError) return Response.json({ error: error.message }, { status: 409 });
    if (error instanceof Response) return error;
    throw error;
  }
}
