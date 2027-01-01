// Legacy inventory, audit and erasure are database-wide, not user-scoped.
// Do not use the general API session/internal authorization path here.
export function requireLocalPrivacyAccess(req: Request): Response | null {
  const port = process.env.PORT;
  const validPort = port !== undefined && /^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535;
  const host = `127.0.0.1:${port}`;
  const origin = `http://${host}`;
  const site = req.headers.get("sec-fetch-site");
  const requestOrigin = req.headers.get("origin");
  if (process.env.ARENA_DESKTOP_MODE === "1" && validPort
    && req.headers.get("host") === host
    && new URL(req.url).origin === new URL(origin).origin
    && (requestOrigin === null || requestOrigin === origin)
    && (site === null || site === "same-origin" || site === "none")
    && !req.headers.has("x-forwarded-host")
    && !req.headers.has("x-forwarded-proto")) {
    return null;
  }
  return Response.json({
    error: "Database-wide privacy controls are available only in the packaged local desktop app.",
    code: "LOCAL_PRIVACY_ONLY",
  }, { status: 403, headers: { "cache-control": "no-store" } });
}
