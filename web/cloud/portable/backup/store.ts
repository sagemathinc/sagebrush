// Where backups go: a local directory or an S3 bucket.  A backup is <id>/backup.tar.age (the ciphertext) and then
// <id>/COMPLETE.json (its record, written last: an archive without one is an unfinished upload and is never restored).
//   DEST: a directory, or s3://BUCKET[/PREFIX]
// S3: the endpoint is https; http only with --loopback-drill, and then only to this machine (127.0.0.1, ::1,
// localhost).  The credentials come from the environment only (SAGEBRUSH_S3_ACCESS_KEY_ID, SAGEBRUSH_S3_SECRET_ACCESS_KEY,
// optional SAGEBRUSH_S3_REGION), never argv.  The archive goes up in 16 MiB parts, one buffered at a time; a failure
// aborts the upload.
import { createHash } from "node:crypto";
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, renameSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { PortableS3Bucket } from "../r2-s3.ts";
import { writeAll } from "../write-all.ts";
import { BackupError, ID, RECORD_MAX, readBounded } from "./archive.ts";

export const PART = 16 * 2 ** 20;
const MAX_PARTS = 10000;
/** The largest archive an S3 store takes: 10,000 parts of 16 MiB (S3's part count limit), about 156 GiB */
export const S3_MAX_ARCHIVE = PART * MAX_PARTS;

export interface Store {
  /** for messages: the directory, or s3://bucket/prefix at the endpoint */
  where: string;
  /** an http endpoint on this machine, allowed by --loopback-drill */
  drill: boolean;
  /** the ciphertext, streamed; its length and sha256 as written */
  putArchive(id: string, stream: ReadableStream<Uint8Array>, size: number): Promise<{ bytes: number; sha256: string }>;
  putRecord(id: string, text: string): Promise<void>;
  getRecord(id: string): Promise<string | null>;
  getArchive(id: string): Promise<ReadableStream<Uint8Array> | null>;
  /** the newest id with a record, or null */
  latest(): Promise<string | null>;
}

const fsyncDir = (d: string) => {
  const fd = openSync(d, "r");
  fsyncSync(fd);
  closeSync(fd);
};

/** Write a stream to `file` (created exclusively, 0600) through a temporary name; fsynced, renamed, directory fsynced */
async function writeFileStream(file: string, stream: ReadableStream<Uint8Array>): Promise<{ bytes: number; sha256: string }> {
  const tmp = file + ".tmp";
  const fd = openSync(tmp, "wx", 0o600);
  const h = createHash("sha256");
  let bytes = 0;
  try {
    for await (const c of stream) {
      h.update(c);
      writeAll(fd, c);
      bytes += c.length;
    }
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, file);
  fsyncDir(resolve(file, ".."));
  return { bytes, sha256: h.digest("hex") };
}

/** Whether `path` is there; an error if this user can't tell: a newer backup it can't read is never passed over for an older one */
function there(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false }) !== undefined;
  } catch (e) {
    // (a file where the backup's folder would be: nothing is in it)
    if ((e as NodeJS.ErrnoException).code === "ENOTDIR") return false;
    throw e;
  }
}

class LocalStore implements Store {
  drill = false;
  constructor(readonly where: string) {}
  private dir(id: string) {
    if (!ID.test(id)) throw new BackupError(`not a backup id: ${id.slice(0, 40)}`);
    return join(this.where, id);
  }
  async putArchive(id: string, stream: ReadableStream<Uint8Array>) {
    if (!existsSync(this.where)) {
      mkdirSync(this.where, { mode: 0o700 });
      fsyncDir(resolve(this.where, ".."));
    }
    mkdirSync(this.dir(id), { mode: 0o700 });
    fsyncDir(this.where);
    return writeFileStream(join(this.dir(id), "backup.tar.age"), stream);
  }
  async putRecord(id: string, text: string) {
    await writeFileStream(join(this.dir(id), "COMPLETE.json"), new Response(recordBytes(text)).body!);
  }
  async getRecord(id: string) {
    const f = join(this.dir(id), "COMPLETE.json");
    if (!there(f)) return null;
    const st = lstatSync(f);
    if (!st.isFile()) throw new BackupError(`${id}/COMPLETE.json isn't a regular file`);
    if (st.size > RECORD_MAX) throw new BackupError(`${id}/COMPLETE.json is larger than ${RECORD_MAX} bytes: refused unread`);
    return new TextDecoder().decode(await readBounded(Bun.file(f).stream(), RECORD_MAX, `${id}/COMPLETE.json`));
  }
  async getArchive(id: string) {
    const f = join(this.dir(id), "backup.tar.age");
    if (!there(f) || !lstatSync(f).isFile()) return null;
    return Bun.file(f).stream();
  }
  async latest() {
    if (!there(this.where)) return null;
    // (the newest first, and none older than the one found is looked at: an old one that can't be read is no matter)
    const ids = readdirSync(this.where).filter((n) => ID.test(n)).sort().reverse();
    return ids.find((n) => there(join(this.where, n, "COMPLETE.json"))) ?? null;
  }
}

class S3Store implements Store {
  constructor(private s3: PortableS3Bucket, private prefix: string, readonly where: string, readonly drill: boolean) {}
  private key(id: string, f: string) {
    if (!ID.test(id)) throw new BackupError(`not a backup id: ${id.slice(0, 40)}`);
    return `${this.prefix}${id}/${f}`;
  }
  async putArchive(id: string, stream: ReadableStream<Uint8Array>, size: number) {
    if (size > S3_MAX_ARCHIVE) throw new BackupError(`the archive would be ${size} bytes: an S3 backup holds at most ${S3_MAX_ARCHIVE} bytes (${MAX_PARTS} parts of 16 MiB, about 156 GiB); back up to a directory instead (--to DIR)`);
    const key = this.key(id, "backup.tar.age");
    const upload = await this.s3.createMultipart(key);
    const h = createHash("sha256");
    const etags: string[] = [];
    let buf = new Uint8Array(PART), fill = 0, bytes = 0;
    try {
      for await (const c of stream) {
        h.update(c);
        bytes += c.length;
        for (let o = 0; o < c.length; ) {
          const k = Math.min(PART - fill, c.length - o);
          buf.set(c.subarray(o, o + k), fill);
          fill += k;
          o += k;
          if (fill === PART) {
            etags.push(await this.s3.uploadPart(key, upload, etags.length + 1, buf));
            buf = new Uint8Array(PART);
            fill = 0;
          }
        }
      }
      if (fill > 0 || etags.length === 0) etags.push(await this.s3.uploadPart(key, upload, etags.length + 1, buf.subarray(0, fill)));
      await this.s3.completeMultipart(key, upload, etags);
    } catch (e) {
      await this.s3.abortMultipart(key, upload).catch(() => {});
      throw e;
    }
    return { bytes, sha256: h.digest("hex") };
  }
  async putRecord(id: string, text: string) {
    await this.s3.put(this.key(id, "COMPLETE.json"), recordBytes(text), { httpMetadata: { contentType: "application/json" } });
  }
  async getRecord(id: string) {
    const o = await this.s3.get(this.key(id, "COMPLETE.json"));
    if (!o || !("body" in o)) return null;
    // (the length S3 declares first, then the bytes as they come: never more than the ceiling is read)
    if (o.size > RECORD_MAX) {
      await o.body.cancel().catch(() => {});
      throw new BackupError(`${id}/COMPLETE.json is larger than ${RECORD_MAX} bytes: refused unread`);
    }
    return new TextDecoder().decode(await readBounded(o.body, RECORD_MAX, `${id}/COMPLETE.json`));
  }
  async getArchive(id: string) {
    const o = await this.s3.get(this.key(id, "backup.tar.age"));
    return o && "body" in o ? o.body : null;
  }
  async latest() {
    let best: string | null = null;
    let cursor: string | undefined;
    do {
      const l = await this.s3.list({ prefix: this.prefix, cursor });
      for (const o of l.objects) {
        const rest = o.key.slice(this.prefix.length);
        const m = /^([^/]+)\/COMPLETE\.json$/.exec(rest);
        if (m && ID.test(m[1]) && (!best || m[1] > best)) best = m[1];
      }
      cursor = l.truncated ? l.cursor : undefined;
    } while (cursor);
    return best;
  }
}

/** A record's bytes, within the ceiling restore reads */
function recordBytes(text: string): Uint8Array {
  const b = new TextEncoder().encode(text);
  if (b.length > RECORD_MAX) throw new BackupError(`the record would be ${b.length} bytes, more than restore reads (${RECORD_MAX})`);
  return b;
}

const LOOPBACK = new Set(["127.0.0.1", "[::1]", "localhost"]);

/** The store DEST names; S3's endpoint from --s3-endpoint or SAGEBRUSH_S3_ENDPOINT, its credentials from the environment */
export function openStore(dest: string, opts: { endpoint?: string; loopbackDrill?: boolean }, env: Record<string, string | undefined> = process.env): Store {
  if (!dest.startsWith("s3://")) {
    if (opts.loopbackDrill) throw new BackupError("--loopback-drill is for an S3 endpoint on this machine, not a directory");
    return new LocalStore(resolve(dest));
  }
  const m = /^s3:\/\/([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])(?:\/(.*))?$/.exec(dest);
  if (!m) throw new BackupError("s3://BUCKET[/PREFIX]: a bucket name is 3-63 lowercase letters, digits, dots and hyphens");
  const prefix = (m[2] ?? "").replace(/\/+$/, "");
  if (prefix.split("/").some((c) => c === "." || c === "..") || /\/\//.test(prefix)) throw new BackupError("an S3 prefix with an empty, \".\" or \"..\" component");
  const raw = opts.endpoint ?? env.SAGEBRUSH_S3_ENDPOINT;
  if (!raw) throw new BackupError("an S3 destination needs --s3-endpoint URL (or SAGEBRUSH_S3_ENDPOINT)");
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new BackupError("--s3-endpoint isn't a URL");
  }
  if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) throw new BackupError("--s3-endpoint is an origin only (scheme, host, port)");
  let drill = false;
  if (u.protocol === "http:") {
    if (!opts.loopbackDrill || !LOOPBACK.has(u.hostname)) throw new BackupError("the S3 endpoint must be https:// (http:// only with --loopback-drill, to this machine: a drill, not a backup to rely on)");
    drill = true;
  } else if (u.protocol !== "https:") throw new BackupError("the S3 endpoint must be https://");
  else if (opts.loopbackDrill) throw new BackupError("--loopback-drill is only for an http:// endpoint on this machine");
  const id = env.SAGEBRUSH_S3_ACCESS_KEY_ID, secret = env.SAGEBRUSH_S3_SECRET_ACCESS_KEY;
  if (!id || !secret) throw new BackupError("set SAGEBRUSH_S3_ACCESS_KEY_ID and SAGEBRUSH_S3_SECRET_ACCESS_KEY in the environment (never on the command line)");
  const s3 = new PortableS3Bucket({ endpoint: u.origin, bucket: m[1], region: env.SAGEBRUSH_S3_REGION, accessKeyId: id, secretAccessKey: secret });
  return new S3Store(s3, prefix ? prefix + "/" : "", `s3://${m[1]}${prefix ? "/" + prefix : ""} at ${u.origin}${drill ? " (DRILL: http on this machine)" : ""}`, drill);
}
