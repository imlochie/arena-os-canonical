import { requireLocalPrivacyAccess } from "../local-access";
import { db } from "@workspace/db";
import {
  arcadeGames,
  assistants,
  battleMessages,
  battles,
  chatMessages,
  chats,
  collabContributions,
  collabs,
  councilArtifacts,
  councilRuns,
  privacyEvents,
  promptTemplates,
} from "@workspace/db/schema";
import { sql } from "drizzle-orm";
import { DATA_POLICY } from "@workspace/arena/lib/privacy";

export const dynamic = "force-dynamic";

// GET → data inventory: what is stored where (right-to-know).
export async function GET(req: Request) {
  const denied = requireLocalPrivacyAccess(req);
  if (denied) return denied;
  try {
    const count = async (table: any) => {
      const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(table);
      return r?.n ?? 0;
    };
    const [battlesN, msgsN, collabsN, contribsN, chatsN, chatMsgsN, asstN, tplN, eventsN, arcadeN, councilN, councilArtN] =
      await Promise.all([
        count(battles),
        count(battleMessages),
        count(collabs),
        count(collabContributions),
        count(chats),
        count(chatMessages),
        count(assistants),
        count(promptTemplates),
        count(privacyEvents),
        count(arcadeGames),
        count(councilRuns),
        count(councilArtifacts),
      ]);
    let dbBytes: number | null = null;
    try {
      const res = await db.execute(sql`select pg_database_size(current_database())::int as b`);
      const rows = (res as unknown as { rows?: { b?: number }[] }).rows;
      dbBytes = rows?.[0]?.b ?? null;
    } catch {}
    const [voted] = await db
      .select({ n: sql<number>`count(*) filter (where winner is not null)::int` })
      .from(battles);
    return Response.json({
      policy: DATA_POLICY,
      stored: {
        battles: battlesN,
        battleMessages: msgsN,
        votes: voted?.n ?? 0,
        collabs: collabsN,
        collabContributions: contribsN,
        chats: chatsN,
        chatMessages: chatMsgsN,
        assistants: asstN,
        templates: tplN,
        arcade: arcadeN,
        councilRuns: councilN,
        councilArtifacts: councilArtN,
        auditEvents: eventsN,
      },
      dbBytes,
      residency: "Arena server database",
      training: "not used by Arena to train models",
    }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "summary failed" }, { status: 500 });
  }
}
