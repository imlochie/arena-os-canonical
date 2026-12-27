"use client";

/**
 * ConnectedLibraries — the streaming-library bridge (vision §V6: "connect
 * to an actual audio library... sync my streaming libraries automatically
 * and easily creating backups").
 *
 * THE HONEST WALL, printed on the panel itself: stem.fm streams its own
 * licensed catalog — that is a label deal, not an API. No third-party app
 * can pull full Spotify/Apple audio into a separation graph (and Spotify's
 * terms forbid syncing their content with video). So the personal edge is
 * built where the APIs are real:
 *
 *   • YOUR LIBRARY AS THE CATALOG — connect Spotify (PKCE, in-browser,
 *     read-only scopes; your client ID, your account), snapshot playlists
 *     + liked songs, browse and search them here.
 *   • DISPATCH, NOT RIP — "bring into studio" sends a track through the
 *     app's real intake (an authorized link or a file you drop); nothing
 *     is ever ripped from a stream.
 *   • SYNC + BACKUP — every stored snapshot can be compared with the
 *     previous one and exported as JSON/CSV. Spotify has a live read-only
 *     sync; Apple Music and YouTube currently support CSV/JSON imports only.
 *     No subscription audio is exported.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  assembleSpotifySnapshot,
  createPkceVerifier,
  mapSpotifyTrack,
  pageCount,
  pkceChallengeFromVerifier,
  spotifyAuthorizeUrl,
} from "@workspace/arena/lib/waveyard/streaming/adapters";
import {
  parseBackup,
  snapshotStats,
  parseAppleMusicLibraryXml,
  matchedLocalAudioIdsForTracks,
  type ExternalTrack,
  type LibrarySnapshot,
  type SnapshotDiff,
  parseCsvSnapshot,
  reconcileSnapshotAudio,
  type LocalAudioRecord,
  type StreamingService,
} from "@workspace/arena/lib/waveyard/streaming/library-sync";

/** Library metadata is kilobytes-to-megabytes, never gigabytes: a cap here
 *  keeps a mis-dropped audio file from being parsed as text (DoS) — the
 *  parse itself is limit-enforcing but the read should be bounded first. */
const MAX_IMPORT_BYTES = 64 * 1024 * 1024;
const DEFAULT_STREAMING_SERVICES: readonly StreamingService[] = ["spotify", "apple", "youtube"];

type AccountSummary = {
  id: string;
  service: StreamingService;
  displayName: string;
  snapshotCount: number;
  lastSyncAt: string | null;
  trackCount: number | null;
  latestSnapshotId: string | null;
};

type SnapshotView = {
  id: string;
  service: StreamingService;
  takenAt: string;
  playlistCount: number;
  trackCount: number;
  library: LibrarySnapshot;
};

type LocalAudioTrackSummary = LocalAudioRecord & { sourceAssetId: string };

const SPOTIFY_CLIENT_KEY = "waveyard:spotify-client-id";
const PKCE_KEY = "waveyard:spotify-pkce";

const SERVICE_LABELS: Record<StreamingService, string> = {
  spotify: "Spotify",
  apple: "Apple Music",
  youtube: "YouTube",
};

const AUDIO_MATCH_LABELS = {
  matched: "Likely local audio",
  ambiguous: "Multiple local candidates",
  review: "Possible local candidate",
  missing: "Metadata only",
} as const;

export function ConnectedLibraries({
  projectId,
  allowedServices = DEFAULT_STREAMING_SERVICES,
  dispatchEnabled = true,
  onQueueLocal,
}: {
  projectId: string;
  allowedServices?: readonly StreamingService[];
  dispatchEnabled?: boolean;
  onQueueLocal?: (trackId: string) => Promise<boolean>;
}) {
  const [accounts, setAccounts] = useState<AccountSummary[] | null>(null);
  const [spotifyClientId, setSpotifyClientId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<SnapshotView | null>(null);
  const [diff, setDiff] = useState<SnapshotDiff | null>(null);
  const [localAudioTracks, setLocalAudioTracks] = useState<LocalAudioRecord[] | null>(null);
  const [localAudioLoading, setLocalAudioLoading] = useState(false);
  const [localAudioError, setLocalAudioError] = useState<string | null>(null);
  const [localAudioLimitReached, setLocalAudioLimitReached] = useState(false);
  const [selectedPlaylist, setSelectedPlaylist] = useState<string>("liked");
  const [search, setSearch] = useState("");
  const [dispatchTrack, setDispatchTrack] = useState<ExternalTrack | null>(null);
  const [localQueueBusy, setLocalQueueBusy] = useState<string | null>(null);
  const localQueueRef = useRef(false);
  const [providerPreview, setProviderPreview] = useState<string | null>(null);
  const [dispatchUrl, setDispatchUrl] = useState("");
  const [dispatching, setDispatching] = useState(false);
  const bootstrappedRef = useRef(false);
  // Sync-on-open plumbing: once any snapshot is open (user click, import, or
  // the auto-open below) it is never stomped by a later account reload.
  const snapshotOpenRef = useRef(false);
  const openSnapshotRef = useRef<(snapshotId: string) => void>(() => {});

  const loadLocalAudioTracks = useCallback(async () => {
    setLocalAudioLoading(true);
    setLocalAudioError(null);
    try {
      const response = await fetch("/api/library/tracks?limit=500", { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? "Could not compare against Waveyard audio.");
      const rows = Array.isArray(body.tracks) ? body.tracks as Array<Record<string, unknown>> : [];
      const audioRows = rows.filter((row): row is Record<string, unknown> & LocalAudioTrackSummary =>
        typeof row.id === "string" &&
        typeof row.sourceAssetId === "string" &&
        typeof row.title === "string" &&
        typeof row.artist === "string" &&
        typeof row.album === "string" &&
        typeof row.durationSeconds === "number" &&
        Number.isFinite(row.durationSeconds),
      );
      setLocalAudioTracks(audioRows.map(({ id, title, artist, album, durationSeconds }) => ({
        id,
        title,
        artist,
        album,
        durationSeconds,
      })));
      setLocalAudioLimitReached(rows.length >= 500);
    } catch (cause) {
      setLocalAudioTracks(null);
      setLocalAudioError(cause instanceof Error ? cause.message : "Could not compare against Waveyard audio.");
    } finally {
      setLocalAudioLoading(false);
    }
  }, []);

  const loadAccounts = useCallback(async () => {
    const response = await fetch("/api/streaming/accounts", { cache: "no-store" });
    if (!response.ok) return;
    const body = await response.json().catch(() => ({}));
    const loaded = (body.accounts ?? []) as AccountSummary[];
    const visibleAccounts = loaded.filter((account) => allowedServices.includes(account.service));
    setAccounts(visibleAccounts);
    // Sync-on-open (vision §V6): land straight in the freshest snapshot with
    // its diff already computed — exactly once, never stomping a user choice.
    if (!snapshotOpenRef.current) {
      const freshest = visibleAccounts
        .filter((account) => account.latestSnapshotId !== null)
        .sort((a, b) => (a.lastSyncAt ?? "") < (b.lastSyncAt ?? "") ? 1 : -1)[0];
      if (freshest !== undefined) void openSnapshotRef.current(freshest.latestSnapshotId!);
    }
  }, [allowedServices]);

  const openSnapshot = useCallback(async (snapshotId: string) => {
    snapshotOpenRef.current = true;
    const response = await fetch(`/api/streaming/snapshots/${snapshotId}`, { cache: "no-store" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError(body.error ?? "Could not open that snapshot.");
      return;
    }
    setSnapshot(body.snapshot ?? null);
    setDiff(body.diff ?? null);
    setSelectedPlaylist("liked");
    void loadLocalAudioTracks();
  }, [loadLocalAudioTracks]);
  useEffect(() => { openSnapshotRef.current = openSnapshot; }, [openSnapshot]);

  // Bootstrap + the PKCE callback (Spotify redirects back with ?code&state).
  useEffect(() => {
    if (bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    void loadAccounts();
    setSpotifyClientId(window.localStorage.getItem(SPOTIFY_CLIENT_KEY) ?? "");
    const url = new URL(window.location.href);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (code === null || state === null) return;
    url.searchParams.delete("code");
    url.searchParams.delete("state");
    url.searchParams.delete("error");
    window.history.replaceState({}, "", url.toString());
    void completeSpotifyCallback(code, state, {
      openSnapshot,
      reload: loadAccounts,
      setStatus: (message) => setNotice(message),
      fail: (message) => setError(message),
    });
  }, [loadAccounts, openSnapshot]);

  const connectAccount = useCallback(async (service: StreamingService, displayName: string) => {
    setBusy(`connect-${service}`);
    setError(null);
    try {
      const response = await fetch("/api/streaming/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ service, displayName }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body.error ?? "Could not connect that library.");
        return null;
      }
      await loadAccounts();
      return body.account?.id as string | undefined ?? null;
    } finally {
      setBusy(null);
    }
  }, [loadAccounts]);

  const startSpotifySync = useCallback(async () => {
    setError(null);
    setNotice(null);
    const clientId = spotifyClientId.trim();
    if (clientId.length === 0) {
      setError("Paste your Spotify app&apos;s Client ID first (developer.spotify.com → create app, 5 minutes, add this page's URL as a redirect).");
      return;
    }
    window.localStorage.setItem(SPOTIFY_CLIENT_KEY, clientId);
    const accountId = accounts?.find((account) => account.service === "spotify")?.id ?? (await connectAccount("spotify", "My Spotify"));
    if (accountId === null) return;
    const verifier = createPkceVerifier(crypto.getRandomValues(new Uint8Array(64)));
    const state = crypto.randomUUID().replace(/-/g, "");
    window.localStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state, accountId, clientId }));
    const challenge = await pkceChallengeFromVerifier(verifier, async (algorithm, data) =>
      new Uint8Array(await crypto.subtle.digest(algorithm, data as BufferSource)));
    window.location.assign(spotifyAuthorizeUrl({
      clientId,
      redirectUri: `${window.location.origin}${window.location.pathname}`,
      state,
      codeChallenge: challenge,
    }));
  }, [accounts, connectAccount, spotifyClientId]);

  const importBackupFile = useCallback(async (service: StreamingService, file: File) => {
    setBusy(`import-${service}`);
    setError(null);
    setNotice(null);
    try {
      if (file.size > MAX_IMPORT_BYTES) {
        setError(`That file is ${(file.size / 1_048_576).toFixed(0)} MB — library imports are capped at ${MAX_IMPORT_BYTES / 1_048_576} MB. Split the export first.`);
        return;
      }
      const text = await file.text();
      let parsed: LibrarySnapshot | null;
      const isXml = /\.xml$/i.test(file.name) || /^\s*(?:<\?xml[\s\S]*?\?>\s*)?<plist\b/i.test(text);
      if (isXml) {
        if (service !== "apple") {
          setError("Apple Music Library XML can only be imported as an Apple Music backup.");
          return;
        }
        parsed = parseAppleMusicLibraryXml(text, file.name.replace(/\.[^.]+$/, "") || "Apple Music Library");
        if (parsed === null) {
          setError("That XML is not a readable Apple/iTunes library export. No audio files or local paths were imported.");
          return;
        }
        const stats = snapshotStats(parsed);
        setNotice(`Read ${stats.tracks} track entries and ${stats.playlists} playlists from ${file.name} — storing metadata only…`);
      } else if (/\.csv$/i.test(file.name) || (!/\.json$/i.test(file.name) && !text.trimStart().startsWith("{"))) {
        // CSV import (vision §V6): our own export, Exportify, or TuneMyMusic —
        // one playlist per file (or per playlist column), same diff/export path.
        parsed = parseCsvSnapshot(text, service, file.name.replace(/\.[^.]+$/, "") || "CSV import");
        if (parsed === null) {
          setError("That CSV has no recognizable track columns (needs at least title + artist). Nothing was imported.");
          return;
        }
        const stats = snapshotStats(parsed);
        setNotice(`Parsed ${stats.tracks} tracks${stats.tracksWithIsrc > 0 ? ` (${stats.tracksWithIsrc} with ISRC)` : ""} from ${file.name} — storing…`);
      } else {
        parsed = parseBackup(text);
        if (parsed === null) {
          setError("That file is not a waveyard-library-backup JSON (format/version validation failed).");
          return;
        }
        if (parsed.service !== service) {
          setError(`That backup is a ${SERVICE_LABELS[parsed.service]} backup — import it under ${SERVICE_LABELS[parsed.service]}.`);
          return;
        }
      }
      const accountId = accounts?.find((account) => account.service === service)?.id ?? (await connectAccount(service, `My ${SERVICE_LABELS[service]}`));
      if (accountId === null) return;
      const response = await fetch(`/api/streaming/accounts/${accountId}/snapshots`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot: parsed }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body.error ?? "Could not store that backup.");
        return;
      }
      await loadAccounts();
      await openSnapshot(body.snapshot.id);
      const stats = snapshotStats(parsed);
      setNotice(`Imported your ${SERVICE_LABELS[service]} library — ${stats.playlists} playlists, ${stats.tracks} tracks.`);
    } finally {
      setBusy(null);
    }
  }, [accounts, connectAccount, loadAccounts, openSnapshot]);

  const disconnect = useCallback(async (accountId: string) => {
    setBusy(`disconnect-${accountId}`);
    try {
      await fetch(`/api/streaming/accounts/${accountId}`, { method: "DELETE" });
      if (snapshot !== null && accounts?.find((account) => account.id === accountId)?.service === snapshot.service) {
        setSnapshot(null);
        setDiff(null);
      }
      await loadAccounts();
    } finally {
      setBusy(null);
    }
  }, [accounts, loadAccounts, snapshot]);

  const dispatch = useCallback(async () => {
    if (dispatchTrack === null) return;
    const url = dispatchUrl.trim();
    if (url.length === 0) {
      setError("Paste an http(s) link to audio you are authorized to use, or drop the file onto the palette above.");
      return;
    }
    setDispatching(true);
    setError(null);
    try {
      const response = await fetch(`/api/waveyard/projects/${projectId}/source-intake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body.error ?? "The authorized intake refused that link.");
        return;
      }
      setNotice(`"${dispatchTrack.title}" dispatched to the studio — the palette picks it up as processing lands.`);
      setDispatchTrack(null);
      setDispatchUrl("");
    } finally {
      setDispatching(false);
    }
  }, [dispatchTrack, dispatchUrl, projectId]);

  const accountFor = (service: StreamingService) => accounts?.find((account) => account.service === service) ?? null;
  const spotifyAccount = accountFor("spotify");

  const tracksShown = useMemo(() => {
    if (snapshot === null) return [];
    const pool = selectedPlaylist === "liked"
      ? snapshot.library.likedTracks
      : snapshot.library.playlists.find((playlist) => playlist.externalId === selectedPlaylist)?.tracks ?? [];
    const needle = search.trim().toLowerCase();
    if (needle.length === 0) return pool.slice(0, 200);
    return pool.filter((track) => `${track.title} ${track.artists.join(" ")} ${track.album ?? ""}`.toLowerCase().includes(needle)).slice(0, 200);
  }, [search, selectedPlaylist, snapshot]);

  const audioCoverage = useMemo(() => {
    if (snapshot === null || localAudioTracks === null) return null;
    return reconcileSnapshotAudio(snapshot.library, localAudioTracks);
  }, [localAudioTracks, snapshot]);
  useEffect(()=>setProviderPreview(null),[snapshot,selectedPlaylist,search]);
  const localMatchesByKey=useMemo(()=>new Map((audioCoverage?.matches??[]).map(m=>[m.track.service+":"+m.track.externalId,m])),[audioCoverage]);
  async function queueLocal(candidateId:string,track:ExternalTrack){
    if(!onQueueLocal||localQueueRef.current)return;
    const match=localMatchesByKey.get(track.service+":"+track.externalId);
    const record=localAudioTracks?.find(x=>x.id===candidateId);
    if(!record||!match?.candidates.some(c=>c.id===candidateId)){setError("That local version is no longer available. Refresh the comparison.");return;}
    localQueueRef.current=true;setLocalQueueBusy(candidateId);setError(null);setNotice(null);
    try{const ok=await onQueueLocal(candidateId);if(!ok)throw Error("The selected local recording could not be queued.");setNotice(record.title+" added to the listening order using existing local audio.");}
    catch(error){setError(error instanceof Error?error.message:"Could not queue that local recording.");}
    finally{localQueueRef.current=false;setLocalQueueBusy(null);}
  }
  const visibleCatalogKeys = useMemo(
    () => new Set(tracksShown.map((track) => `${track.service}:${track.externalId}`)),
    [tracksShown],
  );
  const matchedLocalAudioIds = useMemo(
    () => audioCoverage === null ? [] : matchedLocalAudioIdsForTracks(audioCoverage.matches, visibleCatalogKeys),
    [audioCoverage, visibleCatalogKeys],
  );

  const downloadMatchedLocalAudio = useCallback(async () => {
    if (matchedLocalAudioIds.length === 0) {
      setError("No high-confidence local audio matches are in the current playlist/search view.");
      return;
    }
    if (matchedLocalAudioIds.length > 100) {
      setError(`There are ${matchedLocalAudioIds.length} matches in this view. Narrow the playlist or search to 100 or fewer for one ZIP.`);
      return;
    }

    const downloadUrl = new URL("/api/library/audio-backup", window.location.origin);
    downloadUrl.searchParams.set("ids", matchedLocalAudioIds.join(","));
    const preflightUrl = new URL(downloadUrl);
    preflightUrl.searchParams.set("preflight", "1");
    setBusy("backup-local-audio");
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(preflightUrl, { cache: "no-store" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(typeof body.error === "string" ? body.error : "Could not prepare the local-audio ZIP.");
        return;
      }
      const count = typeof body.audioFiles === "number" ? body.audioFiles : matchedLocalAudioIds.length;
      setNotice(`Downloading ${count} exact local audio file${count === 1 ? "" : "s"} from Waveyard with a CSV manifest. Apple Music subscription streams are not included.`);
      window.location.assign(downloadUrl.toString());
    } catch {
      setError("Could not prepare the local-audio ZIP. Check the connection and retry.");
    } finally {
      setBusy(null);
    }
  }, [matchedLocalAudioIds]);

  return (
    <section className="stream-lib" data-testid="connected-libraries" aria-label="Connected streaming libraries">
      <div className="panel-title">
        <div>
          <span className="eyebrow">Your libraries, the catalog</span>
          <h3>Connected libraries</h3>
        </div>
        <small>sync · backup · diff · export</small>
      </div>
      <p className="stream-lib-wall" role="note">
        {allowedServices.length === 1 && allowedServices[0] === "apple"
          ? "Apple Music backup here is CSV/JSON library metadata only. Direct Apple account sync and subscription-audio export are not available in this build."
          : "Streaming services license their audio to their own apps; their APIs do not provide full downloadable subscription tracks. Waveyard stores library snapshots as metadata and only ingests audio files you provide or links you are authorized to use."}
      </p>

      <div className="stream-lib-grid">
        {/* Spotify — the live connection */}
        {allowedServices.includes("spotify") && <article className={`stream-card ${spotifyAccount !== null ? "connected" : ""}`}>
          <header><b>Spotify</b>{spotifyAccount !== null && <span>{spotifyAccount.snapshotCount} backups{spotifyAccount.trackCount !== null ? ` · ${spotifyAccount.trackCount} tracks` : ""}</span>}</header>
          <label className="stream-client">
            <span>Client ID (your Spotify app)</span>
            <input
              aria-label="Spotify client ID"
              type="text"
              placeholder="paste your app&apos;s client id"
              value={spotifyClientId}
              onChange={(event) => setSpotifyClientId(event.target.value)}
            />
          </label>
          <div className="stream-card-actions">
            <button className="button secondary" disabled={busy !== null} onClick={() => void startSpotifySync()}>
              {busy === "connect-spotify" ? "Connecting…" : spotifyAccount !== null ? "⟳ Sync now" : "Connect + sync"}
            </button>
            {spotifyAccount?.lastSyncAt != null && <small>last sync {new Date(spotifyAccount.lastSyncAt).toLocaleString()}</small>}
          </div>
          <small className="stream-hint">Read-only scopes (playlists + liked). Create the app at developer.spotify.com, add this page&apos;s URL as a redirect URI. Your ID lives in this browser; the server never sees credentials.</small>
        </article>}

        {/* Apple + YouTube — import today, live flows with credentials */}
        {(["apple", "youtube"] as const).filter((service) => allowedServices.includes(service)).map((service) => {
          const account = accountFor(service);
          return (
            <article key={service} className={`stream-card ${account !== null ? "connected" : ""}`}>
              <header><b>{SERVICE_LABELS[service]}</b>{account !== null && <span>{account.snapshotCount} backups{account.trackCount !== null ? ` · ${account.trackCount} tracks` : ""}</span>}</header>
              <div className="stream-card-actions">
                <label className="button secondary file-button">
                  Import CSV, XML or JSON
                  <input
                    aria-label={`Import ${SERVICE_LABELS[service]} backup`}
                    type="file"
                  accept="application/json,.csv,text/csv,.xml,text/xml,application/xml"
                    disabled={busy !== null}
                    onChange={(event) => { const file = event.target.files?.[0]; if (file !== undefined) void importBackupFile(service, file); event.target.value = ""; }}
                  />
                </label>
                {busy === `import-${service}` && <small>importing…</small>}
              </div>
              <small className="stream-hint">
                {service === "apple"
                  ? "Import an Apple/iTunes XML library or CSV/JSON snapshot; exports retain playlist order and available track details and listening stats. Local paths and subscription audio are never copied. Direct Apple sign-in isn’t available."
                  : "Adapter ready (YouTube Data API: your playlists/likes; channel stands in for artist, no durations at item level). Live sync arrives with your Google OAuth client — next wave. No official YouTube Music API exists."}
              </small>
            </article>
          );
        })}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="stem-layer-notice" role="status">{notice}</p>}

      {/* The library browser + sync diff */}
      {snapshot !== null && (
        <div className="stream-browser">
          <div className="stream-browser-bar">
            <b>{SERVICE_LABELS[snapshot.service]} · {snapshot.library.accountName ?? "library"}</b>
            <small>{snapshot.playlistCount} playlists · {snapshot.trackCount} tracks · snapshot {new Date(snapshot.takenAt).toLocaleString()}</small>
            <div className="stream-browser-actions">
              <a className="button secondary" href={`/api/streaming/snapshots/${snapshot.id}/export?format=json`}>Download JSON</a>
              <a className="button secondary" href={`/api/streaming/snapshots/${snapshot.id}/export?format=csv`}>Download CSV</a>
            </div>
          </div>
          <section className="stream-audio-coverage" aria-label="Catalog audio availability" data-testid="snapshot-audio-coverage">
            <div className="stream-audio-coverage-heading">
              <b>Audio already in Waveyard</b>
              <button type="button" className="deck-chip" onClick={() => void loadLocalAudioTracks()} disabled={localAudioLoading}>
                {localAudioLoading ? "Checking…" : "Refresh comparison"}
              </button>
            </div>
            {localAudioError !== null ? (
              <p role="alert">{localAudioError}</p>
            ) : audioCoverage === null ? (
              <p role="status">{localAudioLoading ? "Comparing this catalog with stored Waveyard audio…" : "Waiting for the library comparison."}</p>
            ) : (
              <>
                <p>
                  {audioCoverage.summary.total} unique catalog tracks checked ·{" "}
                  {audioCoverage.summary.matched} likely local ·{" "}
                  {audioCoverage.summary.ambiguous} ambiguous ·{" "}
                  {audioCoverage.summary.review} possible ·{" "}
                  {audioCoverage.summary.missing} metadata only
                </p>
                <small>
                  Suggestions use title, artist, and duration; they do not verify audio bytes or create a permanent link.
                  {localAudioLimitReached ? " Only the 500 most recently added local tracks were checked, so results may be incomplete." : ""}
                </small>
                <div className="stream-audio-backup-action">
                  <button
                    type="button"
                    className="button secondary"
                    data-testid="download-matched-local-audio"
                    onClick={() => void downloadMatchedLocalAudio()}
                    disabled={busy !== null || matchedLocalAudioIds.length === 0 || matchedLocalAudioIds.length > 100}
                  >
                    {busy === "backup-local-audio"
                      ? "Preparing local-audio ZIP…"
                      : matchedLocalAudioIds.length === 0
                        ? "No local originals match this view"
                        : matchedLocalAudioIds.length > 100
                          ? `${matchedLocalAudioIds.length} matches — narrow to 100`
                          : `Download ${matchedLocalAudioIds.length} likely local original${matchedLocalAudioIds.length === 1 ? "" : "s"}`}
                  </button>
                  <small>
                    Uses only unique high-confidence matches in this playlist/search view. The ZIP contains existing Waveyard files—not Apple Music subscription downloads—and is limited to 100 files.
                  </small>
                </div>
                {audioCoverage.matches.length > 0 && (
                  <details>
                    <summary>Review track comparisons</summary>
                    <ul className="stream-audio-coverage-list">
                      {audioCoverage.matches.slice(0, 30).map((match, index) => (
                        <li key={`${match.track.service}:${match.track.externalId}:${index}`}>
                          <span><b>{match.track.title}</b> — {match.track.artists.join(", ") || "unknown artist"}</span>
                          <small>
                            {AUDIO_MATCH_LABELS[match.status]}
                            {match.candidates.length > 0
                              ? ` · ${match.candidates.map((candidate) => `${candidate.title} (${Math.round(candidate.score * 100)}%)`).join("; ")}`
                              : ""}
                          </small>
                        </li>
                      ))}
                    </ul>
                    {audioCoverage.matches.length > 30 && <small>Showing 30 of {audioCoverage.matches.length} unique catalog tracks.</small>}
                  </details>
                )}
              </>
            )}
          </section>
          {diff !== null && (
            <p className={`stream-diff ${diffIsEmptyLocal(diff) ? "quiet" : ""}`} role="status">
              {diffIsEmptyLocal(diff)
                ? "No changes since the previous backup — your library is already safe."
                : `Since last backup: +${diff.tracksAdded.length} tracks, −${diff.tracksRemoved.length}, ${diff.playlistsAdded.length} playlists added, ${diff.playlistsRemoved.length} removed${diff.reordered.length > 0 ? `, ${diff.reordered.length} reordered` : ""}.`}
            </p>
          )}
          <div className="stream-browser-body">
            <div className="stream-playlists" role="listbox" aria-label="Playlists">
              <button className={selectedPlaylist === "liked" ? "on" : ""} onClick={() => setSelectedPlaylist("liked")}>
                ♥ Liked songs <span>{snapshot.library.likedTracks.length}</span>
              </button>
              {snapshot.library.playlists.map((playlist) => (
                <button key={playlist.externalId} className={selectedPlaylist === playlist.externalId ? "on" : ""} onClick={() => setSelectedPlaylist(playlist.externalId)}>
                  {playlist.name} <span>{playlist.tracks.length}</span>
                </button>
              ))}
            </div>
            <div className="stream-tracks">
              <input aria-label="Search tracks" type="search" placeholder="search title, artist, album…" value={search} onChange={(event) => setSearch(event.target.value)} />
              <div className="stream-track-rows">
                {tracksShown.map((track) => (
                  <div key={`${track.service}-${track.externalId}`} className="stream-track">
                    <div className="stream-track-meta">
                      <b>{track.title}</b>
                      <small>{track.artists.join(", ") || "unknown artist"}{track.album !== null ? ` · ${track.album}` : ""}{track.durationMs !== null ? ` · ${Math.round(track.durationMs / 1000)}s` : ""}</small>
                    </div>
                    {track.service==="youtube"&&/^[A-Za-z0-9_-]{11}$/.test(track.externalId)&&<div>
                      <a href={"https://www.youtube.com/watch?v="+track.externalId} target="_blank" rel="noopener noreferrer">Open on YouTube</a>{" "}
                      <button type="button" className="deck-chip" onClick={()=>setProviderPreview(current=>current===track.externalId?null:track.externalId)}>{providerPreview===track.externalId?"Close official player":"Official player"}</button>
                      {providerPreview===track.externalId&&<iframe title={"YouTube player for "+track.title} src={"https://www.youtube-nocookie.com/embed/"+track.externalId} width="320" height="200" style={{maxWidth:"100%",border:0,display:"block"}} allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>}
                    </div>}
                    {track.service==="spotify"&&/^[A-Za-z0-9]{22}$/.test(track.externalId)&&<a href={"https://open.spotify.com/track/"+track.externalId} target="_blank" rel="noopener noreferrer">Open on Spotify</a>}
                    {onQueueLocal&&<div className="stream-local-choices">
                      {(()=>{const match=localMatchesByKey.get(track.service+":"+track.externalId);const candidates=match?.candidates??[];return candidates.length>0?<details><summary>{match?.status==="matched"?"Review likely local recording":"Review possible local versions"}</summary>
                        <p><small>Metadata identifies candidates, not an exact master. Choose the recording you recognise.</small></p>
                        {candidates.map(c=>{const record=localAudioTracks?.find(r=>r.id===c.id);return record?<div key={c.id} className="stream-local-option"><span><b>{record.title}</b><small>{record.artist} · {record.album??"Unknown release"} · {Math.round(record.durationSeconds)}s · {Math.round(c.score*100)}% metadata match</small></span><button type="button" className="deck-chip" disabled={localQueueBusy!==null} data-testid={"queue-catalogue-local-"+c.id} onClick={()=>void queueLocal(c.id,track)}>{localQueueBusy===c.id?"Adding…":"Queue this local version"}</button></div>:null;})}
                      </details>:<small>{localAudioLoading?"Checking local library…":localAudioTracks===null?"Local comparison unavailable":"Metadata only — add an audio file you can use."}</small>;})()}
                    </div>}
                    {dispatchEnabled && <button className="deck-chip" onClick={() => { setDispatchTrack(track); setDispatchUrl(""); }}>Bring into studio</button>}
                  </div>
                ))}
                {tracksShown.length === 0 && <small className="stream-hint">Nothing matches.</small>}
              </div>
            </div>
          </div>
          {dispatchEnabled && dispatchTrack !== null && (
            <div className="stream-dispatch">
              <p>
                <b>{dispatchTrack.title}</b> — the studio ingests audio you are authorized to use: paste a link your deployment&apos;s
                resolver accepts, or drop the file onto the palette above. Nothing is ripped from {SERVICE_LABELS[dispatchTrack.service]}.
              </p>
              <div className="stream-dispatch-row">
                <input
                  aria-label="Authorized audio link"
                  type="url"
                  placeholder="https://… (an authorized audio link)"
                  value={dispatchUrl}
                  onChange={(event) => setDispatchUrl(event.target.value)}
                />
                <button className="button" disabled={dispatching} onClick={() => void dispatch()}>{dispatching ? "Dispatching…" : "Dispatch"}</button>
                <button className="deck-chip" onClick={() => setDispatchTrack(null)}>Cancel</button>
              </div>
            </div>
          )}
          {snapshot !== null && (
            <div className="stream-footer">
              {accountFor(snapshot.service) !== null && (
                <button className="deck-chip off" disabled={busy !== null} onClick={() => void disconnect(accountFor(snapshot.service)!.id)}>
                  Disconnect {SERVICE_LABELS[snapshot.service]}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function diffIsEmptyLocal(diff: SnapshotDiff): boolean {
  return diff.playlistsAdded.length === 0 && diff.playlistsRemoved.length === 0 && diff.tracksAdded.length === 0 && diff.tracksRemoved.length === 0 && diff.reordered.length === 0;
}

// --------------------------------------------------------- spotify client

type CallbackHandlers = {
  openSnapshot: (snapshotId: string) => Promise<void>;
  reload: () => Promise<void>;
  setStatus: (message: string) => void;
  fail: (message: string) => void;
};

/** Finish the PKCE round-trip the component started before the redirect. */
async function completeSpotifyCallback(code: string, state: string, handlers: CallbackHandlers): Promise<void> {
  const stored = window.localStorage.getItem(PKCE_KEY);
  window.localStorage.removeItem(PKCE_KEY);
  if (stored === null) {
    handlers.fail("The sync session expired — press Sync now again.");
    return;
  }
  const session = JSON.parse(stored) as { verifier: string; state: string; accountId: string; clientId: string };
  if (session.state !== state) {
    handlers.fail("Spotify returned an unexpected sync session — press Sync now again.");
    return;
  }
  handlers.setStatus("Pulling your Spotify library…");
  try {
    const tokenResponse = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: `${window.location.origin}${window.location.pathname}`,
        client_id: session.clientId,
        code_verifier: session.verifier,
      }),
    });
    const tokenBody = (await tokenResponse.json().catch(() => ({}))) as { access_token?: string };
    if (!tokenResponse.ok || tokenBody.access_token === undefined) {
      handlers.fail("Spotify refused the token exchange — check the app&apos;s redirect URI matches this page exactly.");
      return;
    }
    const token = tokenBody.access_token;
    const api = async (path: string) => {
      const response = await fetch(`https://api.spotify.com/v1${path}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error(`Spotify API ${response.status} on ${path}`);
      return (await response.json()) as Record<string, unknown>;
    };

    const me = await api("/me");
    const accountName = typeof me.display_name === "string" ? me.display_name : null;

    // Playlists (paginate), then each playlist's tracks (paginate).
    const playlistPages: Array<Record<string, unknown>> = [];
    let next: string | null = "/me/playlists?limit=50";
    while (next !== null) {
      const page = await api(next.replace("https://api.spotify.com/v1", ""));
      const items = Array.isArray(page.items) ? page.items as Array<Record<string, unknown>> : [];
      playlistPages.push(...items);
      next = typeof page.next === "string" ? page.next : null;
    }

    const playlists: Array<{ playlist: unknown; trackPages: unknown[][] }> = [];
    for (const playlist of playlistPages) {
      const id = typeof playlist.id === "string" ? playlist.id : null;
      if (id === null) continue;
      const trackPages: unknown[][] = [];
      let trackNext: string | null = `/playlists/${id}/tracks?limit=100`;
      let guard = 0;
      while (trackNext !== null && guard < 120) {
        guard += 1;
        const page = await api(trackNext);
        const items = Array.isArray(page.items) ? page.items as Array<Record<string, unknown>> : [];
        trackPages.push(items.map((item) => item.track ?? null));
        trackNext = typeof page.next === "string" ? page.next : null;
      }
      playlists.push({ playlist, trackPages });
    }

    // Liked songs (paginate).
    const likedPages: unknown[][] = [];
    let likedNext: string | null = "/me/tracks?limit=50";
    let likedGuard = 0;
    while (likedNext !== null && likedGuard < 400) {
      likedGuard += 1;
      const page = await api(likedNext);
      const items = Array.isArray(page.items) ? page.items as Array<Record<string, unknown>> : [];
      likedPages.push(items.map((item) => item.track ?? null));
      likedNext = typeof page.next === "string" ? page.next : null;
    }

    const snapshot = assembleSpotifySnapshot({ accountName, playlists, likedPages });
    const response = await fetch(`/api/streaming/accounts/${session.accountId}/snapshots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ snapshot }),
    });
    const body = (await response.json().catch(() => ({}))) as { snapshot?: { id: string }; error?: string };
    if (!response.ok || body.snapshot === undefined) {
      handlers.fail(body.error ?? "The snapshot was pulled but could not be stored.");
      return;
    }
    await handlers.reload();
    await handlers.openSnapshot(body.snapshot.id);
    const stats = snapshotStats(snapshot);
    handlers.setStatus(`Spotify synced — ${stats.playlists} playlists, ${stats.tracks} tracks backed up. Export any time.`);
  } catch (error) {
    handlers.fail(error instanceof Error ? `Sync failed: ${error.message}` : "Sync failed.");
  }
}

// mapSpotifyTrack + pageCount are re-exported for consumers that build
// custom pulls (the callback above uses the assembler directly).
export { mapSpotifyTrack, pageCount };
