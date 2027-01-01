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
  modelCategoryRatings,
  models,
  privacyEvents,
  promptTemplates,
} from "@workspace/db/schema";
import { eq, sql } from "drizzle-orm";
import { logPrivacyEvent } from "@workspace/arena/lib/privacy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// DELETE → right to erasure. ?scope=all|battles|chats|collabs|arcade|council|library|audit&resetElo=1&confirm=yes
export async function DELETE(req: Request) {
  const denied = requireLocalPrivacyAccess(req);
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const scopes = url.searchParams.getAll("scope");
    const confirms = url.searchParams.getAll("confirm");
    const resets = url.searchParams.getAll("resetElo");
    const scope = scopes[0];
    if (scopes.length !== 1 || !["all", "battles", "chats", "collabs", "arcade", "council", "library", "audit"].includes(scope)) {
      return Response.json({ error: "Supply exactly one known wipe scope." }, { status: 400 });
    }
    if (confirms.length !== 1 || confirms[0] !== "yes") {
      return Response.json({ error: "add exactly one confirm=yes to wipe" }, { status: 400 });
    }
    if (resets.length > 1 || (resets.length === 1 && resets[0] !== "0" && resets[0] !== "1")) {
      return Response.json({ error: "resetElo must be 0 or 1 when supplied." }, { status: 400 });
    }
    const resetElo = resets[0] === "1";
    const deleted: Record<string, number> = {};
    const wipeTable = async (name: string, table: any) => {
      const rows = await db.delete(table).returning({ id: sql`1` });
      deleted[name] = rows.length;
    };

    if (scope === "all" || scope === "battles") {
      await wipeTable("battleMessages", battleMessages);
      await wipeTable("battles", battles);
    }
    if (scope === "all" || scope === "chats") {
      await wipeTable("chatMessages", chatMessages);
      await wipeTable("chats", chats);
    }
    if (scope === "all" || scope === "collabs") {
      await wipeTable("collabContributions", collabContributions);
      await wipeTable("collabs", collabs);
    }
    if (scope === "all" || scope === "arcade") {
      await wipeTable("arcade", arcadeGames);
    }
    if (scope === "all" || scope === "council") {
      await wipeTable("councilArtifacts", councilArtifacts);
      await wipeTable("councilRuns", councilRuns);
    }
    if (scope === "all" || scope === "library") {
      const tpl = await db.delete(promptTemplates).where(eq(promptTemplates.isDefault, false)).returning({ id: sql`1` });
      deleted["templates"] = tpl.length;
      // Assistants wipe removes user creations; starters regenerate on next load.
      await wipeTable("assistants", assistants);
    }
    if (scope === "all" || scope === "audit") {
      await wipeTable("audit", privacyEvents);
    }
    if (resetElo) {
      await db
        .update(models)
        .set({ elo: 1200, battles: 0, wins: 0, ties: 0, avgLatencyMs: 0, updatedAt: new Date() });
      const cats = await db.delete(modelCategoryRatings).returning({ id: sql`1` });
      deleted["categoryRatings"] = cats.length;
    }
    await logPrivacyEvent("wipe", `scope=${scope} resetElo=${resetElo} deleted=${JSON.stringify(deleted)}`);
    return Response.json({ ok: true, scope, resetElo, deleted }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "wipe failed" }, { status: 500 });
  }
}
