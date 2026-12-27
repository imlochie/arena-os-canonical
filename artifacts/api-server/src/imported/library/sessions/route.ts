
import { z } from "zod";
import { requireUser } from "@workspace/arena/lib/waveyard/local-context";
import { createSession, listSessions, saveLeadCopy, SessionNotFoundError, StemSwapRefusedError } from "@workspace/arena/lib/waveyard/library/session-service";

export const runtime = "nodejs";

/** GET /api/library/sessions — the owner's listening sessions. */
export async function GET() {
  try {
    const user = await requireUser();
    return Response.json({ sessions: await listSessions(user.id) });
  } catch (error) {
    if (error instanceof Response) return error;
    throw error;
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(160),
  leadCopy: z.object({
    sessionId: z.string().uuid(),
    itemId: z.string().uuid(),
    swapIds: z.array(z.string().uuid()).min(1).max(4),
    transition: z.record(z.string(), z.unknown()),
    stemMix: z.record(z.string(), z.number().finite()),
    keyMatchMode: z.enum(["off", "match", "camelot", "preserve"]),
    keyShifts: z.record(z.string(), z.object({ trackId: z.string().uuid(), semitones: z.number().int() })),
  }).optional(),
});

/** POST /api/library/sessions — create a session. */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return Response.json({ error: parsed.error.issues.some(issue => issue.path[0] === "leadCopy") ? "Invalid lead copy." : "A session name is required." }, { status: 400 });
    const session = parsed.data.leadCopy
      ? await saveLeadCopy(user.id, parsed.data.name, parsed.data.leadCopy)
      : await createSession(user.id, parsed.data.name);
    return Response.json({ session }, { status: 201 });
  } catch (error) {
    if (error instanceof SessionNotFoundError) return Response.json({ error: error.message }, { status: 404 });
    if (error instanceof StemSwapRefusedError) return Response.json({ error: error.message }, { status: 409 });
    if (error instanceof Response) return error;
    throw error;
  }
}
