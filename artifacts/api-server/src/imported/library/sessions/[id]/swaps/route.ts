
import { z } from "zod";
import { isUuid } from "@workspace/arena/lib/api/ids";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import {
  SessionNotFoundError,
  SessionTrackNotFoundError,
  StemSwapRefusedError,
  TrackNotInLibraryError,
  getSession,
  recordStemSwap,
  saveStemSelection,
  removeStemSwap,
} from "@workspace/arena/lib/waveyard/library/session-service";

export const runtime = "nodejs";

/** GET /api/library/sessions/[id]/swaps — the swap ledger (provenance). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    if (!isUuid(id)) return Response.json({ error: "Invalid id parameter." }, { status: 400 });
    const session = await getSession(user.id, id);
    return Response.json({ swaps: session.swaps });
  } catch (error) {
    if (error instanceof SessionNotFoundError) return Response.json({ error: "Session not found." }, { status: 404 });
    if (error instanceof Response) return error;
    throw error;
  }
}

const swapSchema = z.object({
  sessionTrackId: z.string().uuid(),
  stemType: z.string().min(1).max(64),
  toTrackId: z.string().uuid(),
  atSeconds: z.number().min(0).optional(),
  donorEntryOffsetMs: z.number().int().min(0).max(86_400_000).nullable().optional(),
  passageShift: z.number().int().min(-4).max(4).nullable().optional(),
  fittedStretchRatio: z.number().min(.8).max(1.25).nullable().optional(),
  fittedGain: z.number().min(.5).max(2).nullable().optional(),
  selectionOnly: z.boolean().optional(),
  expectedSwapId: z.string().uuid().optional(),
  toStemAssetId: z.string().uuid().nullable().optional(),
  grooveAnchorTrackId: z.string().uuid().nullable().optional(),
  grooveAnchorStemAssetId: z.string().uuid().nullable().optional(),
});

/** POST /api/library/sessions/[id]/swaps — record a REAL stem swap (validated
 * against actual stem rows; passthrough full-source rows cannot donate). */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    if (!isUuid(id)) return Response.json({ error: "Invalid id parameter." }, { status: 400 });
    const parsed = swapSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: "A session track, stem type, and donor track are required." }, { status: 400 });
    const input = { ownerId: user.id, sessionId: id, ...parsed.data, atSeconds: parsed.data.atSeconds ?? 0 };
    if (input.selectionOnly && input.donorEntryOffsetMs != null && !input.expectedSwapId) {
      const selection = await saveStemSelection(input);
      return Response.json({ sessionId: id, selection }, { status: 201 });
    }
    const session = await recordStemSwap(input);
    return Response.json({ session }, { status: 201 });
  } catch (error) {
    if (error instanceof SessionNotFoundError) return Response.json({ error: "Session not found." }, { status: 404 });
    if (error instanceof SessionTrackNotFoundError) return Response.json({ error: "Session track not found." }, { status: 404 });
    if (error instanceof TrackNotInLibraryError) return Response.json({ error: "Track not found." }, { status: 404 });
    if (error instanceof StemSwapRefusedError) return Response.json({ error: error.message }, { status: 409 });
    if (error instanceof Response) return error;
    throw error;
  }
}

/** DELETE /api/library/sessions/[id]/swaps?swapId=… — remove a swap record. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireUser();
    const { id } = await params;
    const swapId = new URL(request.url).searchParams.get("swapId") ?? "";
    if (!isUuid(id) || !isUuid(swapId)) return Response.json({ error: "Invalid id parameter." }, { status: 400 });
    const session = await removeStemSwap(user.id, id, swapId);
    return Response.json({ session });
  } catch (error) {
    if (error instanceof SessionNotFoundError) return Response.json({ error: "Session not found." }, { status: 404 });
    if (error instanceof Response) return error;
    throw error;
  }
}
