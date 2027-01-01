"use client";

import Link from "@/routing/Link";
import { useCallback, useEffect, useState } from "react";
import PrivacyControls from "@/components/PrivacyControls";

interface Summary {
  policy: { training: string; version: string };
  stored: Record<string, number>;
  dbBytes: number | null;
  residency: string;
  training: string;
}

export default function PrivacyPage() {
  const [availability, setAvailability] = useState<"loading" | "local" | "unavailable" | "error">("loading");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [scope, setScope] = useState("all");
  const [resetElo, setResetElo] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [wiping, setWiping] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setAvailability("loading");
    setSummary(null);
    setEvents([]);
    setConfirm("");
    try {
      const summaryResponse = await fetch("/api/privacy/summary", { cache: "no-store", signal: AbortSignal.timeout(15000) });
      if (summaryResponse.status === 403) {
        setAvailability("unavailable");
        return;
      }
      if (!summaryResponse.ok) throw new Error("Inventory unavailable");
      const s = await summaryResponse.json();
      const eventsResponse = await fetch("/api/privacy/events?limit=30", { cache: "no-store", signal: AbortSignal.timeout(15000) });
      if (eventsResponse.status === 403) {
        setAvailability("unavailable");
        return;
      }
      if (!eventsResponse.ok) throw new Error("Audit unavailable");
      const e = await eventsResponse.json();
      if (!s.stored || !Array.isArray(e.events)) throw new Error("Invalid privacy response");
      setSummary(s);
      setEvents(e.events);
      setAvailability("local");
    } catch {
      setAvailability("error");
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function wipe() {
    if (availability !== "local" || confirm !== "DELETE" || wiping) return;
    setWiping(true);
    setMsg(null);
    try {
      const r = await fetch(
        `/api/privacy/wipe?scope=${scope}&resetElo=${resetElo ? "1" : "0"}&confirm=yes`,
        { method: "DELETE" }
      );
      if (r.status === 403) {
        setAvailability("unavailable");
        setSummary(null);
        setEvents([]);
        setConfirm("");
      }
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "wipe failed");
      setMsg(`✅ Erased: ${Object.entries(j.deleted).map(([k, v]) => `${k} ×${v}`).join(", ") || "nothing stored"}`);
      setConfirm("");
      refresh();
    } catch (e: any) {
      setMsg(`⚠️ ${e.message}`);
    } finally {
      setWiping(false);
    }
  }

  const mb = summary?.dbBytes ? (summary.dbBytes / 1024 / 1024).toFixed(2) : null;

  return (
    <div className="mx-auto max-w-4xl">
      <div className="text-center">
        <p className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-4 py-1.5 text-xs font-bold text-cyan-200">
          🔒 Privacy and data handling
        </p>
        <h1 className="mx-auto mt-4 text-3xl font-black leading-tight tracking-tight text-white sm:text-4xl">
          Know where your data goes.{" "}
          <span className="bg-gradient-to-r from-emerald-300 to-cyan-300 bg-clip-text text-transparent">
            Controls vary by tool.
          </span>
        </h1>
        <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-slate-300">
          The browser preview sends requests to the hosted Arena server. Local Mode blocks supported remote
          provider calls; it does not make browser-to-server traffic or storage local. The packaged desktop app
          runs its API on this PC.
        </p>
      </div>

      {/* Execution boundaries */}
      <div className="mt-6 grid gap-2 sm:grid-cols-2">
        {[
          { e: "🌐", t: "Hosted browser", d: "Requests and files sent to Arena reach the hosted API. Local Mode does not block that connection or prevent server-side storage." },
          { e: "🖥️", t: "Packaged desktop", d: "The Arena API runs on this PC. A model is local only when its model service also runs on this PC." },
          { e: "🤖", t: "Remote providers", d: "Selected prompts are sent for inference. Arena adds best-effort no-train/no-retain headers; provider policies still apply." },
          { e: "🧹", t: "Storage controls", d: "Persistence and deletion coverage vary by tool. Check the local data inventory when available and each tool's save controls." },
        ].map((c) => (
          <div key={c.t} className="glass rounded-2xl p-4">
            <p className="text-xl">{c.e}</p>
            <p className="mt-1 text-sm font-extrabold text-white">{c.t}</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">{c.d}</p>
          </div>
        ))}
      </div>

      <div className="mt-4">
        <PrivacyControls />
      </div>

      {/* Data handling matrix */}
      <div className="glass mt-4 rounded-2xl p-5">
        <h2 className="text-base font-extrabold text-white">🔀 What the controls change</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-xs">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400">
                <th className="border border-white/10 bg-white/[0.03] px-3 py-2">Control</th>
                <th className="border border-white/10 bg-white/[0.03] px-3 py-2">Effect</th>
              </tr>
            </thead>
            <tbody className="text-slate-200">
              {[
                ["Local Mode", "Disables supported remote model/provider calls. It does not block requests to the Arena server."],
                ["Ephemeral", "Skips persistence only in flows that support it; it is not a global storage switch."],
                ["Remote model", "The selected provider receives the prompt for inference. Headers are best-effort, not a contract."],
                ["Model location", "The model runs where its service endpoint is hosted. In the web preview, localhost means the Arena server."],
              ].map((r) => (
                <tr key={r[0]}>
                  <td className="border border-white/10 px-3 py-2 font-bold text-white">{r[0]}</td>
                  <td className="border border-white/10 px-3 py-2">{r[1]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Local + Ephemeral reduces provider calls and persistence for supported flows. The hosted API still
          receives the browser request. BYOK keys are ignored when Local Mode is enforced.
        </p>
      </div>

      {availability !== "local" && (
        <div className="glass mt-4 rounded-2xl p-5" role="status">
          <h2 className="text-base font-extrabold text-white">Database-wide privacy controls</h2>
          {availability === "loading" ? (
            <p className="mt-2 text-xs text-slate-300">Checking local privacy availability…</p>
          ) : availability === "unavailable" ? (
            <p className="mt-2 text-xs leading-relaxed text-slate-300">
              The global inventory, audit log, battle export and erasure controls apply to the single-owner packaged desktop database only.
              They are unavailable on the hosted service. This page does not currently provide account-specific access or deletion.
            </p>
          ) : (
            <>
              <p className="mt-2 text-xs text-slate-300">Privacy controls could not be loaded. Check the connection or retry.</p>
              <button onClick={refresh} className="mt-3 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-white">
                Retry
              </button>
            </>
          )}
          {msg && <p className="mt-2 text-xs text-slate-300">{msg}</p>}
        </div>
      )}

      {availability === "local" && summary && <>
      {/* Inventory */}
      <div className="glass mt-4 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-white">📦 Local desktop data inventory</h2>
          <button onClick={refresh} disabled={wiping} className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/10">
            🔄 Refresh
          </button>
        </div>
        {!summary ? (
          <p className="mt-3 text-xs text-slate-500">Loading inventory…</p>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
              {[
                ["⚔️ Battles", summary.stored.battles],
                ["🗳️ Votes", summary.stored.votes],
                ["🤝 Collabs", summary.stored.collabs],
                ["💬 Chats", summary.stored.chats],
                ["💭 Chat msgs", summary.stored.chatMessages],
                ["🎮 Arcade games", summary.stored.arcade ?? 0],
                ["🧠 Council runs", summary.stored.councilRuns ?? 0],
                ["📦 Artifacts", summary.stored.councilArtifacts ?? 0],
                ["🧬 Assistants", summary.stored.assistants],
                ["📝 Templates", summary.stored.templates],
                ["🧵 Threads", (summary.stored.battleMessages ?? 0) + (summary.stored.collabContributions ?? 0)],
                ["🛡️ Audit events", summary.stored.auditEvents],
                ["💽 DB size", mb ? `${mb} MB` : "—"],
              ].map(([label, v]) => (
                <div key={label as string} className="rounded-xl bg-white/[0.03] p-2.5 text-center ring-1 ring-white/5">
                  <p className="text-base font-black text-white">{v}</p>
                  <p className="text-[10px] font-bold text-slate-400">{label}</p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              Storage: <strong className="text-slate-300">{summary.residency}</strong> · Arena training:{" "}
              <strong className="text-emerald-300">{summary.training}</strong> · policy {summary.policy.version}
            </p>
          </>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href="/api/export?format=json" download="arenaforge-votes.json" className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/10">
            ⬇️ Export battles (JSON)
          </Link>
          <Link href="/api/export?format=csv" download="arenaforge-votes.csv" className="rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/10">
            ⬇️ Export battles (CSV)
          </Link>
        </div>
      </div>

      {/* Wipe */}
      <div className="mt-4 rounded-2xl border border-red-400/25 bg-gradient-to-br from-red-500/10 to-transparent p-5">
        <h2 className="text-base font-extrabold text-white">🧹 Local desktop erasure</h2>
        <p className="mt-1 text-xs text-slate-400">
          Permanently delete the selected data from the local desktop database. This cannot be undone. This does not erase remote provider data or every tool’s storage.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select
            aria-label="Local data to erase"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs font-bold text-white focus:border-red-400 focus:outline-none"
          >
            <option value="all">Everything (battles, chats, collabs, library, audit)</option>
            <option value="battles">⚔️ Battles + threads + votes</option>
            <option value="chats">💬 Chats + messages</option>
            <option value="collabs">🤝 Collabs + contributions</option>
            <option value="arcade">🎮 Arcade games</option>
            <option value="council">🧠 Council runs + artifacts</option>
            <option value="library">📚 My templates + assistants</option>
            <option value="audit">🛡️ Audit log only</option>
          </select>
          <label className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200">
            <input type="checkbox" checked={resetElo} onChange={(e) => setResetElo(e.target.checked)} className="accent-red-500" />
            Also reset Elo to 1200
          </label>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            aria-label="Type DELETE to confirm local erasure"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder='Type DELETE to confirm'
            className="rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-slate-600 focus:border-red-400 focus:outline-none"
          />
          <button
            onClick={wipe}
            disabled={confirm !== "DELETE" || wiping}
            className="rounded-lg bg-red-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-red-500 disabled:opacity-40"
          >
            {wiping ? "Erasing…" : "Erase now"}
          </button>
        </div>
        {msg && <p className="mt-2 text-xs font-bold text-slate-200">{msg}</p>}
      </div>

      {/* Audit */}
      <div className="glass mt-4 rounded-2xl p-5">
        <h2 className="text-base font-extrabold text-white">🛡️ Audit log (metadata only — never your content)</h2>
        <div className="scroll-thin mt-3 max-h-64 space-y-1.5 overflow-y-auto">
          {events.map((e: any) => (
            <div key={e.id} className="flex items-start gap-2 rounded-lg bg-white/[0.03] px-3 py-2 text-xs ring-1 ring-white/5">
              <span className="font-mono text-[10px] text-slate-500">
                {e.createdAt ? new Date(e.createdAt).toLocaleString() : ""}
              </span>
              <span className="font-bold text-cyan-300">{e.action}</span>
              <span className="text-slate-400">{e.detail}</span>
            </div>
          ))}
          {events.length === 0 && <p className="text-xs text-slate-500">No audit events yet.</p>}
        </div>
      </div>

      </>}

      {/* Provider honesty */}
      <div className="glass mt-4 rounded-2xl p-5">
        <h2 className="text-base font-extrabold text-white">🤝 Honest provider notes</h2>
        <div className="mt-2 space-y-2 text-xs leading-relaxed text-slate-300">
          <p className="rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/5">
            <strong className="text-white">Pollinations (default cloud).</strong> Prompts are sent for inference.
            Arena attaches best-effort no-train / no-retain headers; this is not a contractual guarantee.
          </p>
          <p className="rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/5">
            <strong className="text-white">BYOK keys (Groq / OpenRouter).</strong> Keys are stored in the browser
            and sent to the Arena API for each request so it can forward them to the provider. Provider retention
            and abuse-prevention policies may apply.
          </p>
          <p className="rounded-xl bg-white/[0.03] p-3 ring-1 ring-white/5">
            <strong className="text-white">Browser TTS.</strong> Read-aloud uses your device&apos;s built-in
            speech engine — no audio is uploaded anywhere.
          </p>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href="/" className="btn-arena rounded-xl px-5 py-2 text-sm font-extrabold text-white">⚔️ Back to the arena</Link>
          <Link href="/collab" className="rounded-xl border border-white/10 bg-white/5 px-5 py-2 text-sm font-bold text-white hover:bg-white/10">🤝 Collab Lab</Link>
        </div>
      </div>
    </div>
  );
}
