// Tests only: an ephemeral S3-compatible server (SeaweedFS `weed mini`, a
// separate process, never linked or shipped) on free loopback ports, with
// credentials made for this run and passed by environment only.  The binary
// is the operator's download in tools/ (its version and sha256 are recorded with
// the test results), or $SAGEBRUSH_TEST_S3_BIN.

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import type { S3Config } from "../r2-s3";

/** A loopback port free now, whose +10000 (SeaweedFS's gRPC offset) is free too, both below Linux's ephemeral range
 * (32768 up), where an outbound connection could take one before SeaweedFS binds it; never one in `taken` (the same
 * server's other ports: two of its five drawn alike made its filer fail to bind, a merge-group flake, Dec 6). */
async function freePort(taken: Set<number> = new Set()): Promise<number> {
  const probe = (port: number) => new Promise<number>((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(port, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolve(p));
    });
  });
  for (;;) {
    const p = 20000 + Math.floor(Math.random() * 2760);
    if (taken.has(p)) continue;
    try {
      await probe(p);
      await probe(p + 10000);
      return p;
    } catch {}
  }
}

export interface TestS3 {
  config: S3Config;
  /** the server's process, for a test that kills it */
  proc: ChildProcess;
  stop(): Promise<void>;
}

/** Five distinct free ports for one server (each with its +10000 also distinct, as freePort only draws below 22760) */
export async function serverPorts(): Promise<number[]> {
  const taken = new Set<number>();
  for (let i = 0; i < 5; i++) taken.add(await freePort(taken));
  return [...taken];
}

// (a port taken by another process between the probe and SeaweedFS's bind: the server exits at once saying so, in either
//  of SeaweedFS 4.53's two ways, and a new server on new ports is started, at most twice more)
export async function startTestS3(root: string, bucket = "sagebrush-test"): Promise<TestS3> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await startOnce(root, bucket);
    } catch (e) {
      if (attempt >= 3 || !/address already in use|Port allocation failed/.test((e as Error).message)) throw e;
    }
  }
}

async function startOnce(root: string, bucket: string): Promise<TestS3> {
  const bin = process.env.SAGEBRUSH_TEST_S3_BIN ?? join(import.meta.dir, "../../../../tools/seaweedfs-4.53/bin/weed");
  if (!existsSync(bin)) throw new Error(`no test S3 server at ${bin}`);
  const dir = mkdtempSync(join(root, "s3-"));
  const [master, volume, filer, s3, admin] = await serverPorts();
  const accessKeyId = "test" + randomBytes(8).toString("hex");
  const secretAccessKey = randomBytes(24).toString("hex");
  const env: Record<string, string> = { ...(process.env as Record<string, string>), AWS_ACCESS_KEY_ID: accessKeyId, AWS_SECRET_ACCESS_KEY: secretAccessKey };
  // (the project's DEBUG is not SeaweedFS's -debug flag)
  delete env.DEBUG;
  // (a fixed number of small volumes: left to itself, `weed mini` sizes its volume count from the host's free disk space,
  // and with a few GB free it has no writable volume, so every write fails (a checksum mismatch, then a 500); measured
  // Nov 17 2026, when this suite began failing as the host's /tmp filled.  16 volumes of 64 MB hold every suite's data)
  const proc = spawn(bin, ["mini", `-dir=${dir}`, "-ip=127.0.0.1", "-ip.bind=127.0.0.1", `-master.port=${master}`, `-volume.port=${volume}`, `-filer.port=${filer}`, `-s3.port=${s3}`, `-admin.port=${admin}`, "-admin.ui=false", "-master.telemetry=false", "-webdav=false", "-volume.max=16", "-master.volumeSizeLimitMB=64"], { env, stdio: ["ignore", "ignore", "pipe"] });
  let err = "";
  proc.stderr!.on("data", (d) => (err = (err + String(d)).slice(-4000)));
  const endpoint = `http://127.0.0.1:${s3}`;
  const config: S3Config = { endpoint, bucket, region: "us-east-1", accessKeyId, secretAccessKey };
  const { PortableS3Bucket } = await import("../r2-s3");
  const b = new PortableS3Bucket(config);
  const end = Date.now() + 90_000;
  for (;;) {
    if (proc.exitCode !== null) {
      rmSync(dir, { recursive: true, force: true });
      throw new Error(`test S3 server exited: ${err.slice(-1500)}`);
    }
    try {
      await b.createBucket();
      break;
    } catch (e) {
      if (Date.now() > end) throw new Error(`test S3 server not ready: ${(e as Error).message}; ${err.slice(-1500)}`);
      await Bun.sleep(250);
    }
  }
  return {
    config,
    proc,
    async stop() {
      if (proc.exitCode === null && proc.signalCode === null) {
        const gone = new Promise((r) => proc.once("exit", r));
        proc.kill("SIGKILL");
        await gone;
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
