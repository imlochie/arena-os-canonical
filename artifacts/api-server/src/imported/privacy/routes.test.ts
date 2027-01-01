import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { getTableName } from "drizzle-orm";
import { arcadeGames, battles, modelCategoryRatings, privacyEvents } from "@workspace/db/schema";

// Only the DB transport is replaced. Both owners are synthetic in-memory rows;
// production route modules run unchanged; no real database is imported/reached.
test("global privacy and export routes fail closed before DB access; exact desktop retains explicit local scope", async () => {
  const envBefore = { ...process.env };
  const port = "41327";
  const host = `127.0.0.1:${port}`;
  const origin = `http://${host}`;
  process.env.PORT = port;
  process.env.NODE_ENV = "production";
  process.env.ARENA_INTERNAL_API_KEY = "fixture-internal-key";
  delete process.env.ARENA_DESKTOP_MODE;
  const rows = new Map<string, any[]>([
    [getTableName(arcadeGames), [{ id: "game-one", ownerId: "owner-one" }, { id: "game-two", ownerId: "owner-two" }]],
    [getTableName(battles), [{ id: "battle-one", winner: "a", prompt: "fixture personal prompt", responseA: "private response", createdAt: new Date("2020-01-01") }]],
    [getTableName(privacyEvents), [{ id: "event-one", action: "fixture", detail: "unshared metadata" }]],
  ]);
  const original = structuredClone(rows);
  const calls: string[] = [];
  const db = {
    select: (fields?: object) => {
      calls.push("select");
      return { from: (table: any) => {
        const data = rows.get(getTableName(table)) ?? [];
        return fields ? Promise.resolve([{ n: data.length }]) : { orderBy: () => ({ limit: (n: number) => Promise.resolve(data.slice(0, n)) }) };
      } };
    },
    execute: async () => { calls.push("execute"); return { rows: [{ b: 123 }] }; },
    delete: (table: any) => {
      const name = getTableName(table);
      calls.push("delete:" + name);
      const result = async () => { const deleted = rows.get(name) ?? []; rows.set(name, []); return deleted; };
      return { returning: result, where: () => ({ returning: result }) };
    },
    update: () => { calls.push("update"); return { set: async () => {} }; },
    insert: (table: any) => { const name = getTableName(table); calls.push("insert:" + name); return { values: async (row: any) => {
      rows.set(name, [...(rows.get(name) ?? []), row]);
    } }; },
  };
  const key = "__arenaPrivacyRoutesFixtureDb";
  (globalThis as any)[key] = db;
  const hooks = registerHooks({ resolve(specifier, context, next) {
    if (specifier === "@workspace/db") return { url: "data:text/javascript,export const db=globalThis." + key, shortCircuit: true };
    return next(specifier, context);
  } });
  try {
    const { GET: summary } = await import("./summary/route");
    const { GET: events } = await import("./events/route");
    const { DELETE: wipe } = await import("./wipe/route");
    const { GET: exportBattles } = await import("../export/route");
    const endpoints = [
      { fn: summary, path: "/api/privacy/summary", method: "GET" },
      { fn: events, path: "/api/privacy/events?limit=30", method: "GET" },
      { fn: wipe, path: "/api/privacy/wipe?scope=all&confirm=yes&resetElo=1", method: "DELETE" },
      { fn: exportBattles, path: "/api/export?format=json", method: "GET" },
      { fn: exportBattles, path: "/api/export?format=csv", method: "GET" },
    ];
    const req = (path: string, method: string, headers: Record<string, string>, base = origin) =>
      new Request(base + path, { method, headers });
    const denied = async (headers: Record<string, string>, base = origin) => {
      for (const { fn, path, method } of endpoints) {
        const response = await fn(req(path, method, headers, base));
        assert.equal(response.status, 403, `${method} ${path}`);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal((await response.json()).code, "LOCAL_PRIVACY_ONLY");
      }
      assert.deepEqual(calls, [], "no DB calls for any denied read or wipe");
      assert.deepEqual(rows, original, "neither fixture owner nor global data changed");
    };
    // Even authentic-looking owner sessions or the matching internal key,
    // localhost and development do not authorize shared hosted DB operations.
    for (const mode of ["production", "development"]) {
      process.env.NODE_ENV = mode;
      for (const headers of [{}, { cookie: "arena_session=fixture-owner-session" },
        { authorization: "Bearer fixture-internal-key" }]) {
        await denied({ host, ...headers });
        await denied({ host: "arena.example", ...headers }, "https://arena.example");
      }
    }
    for (const desktop of ["0", "true", ""]) {
      process.env.ARENA_DESKTOP_MODE = desktop;
      await denied({ host });
    }
    process.env.ARENA_DESKTOP_MODE = "1";
    for (const headers of [{}, { host: "localhost:" + port }, { host: "attacker.example" },
      { host, origin: "https://attacker.example" }, { host, origin: "null" },
      { host, origin: "https://" + host }, { host, origin: "" },
      { host, "sec-fetch-site": "cross-site" }, { host, "sec-fetch-site": "same-site" },
      { host, "x-forwarded-host": host }, { host, "x-forwarded-proto": "http" }]) {
      await denied(headers);
    }
    await denied({ host }, "https://" + host);
    await denied({ host }, "http://attacker.example");
    delete process.env.PORT;
    await denied({ host });
    for (const invalid of ["0", "65536", "41327/path", "041327"]) {
      process.env.PORT = invalid;
      await denied({ host });
    }
    process.env.PORT = port;
    const local = { host, origin, "sec-fetch-site": "same-origin" };
    for (const query of ["confirm=yes", "scope=unknown&confirm=yes", "scope=&confirm=yes",
      "scope=all", "scope=all&confirm=no", "scope=all&confirm=yes&scope=arcade",
      "scope=all&confirm=yes&confirm=no", "scope=all&confirm=yes&resetElo=true",
      "scope=all&confirm=yes&resetElo=", "scope=all&confirm=yes&resetElo=1&resetElo=0"]) {
      const response = await wipe(req("/api/privacy/wipe?" + query, "DELETE", local));
      assert.equal(response.status, 400, query);
      assert.deepEqual(calls, []);
      assert.deepEqual(rows, original);
    }
    const localSummary = await summary(req("/api/privacy/summary", "GET", { host }));
    assert.equal(localSummary.status, 200);
    assert.equal((await localSummary.json()).stored.arcade, 2);
    const localEvents = await events(req("/api/privacy/events?limit=30", "GET", local));
    assert.equal(localEvents.status, 200);
    assert.equal((await localEvents.json()).events.length, 1);
    const json = await exportBattles(req("/api/export?format=json", "GET", local));
    assert.equal(json.status, 200);
    assert.equal(json.headers.get("cache-control"), "no-store");
    assert.equal((await json.json()).battles[0].prompt, "fixture personal prompt");
    const csv = await exportBattles(req("/api/export?format=csv", "GET", local));
    assert.equal(csv.status, 200);
    assert.equal(csv.headers.get("cache-control"), "no-store");
    assert.match(await csv.text(), /fixture personal prompt/);
    calls.length = 0;
    const result = await wipe(req("/api/privacy/wipe?scope=arcade&confirm=yes&resetElo=0", "DELETE", local));
    assert.equal(result.status, 200);
    assert.deepEqual(await result.json(), { ok: true, scope: "arcade", resetElo: false, deleted: { arcade: 2 } });
    assert.deepEqual(calls, ["delete:" + getTableName(arcadeGames), "insert:" + getTableName(privacyEvents)]);
    assert.deepEqual(rows.get(getTableName(battles)), original.get(getTableName(battles)));
    const optional = await wipe(req("/api/privacy/wipe?scope=audit&confirm=yes", "DELETE", { host }));
    assert.equal(optional.status, 200);
    assert.equal((await optional.json()).resetElo, false);
    calls.length = 0;
    const reset = await wipe(req("/api/privacy/wipe?scope=audit&confirm=yes&resetElo=1", "DELETE", local));
    assert.equal(reset.status, 200);
    assert.equal((await reset.json()).resetElo, true);
    assert.deepEqual(calls, ["delete:" + getTableName(privacyEvents), "update",
      "delete:" + getTableName(modelCategoryRatings), "insert:" + getTableName(privacyEvents)]);
  } finally {
    hooks.deregister();
    delete (globalThis as any)[key];
    for (const k of ["PORT", "NODE_ENV", "ARENA_INTERNAL_API_KEY", "ARENA_DESKTOP_MODE"]) {
      if (envBefore[k] === undefined) delete process.env[k]; else process.env[k] = envBefore[k];
    }
  }
});
