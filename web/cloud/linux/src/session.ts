import { assetKey, MAX_AGE, ticket, verify } from "./ticket.ts";
import { plain } from "./response.ts";

const COOKIE = "__Host-sb_linux";
const LIMIT = 1024;
const now = () => Math.floor(Date.now() / 1000);

// Content-Length can be absent. Stop reading at the limit even for a streamed POST.
async function readPass(req: Request): Promise<string | null> {
  if (!req.body || Number(req.headers.get("content-length")) > LIMIT) return null;
  const reader = req.body.getReader();
  const bytes = new Uint8Array(LIMIT);
  let n = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (n + value.length > LIMIT) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, n);
      n += value.length;
    }
    const body = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes.subarray(0, n)));
    return typeof body?.pass === "string" ? body.pass : null;
  } catch {
    return null;
  }
}

export async function session(req: Request, secret?: string) {
  if (req.method !== "POST") return plain(405, "POST only\n", { allow: "POST" });
  if (req.headers.get("origin") !== new URL(req.url).origin) return plain(403, "wrong origin\n");
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return plain(415, "JSON only\n");
  const pass = await readPass(req);
  if (!pass) return plain(400, "invalid request\n");
  const key = await assetKey(secret);
  if (!key) return plain(503, "unavailable\n");
  const who = await verify(key, "linux-pass-v1", pass, now());
  if (!who) return plain(401, "invalid pass\n");
  const value = await ticket(key, "linux-asset-v1", who.account, who.expires);
  const age = Math.min(MAX_AGE, who.expires - now());
  if (age <= 0) return plain(401, "expired pass\n");
  return new Response(null, { status: 204, headers: {
    "set-cookie": `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}`,
  } });
}

export async function hasCookie(req: Request, secret?: string) {
  let value;
  for (const field of (req.headers.get("cookie") ?? "").split(";")) {
    const eq = field.indexOf("=");
    if (eq < 0) {
      if (field.trim() === COOKIE) return false;
      continue;
    }
    if (field.slice(0, eq).trim() !== COOKIE) continue;
    if (value !== undefined) return false;
    value = field.slice(eq + 1).trim();
  }
  if (!value) return false;
  const key = await assetKey(secret);
  return !!key && !!(await verify(key, "linux-asset-v1", value, now()));
}
