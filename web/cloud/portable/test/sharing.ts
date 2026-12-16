// The portable server's sharing: the real sharing flow (core's
// web/cloud/share/server.ts and web/share/files.ts, unchanged) on the R2
// adapter over an S3-compatible service (an ephemeral SeaweedFS, which keeps
// running while the application is killed), then the same on the disk backend.
//
//   scripts/with-core.sh -- bun web/cloud/portable/test/sharing.ts <run-dir> [s3,disk]
//
// After every scenario two invariants are checked against the bucket itself:
// - nothing acknowledged is missing: every key D1 refers to (a holding, a
//   version's manifest) is an object;
// - nothing leaks once the explicit rule has run (expired reservations and the
//   outbox, by the share module's own scheduled job): every object is referred to.

import { exitWithParent } from "./watchdog";
import { PortableD1 } from "../d1";
import { PortableS3Bucket, type S3Config } from "../r2-s3";
import { PortableDiskBucket } from "../r2-disk";
import type { PortableR2Bucket } from "../r2";
import { startTestS3 } from "./s3-server";
import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

type Row = Record<string, any>;
const ACCOUNT = "5e5e5e5e-00d5-4e5e-8e5e-5e5e5e5e5ed5";

// ------------------------------------------------------------------ server

async function serve(dir: string): Promise<void> {
  exitWithParent();
  mkdirSync(dir, { recursive: true });
  const { migrations } = await import("../../share/migrations.mjs");
  const d1 = new PortableD1(join(dir, "share.sqlite"));
  if (!d1.db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='accounts'").get()) for (const { path } of migrations()) await d1.exec(readFileSync(path, "utf8"));
  const inner: PortableR2Bucket = process.env.SB_BUCKET === "disk"
    ? new PortableDiskBucket(join(dir, "bucket"))
    : new PortableS3Bucket(JSON.parse(process.env.SB_S3_CONFIG!) as S3Config);
  let armed = "";
  const die = (why: string) => {
    process.stdout.write(JSON.stringify({ killed: why }) + "\n");
    process.kill(process.pid, "SIGKILL");
  };
  // (tests: a SIGKILL right after a manifest's or a blob's object is written, before the share module records it)
  const bucket = new Proxy(inner, {
    get(t, k) {
      if (k === "put") return async (key: string, body: unknown, opts?: { httpMetadata?: { contentType?: string } }) => {
        const out = await t.put(key, body as never, opts as never);
        const type = opts?.httpMetadata?.contentType;
        if (armed === "after-manifest-put" && type === "application/json") die(armed);
        if (armed === "after-blob-put" && type === "application/octet-stream") die(armed);
        return out;
      };
      const v = (t as unknown as Record<string | symbol, unknown>)[k];
      return typeof v === "function" ? (v as Function).bind(t) : v;
    },
  });
  const share = await import("../../share/server.ts");
  const files = await import("../../../share/files.ts");
  const background = new Set<Promise<unknown>>();
  const ctx = { waitUntil: (p: Promise<unknown>) => { background.add(p); p.catch(() => {}).finally(() => background.delete(p)); } };
  const token = randomBytes(16).toString("hex");
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const env = { SHARE_DB: d1, SHARE_BUCKET: bucket, SHARE_DEV: "1", DEV_AUTH_TOKEN: token, FILES_ORIGIN: url.origin, SESSION_KEY: "portable-test-session-key" };
      if (url.pathname === "/__test/token") return Response.json({ token });
      if (url.pathname === "/__test/fault") { armed = url.searchParams.get("at") ?? ""; return Response.json({ ok: true }); }
      if (url.pathname === "/__test/scheduled") {
        await share.scheduled(env as never);
        await Promise.all([...background]);
        return Response.json({ ok: true });
      }
      if (url.pathname === "/__test/settle") { await Promise.all([...background]); return Response.json({ ok: true }); }
      if (url.pathname.startsWith("/c/")) return files.handleFiles(req, env as never);
      const r = await share.handleShare(req, env as never, ctx as never);
      if (armed === "before-answer" && url.pathname === "/api/share/first-upload") die(armed);
      return r ?? new Response("not found", { status: 404 });
    },
  });
  process.stdout.write(JSON.stringify({ ready: true, url: `http://127.0.0.1:${server.port}` }) + "\n");
  await new Promise(() => {});
}

// ------------------------------------------------------------------ processes and client

type Child = { proc: ChildProcess; url: string; out: Row[] };

async function start(dir: string, env: Record<string, string>): Promise<Child> {
  const proc = spawn(process.execPath, [import.meta.path, "--serve", dir], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  const out: Row[] = [];
  let buf = "", err = "";
  proc.stderr!.on("data", (d) => { err = (err + String(d)).slice(-4000); });
  const url = await Promise.race([
    new Promise<string>((resolve, reject) => {
      proc.stdout!.on("data", (d) => {
        buf += String(d);
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          try {
            const m = JSON.parse(line);
            out.push(m);
            if (m.ready) resolve(m.url);
          } catch {}
        }
      });
      proc.once("exit", (code, sig) => reject(new Error(`server exited before ready (${code}/${sig}): ${err}`)));
    }),
    Bun.sleep(30_000).then(() => { throw new Error(`server ready timeout: ${err}`); }),
  ]);
  return { proc, url, out };
}
async function kill(c: Child): Promise<void> {
  if (c.proc.exitCode !== null || c.proc.signalCode !== null) return;
  const gone = new Promise<void>((r) => c.proc.once("exit", () => r()));
  c.proc.kill("SIGKILL");
  await gone;
}
async function died(c: Child, timeout = 20_000): Promise<string | null> {
  if (c.proc.signalCode || c.proc.exitCode !== null) return c.proc.signalCode ?? String(c.proc.exitCode);
  return Promise.race([new Promise<string>((r) => c.proc.once("exit", (code, sig) => r(sig ?? String(code)))), Bun.sleep(timeout).then(() => null)]);
}
function check(cond: unknown, what: string, evidence: unknown): void {
  if (!cond) throw new Error(`FAILED: ${what}: ${JSON.stringify(evidence)}`);
}

class Client {
  cookie = "";
  constructor(public c: Child) {}
  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Response> {
    const h: Record<string, string> = { origin: this.c.url, ...headers };
    if (this.cookie) h.cookie = this.cookie;
    let b: BodyInit | undefined;
    if (body instanceof Uint8Array) b = body;
    else if (body !== undefined) {
      b = JSON.stringify(body);
      h["content-type"] = "application/json";
    }
    return fetch(this.c.url + path, { method, headers: h, body: b, redirect: "manual" });
  }
  async signIn(): Promise<void> {
    const token = ((await (await fetch(this.c.url + "/__test/token")).json()) as Row).token;
    const r = await this.req("POST", "/auth/dev", { token, account_id: ACCOUNT });
    check(r.status === 200, "dev sign-in", await r.text());
    this.cookie = (r.headers.get("set-cookie") ?? "").split(";")[0];
  }
}

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const fileA = new TextEncoder().encode("the first file of a share\n");
const fileB = new Uint8Array(randomBytes(300_000));
const manifestFiles = () => [{ path: "notes/a.txt", sha256: sha(fileA), size: fileA.length }, { path: "data/b.bin", sha256: sha(fileB), size: fileB.length }];

async function upload(cl: Client, f: Uint8Array): Promise<number> {
  return (await cl.req("PUT", `/api/share/blob/${sha(f)}`, f)).status;
}

// ------------------------------------------------------------------ invariants

async function invariants(dir: string, bucket: PortableR2Bucket, settled: boolean): Promise<Row> {
  const db = new PortableD1(join(dir, "share.sqlite"));
  const refs = new Set<string>([
    ...(db.db.query("SELECT key FROM holdings").all() as Row[]).map((r) => r.key as string),
    ...(db.db.query("SELECT manifest_key AS key FROM versions").all() as Row[]).map((r) => r.key as string),
  ]);
  const pending = (db.db.query("SELECT count(*) AS n FROM reservations").get() as Row).n as number;
  const outbox = (db.db.query("SELECT count(*) AS n FROM r2_deletes").get() as Row).n as number;
  db.db.close();
  const objects: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: "a/", cursor });
    objects.push(...page.objects.map((o) => o.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const missing = [...refs].filter((k) => !objects.includes(k));
  const unreferenced = objects.filter((k) => !refs.has(k));
  check(missing.length === 0, "no acknowledged object is missing", { missing });
  if (settled) check(unreferenced.length === 0 && pending === 0 && outbox === 0, "after the cleanup rule, every object is referenced", { unreferenced, pending, outbox });
  return { referenced: refs.size, objects: objects.length, unreferenced: unreferenced.length, reservations: pending, outbox };
}

/** The explicit collection rule: reservations past their time (moved there, as an hour passing would), then the job. */
async function collect(c: Child, dir: string): Promise<void> {
  const db = new PortableD1(join(dir, "share.sqlite"));
  db.db.run("UPDATE reservations SET expires = 0");
  db.db.close();
  await fetch(c.url + "/__test/scheduled");
}

// ------------------------------------------------------------------ scenarios

async function happy(root: string, env: Record<string, string>, bucket: PortableR2Bucket): Promise<Row> {
  const dir = join(root, "happy");
  const s = await start(dir, env);
  const cl = new Client(s);
  await cl.signIn();
  const check1 = (await (await cl.req("POST", "/api/share/check", { blobs: manifestFiles().map(({ sha256, size }) => ({ sha256, size })) })).json()) as Row;
  check(check1.missing?.length === 2, "both blobs missing at first", check1);
  check((await upload(cl, fileA)) === 200 && (await upload(cl, fileB)) === 200, "blob uploads", null);
  const badBlob = await cl.req("PUT", `/api/share/blob/${"0".repeat(64)}`, fileA);
  check(badBlob.status >= 400, "a blob whose bytes don't hash to its name is refused", badBlob.status);
  const fu = await cl.req("POST", "/api/share/first-upload", { title: "Portable share", license: "MIT", files: manifestFiles(), attempt: randomBytes(16).toString("hex") });
  const made = (await fu.json()) as Row;
  check(fu.ok && made.collection && made.version, "first upload", made);
  const got = (await (await fetch(`${s.url}/api/share/c/${made.collection}`)).json()) as Row;
  check(got.version === made.version && JSON.stringify(got.manifest.files.map((f: Row) => f.sha256).sort()) === JSON.stringify(manifestFiles().map((f) => f.sha256).sort()), "the manifest reads back through the share API", got);
  const whole = await fetch(`${s.url}/c/${made.collection}/${sha(fileB)}`);
  const wholeBytes = new Uint8Array(await whole.arrayBuffer());
  check(whole.status === 200 && sha(wholeBytes) === sha(fileB), "a file reads back whole through the files path", whole.status);
  const part = await fetch(`${s.url}/c/${made.collection}/${sha(fileB)}`, { headers: { range: "bytes=1000-1999" } });
  const partBytes = new Uint8Array(await part.arrayBuffer());
  check(part.status === 206 && part.headers.get("content-range") === `bytes 1000-1999/${fileB.length}` && partBytes.length === 1000 && partBytes.every((v, i) => v === fileB[1000 + i]), "a range reads back (206)", { status: part.status, cr: part.headers.get("content-range") });
  const suffix = await fetch(`${s.url}/c/${made.collection}/${sha(fileA)}`, { headers: { range: "bytes=-5" } });
  check(suffix.status === 206 && (await suffix.text()) === new TextDecoder().decode(fileA.slice(-5)), "a suffix range", suffix.status);
  const before = await invariants(dir, bucket, false);
  const del = await cl.req("DELETE", `/api/share/collections/${made.collection}`);
  check(del.status === 200, "delete the collection", await del.text());
  await fetch(s.url + "/__test/settle");
  const gone = await fetch(`${s.url}/api/share/c/${made.collection}`);
  const goneFile = await fetch(`${s.url}/c/${made.collection}/${sha(fileA)}`);
  check(gone.status === 404 && goneFile.status === 404, "a deleted share is no longer readable", { gone: gone.status, file: goneFile.status });
  await collect(s, dir);
  const after = await invariants(dir, bucket, true);
  await kill(s);
  return { collection: made.collection, readBack: { manifest: true, whole: wholeBytes.length, range: partBytes.length }, objectsBeforeDelete: before, afterDelete: after };
}

async function crash(root: string, env: Record<string, string>, bucket: PortableR2Bucket, at: "between" | "after-manifest-put" | "before-answer" | "after-blob-put"): Promise<Row> {
  const dir = join(root, `crash-${at}`);
  let s = await start(dir, env);
  let cl = new Client(s);
  await cl.signIn();
  const attempt = randomBytes(16).toString("hex");
  const body = { title: "Crash share", license: "MIT", files: manifestFiles(), attempt };
  let answered: number | null = null;
  if (at === "after-blob-put") {
    // (killed after a blob's object is written, before its row: the upload is never acknowledged)
    check((await upload(cl, fileA)) === 200, "first blob", null);
    await fetch(`${s.url}/__test/fault?at=after-blob-put`);
    answered = await upload(cl, fileB).catch(() => null);
    check((await died(s)) === "SIGKILL", "killed after the blob's object", s.out);
  } else {
    check((await upload(cl, fileA)) === 200 && (await upload(cl, fileB)) === 200, "blobs uploaded and acknowledged", null);
    if (at === "between") await kill(s);
    else {
      await fetch(`${s.url}/__test/fault?at=${at}`);
      answered = await cl.req("POST", "/api/share/first-upload", body).then((r) => r.status, () => null);
      check((await died(s)) === "SIGKILL", `killed at ${at}`, s.out);
    }
  }
  const mid = await invariants(dir, bucket, false);
  s = await start(dir, env);
  cl = new Client(s);
  await cl.signIn();
  if (at === "after-blob-put") check((await upload(cl, fileB)) === 200, "the blob's retry", null);
  // (the page retries its first upload with the same attempt)
  const r1 = await cl.req("POST", "/api/share/first-upload", body);
  const made = (await r1.json()) as Row;
  const r2 = await cl.req("POST", "/api/share/first-upload", body);
  const again = (await r2.json()) as Row;
  check(r1.ok && r2.ok && again.collection === made.collection && again.version === made.version, "a retry with the same attempt answers the same share", { made, again });
  const mine = (await (await cl.req("GET", "/api/share/mine")).json()) as Row;
  const shares = (mine.collections ?? mine).length ?? null;
  const got = (await (await fetch(`${s.url}/api/share/c/${made.collection}`)).json()) as Row;
  check(got.version === made.version, "the share reads back", got);
  const file = await fetch(`${s.url}/c/${made.collection}/${sha(fileB)}`);
  check(file.status === 200 && sha(new Uint8Array(await file.arrayBuffer())) === sha(fileB), "its file reads back", file.status);
  await collect(s, dir);
  const settled = await invariants(dir, bucket, true);
  await kill(s);
  return { killedAt: at, answeredBeforeKill: answered, afterKill: mid, shares, afterCollection: settled };
}

async function suite(root: string, name: "s3" | "disk"): Promise<Row> {
  const out: Row = {};
  const s3 = name === "s3" ? await startTestS3(root) : null;
  try {
    const sub = join(root, name);
    // (each scenario its own bucket: a scenario's invariants are about its own D1 and objects only)
    const setup = async (scenario: string): Promise<[Record<string, string>, PortableR2Bucket]> => {
      if (s3) {
        const config = { ...s3.config, bucket: `sb-${scenario}`.toLowerCase().replace(/[^a-z0-9-]/g, "-") };
        const b = new PortableS3Bucket(config);
        await b.createBucket();
        return [{ SB_BUCKET: "s3", SB_S3_CONFIG: JSON.stringify(config) }, b];
      }
      return [{ SB_BUCKET: "disk" }, new PortableDiskBucket(join(sub, scenario, "bucket"))];
    };
    out.happy = await happy(sub, ...(await setup("happy")));
    for (const at of ["between", "after-blob-put", "after-manifest-put", "before-answer"] as const) out[at] = await crash(sub, ...(await setup(`crash-${at}`)), at);
  } finally {
    await s3?.stop();
  }
  return out;
}

async function main(): Promise<void> {
  if (process.argv[2] === "--serve") return serve(process.argv[3]);
  const root = process.argv[2] ?? "/tmp/sagebrush-portable-sharing";
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const only = process.argv[3]?.split(",");
  const result: Row = { bun: Bun.version };
  for (const name of ["s3", "disk"] as const) if (!only || only.includes(name)) result[name] = await suite(root, name);
  result.ok = true;
  console.log(JSON.stringify(result, null, 2));
}

await main();
