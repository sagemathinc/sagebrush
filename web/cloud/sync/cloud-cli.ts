// A command-line device's way to its account's cloud volumes, with no browser session (plans/sb-cloud-login.md): it
// proves itself by its signature alone, as one of the key chain's devices of kind "cli". DEV only, and only with
// CLOUD_CLI "1", the E2E chain on, and both of this file's per-IP limits bound; otherwise every route here is a 404.
//
//   POST /api/cloud/v1/device/challenge   {account, device} -> {challenge, expires_ms}: a MAC and nothing looked up, so
//                                         the answer is the same whether or not they exist
//   POST /api/cloud/v1/device/token       {account, device, challenge, sig} -> {token, expires_ms}
//   GET  /api/cloud/v1/device/chain?from=, device/wrapper, device/keyring/<epoch>, device/volume-key/<vid>
//                                         what the device opens its volumes' keys with: only read, and only its own wrapper
//   and, with the token, the routes of CLI_ROUTES below, as a member device. Nothing else.
//
// - No request here may carry a Cookie or an Origin header: no web page can use any of it.
// - `account` is the account's id. Whether it exists, uses sync, may use volumes, is being deleted or is disabled, has the device, and
//   whether the signature is good and the challenge new, is one answer when it fails: 403, without a reason.
// - Failures are counted per IP address, never per account or device: a stranger can't lock a device out.
// - The token names the account, the device, and the device's key with the chain's generation (`bind`). Every request asks
//   the account for the last two again. It travels in Authorization only.
import { accountHash, hmacHex, same, type Result } from "../../sync-protocol/protocol.ts";
import { allowed, e2eOn } from "../../sync/env.ts";
import { CLI_CHALLENGE } from "../../workspace/e2e/cli-token.mjs";
import { CLOUD, accountOf, json, no, unsaid, body, type CloudEnv } from "./cloud-route.ts";
import { randomId } from "./volume.ts";

const ACCOUNT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DEVICE = /^[a-z2-7]{25}[aeimquy4]$/;
const TOKEN = /^Bearer sbd1\.([0-9a-f-]{36})\.([a-z2-7]{26})\.([0-9a-f]{64})\.([1-9]\d{0,15})\.([0-9a-f]{64})$/;
/** a sign-in request's body at most */
const BODY = 2048;

const V = "[a-z2-7]{26}", H = "[0-9a-f]{64}";
/**
 * All a command-line device's token opens. A route added to the cloud's later is closed to it until it is listed here.
 * Not listed on purpose: making a volume (a new one's key can only be stored by a browser with a recent sign-in), naming
 * the account's own volume, deleting a volume, and the chain's changes.
 */
export const CLI_ROUTES: readonly (readonly [method: string, path: RegExp])[] = [
  ["GET", /^device\/chain$/],
  ["GET", /^device\/wrapper$/],
  ["GET", /^device\/keyring\/[1-9]\d{0,14}$/],
  ["GET", new RegExp(`^device/volume-key/${V}$`)],
  ["GET", /^own$/],
  ["GET", new RegExp(`^volumes/${V}/(head|keys)$`)],
  ["GET", new RegExp(`^volumes/${V}/objects/(config|(data|index|snapshots|keys)/${H})$`)],
  ["POST", new RegExp(`^volumes/${V}/(pushes|commit|credentials|read-urls)$`)],
  ["POST", new RegExp(`^volumes/${V}/pushes/${V}/(renew|upload-urls)$`)],
  ["PUT", new RegExp(`^volumes/${V}/pushes/${V}/objects/${H}$`)],
];

/** Whether a request is this file's to answer, whatever becomes of it: it never reaches the browser's way in. */
export const isCli = (req: Request, path: string) => path === "device" || path.startsWith("device/") || (req.headers.get("authorization") ?? "").startsWith("Bearer sbd1.");
const cliOn = (env: CloudEnv) => env.SHARE_DEV === "1" && env.CLOUD_CLI === "1" && e2eOn(env) && !!env.CLOUD_DEVICE_IP && !!env.CLOUD_DEVICE_FAIL;
const bare = (req: Request) => req.headers.get("cookie") === null && req.headers.get("origin") === null;

const macOf = (key: string, ...parts: (string | number)[]) => hmacHex(key, parts.join("\n"));
/** Whether `ms` hasn't come yet, and is no later than something made now to last `life` would have. */
const lives = (ms: number, life: number) => ms > Date.now() && ms <= Date.now() + life + 60_000;

/** Whether the account may be asked for at all: it exists, isn't being deleted or disabled, and turned sync on once.
 *  (Disabling an account ends its sessions; a command-line device has none, so it is asked here, on every request.) Read
 *  before its object is touched, so a made-up account makes nothing. */
async function known(env: CloudEnv, account: string, hash: string): Promise<boolean> {
  if (!allowed(env, account)) return false;
  return !!(await env.SHARE_DB!.prepare("SELECT 1 AS x FROM accounts a JOIN sync_accounts s ON s.account_hash = ?2 WHERE a.account_id = ?1 AND a.deleting IS NULL AND a.disabled IS NULL").bind(account, hash).first());
}

/** The sign-in: a challenge, then a token for its signature. */
async function signIn(req: Request, env: CloudEnv, step: "challenge" | "token"): Promise<Response> {
  const ip = req.headers.get("cf-connecting-ip") ?? "unknown", key = env.SYNC_URL_KEY!;
  const slow = () => no(429, "rate", "too many sign-ins from this address; wait a minute");
  if (!(await env.CLOUD_DEVICE_IP!.limit({ key: ip })).success) return slow();
  const failed = async (r = no(403, "forbidden", "this device can't sign in here")) => ((await env.CLOUD_DEVICE_FAIL!.limit({ key: ip })).success ? r : slow());
  if (req.method !== "POST") return no(405, "invalid", "method");
  const b = await body(req, false, BODY);
  if (b instanceof Response) return failed(b);
  const { account, device } = b;
  if (typeof account !== "string" || !ACCOUNT.test(account) || typeof device !== "string" || !DEVICE.test(device)) return failed(no(400, "invalid", "account and device: their ids"));
  const challengeMac = (until: string | number, value: string) => macOf(key, "cloud-cli-challenge-v1", account, device, until, value);
  if (step === "challenge") {
    const until = Date.now() + CLOUD.challengeMs, value = randomId();
    return json(200, { challenge: `${until}.${value}.${await challengeMac(until, value)}`, expires_ms: until });
  }
  const { challenge, sig } = b;
  if (typeof challenge !== "string" || !CLI_CHALLENGE.test(challenge) || typeof sig !== "string" || !/^[A-Za-z0-9_-]{86}$/.test(sig)) return failed(no(400, "invalid", "send {account, device, challenge, sig}"));
  const [until, value, mac] = challenge.split(".");
  if (!same(await challengeMac(until, value), mac) || !lives(Number(until), CLOUD.challengeMs)) return failed();
  const hash = await accountHash(account);
  let proved: Result<string | null>;
  try {
    if (!(await known(env, account, hash))) return failed();
    proved = await accountOf(env, hash).cliProof({ account, device, challenge, sig });
  } catch {
    return unsaid();
  }
  if ("error" in proved) {
    if (proved.error.code === "rate") return no(429, "rate", "this device asked for too many tokens; wait");
    return ["busy", "unavailable"].includes(proved.error.code) ? unsaid() : failed();
  }
  if (proved.ok === null) return failed();
  const expires = Date.now() + CLOUD.tokenMs;
  return json(200, { token: `sbd1.${account}.${device}.${proved.ok}.${expires}.${await macOf(key, "cloud-cli-token-v1", account, device, proved.ok, expires)}`, expires_ms: expires });
}

/** What the device opens its volumes' keys with, from the account's object. */
async function keysOf(url: URL, path: string[], who: { account: string; device: string }, stub: ReturnType<typeof accountOf>): Promise<Response> {
  const { account, device } = who;
  let r: Result<unknown>;
  try {
    if (path[1] === "chain") {
      const from = url.searchParams.get("from") ?? "0";
      if (!/^\d{1,15}$/.test(from)) return no(400, "invalid", "from");
      r = await stub.e2eChain({ account, from: Number(from) });
    } else if (path[1] === "wrapper") r = await stub.e2eWrapper({ account, kind: "device", id: device });
    else if (path[1] === "keyring") r = await stub.e2eKeyring({ account, epoch: Number(path[2]) });
    else r = await stub.e2eVolumeKeys({ account, volume: path[2] });
  } catch {
    return unsaid();
  }
  if ("ok" in r) return json(200, r.ok);
  const c = r.error.code;
  return c === "missing" ? no(404, "missing", "not found") : c === "forbidden" ? no(403, "forbidden", "this device can't use this account now") : c === "invalid" ? no(400, "invalid", "not a request") : unsaid();
}

/**
 * A request that is this file's: its answer, or, for a volume's route, whose it is, and cloud-route.ts goes on as for any
 * member device.
 */
export async function handleCli(req: Request, env: CloudEnv, url: URL, path: string[]): Promise<Response | { owner: string; device: string; who?: undefined }> {
  if (!cliOn(env)) return no(404, "missing", "not found");
  if (!bare(req)) return no(403, "forbidden", "command-line devices only: no cookies, and not from a web page");
  if (path.length === 2 && path[0] === "device" && (path[1] === "challenge" || path[1] === "token")) return signIn(req, env, path[1]);
  // (the token's own MAC and time first: one this server didn't make reads nothing)
  const again = () => no(401, "forbidden", "a new token is required");
  const t = TOKEN.exec(req.headers.get("authorization") ?? "");
  if (!t) return again();
  const [, account, device, bind, expires, mac] = t;
  if (!same(await macOf(env.SYNC_URL_KEY!, "cloud-cli-token-v1", account, device, bind, expires), mac) || !lives(Number(expires), CLOUD.tokenMs)) return again();
  const p = path.join("/");
  if (!CLI_ROUTES.some(([m, re]) => m === req.method && re.test(p))) return no(403, "forbidden", "this isn't open to a command-line device");
  const owner = await accountHash(account), stub = accountOf(env, owner);
  let now: string | null;
  try {
    if (!(await known(env, account, owner))) return no(403, "forbidden", "this device can't use this account now");
    const r = await stub.cliDevice({ account, device });
    if ("error" in r) return r.error.code === "forbidden" ? no(403, "forbidden", "this device can't use this account now") : unsaid();
    now = r.ok;
  } catch {
    return unsaid();
  }
  if (now === null) return no(403, "removed", "this device was removed from the account's devices: log in again");
  // (its key or the chain's generation isn't what this token was made for)
  if (!same(now, bind)) return again();
  return path[0] === "device" ? keysOf(url, path, { account, device }, stub) : { owner, device };
}
