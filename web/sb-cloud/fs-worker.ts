// The worker: master's web/shims/fs.ts in mediated mode over master's web/term-sync.ts channel, unchanged; it runs
// file operations under the mount and outside it, and posts each outcome.
import * as fs from "../shims/fs.ts";
import { WorkerChannel } from "../term-sync.ts";
import nodefs from "node:fs";

self.onmessage = (e: MessageEvent) => {
  const { control, data, gen, local } = e.data;
  const ch = new WorkerChannel({ control, data, gen, post: (m) => (self as any).postMessage({ msg: m }), waitMs: 60_000 });
  fs.mediate({ request: (h, o) => ch.request(h, o) } as any, () => { throw new Error("cancelled"); });
  const out: any[] = [];
  const step = (name: string, f: () => any) => {
    try { out.push([name, f()]); } catch (err: any) { out.push([name, "ERROR " + (err?.code ?? "") + " " + String(err?.message).slice(0, 80)]); }
  };
  const C = "/home/user/cloud";
  step("listdir cloud", () => fs.readdirSync(C).length);
  step("listdir cloud/d42", () => fs.readdirSync(C + "/d42").length);
  step("stat cloud/d42/f0777 size", () => fs.statSync(C + "/d42/f0777").size);
  step("stat cloud/d42 isDirectory", () => fs.statSync(C + "/d42").isDirectory());
  step("read 100 bytes at 1000 (ranged, by descriptor)", () => {
    const fd = fs.openSync(C + "/d42/f0777", 0);
    fs.seekFd(fd, 1000, 0);
    const b = fs.readFd(fd, 100);
    fs.closeSync(fd);
    return Buffer.compare(Buffer.from(b), nodefs.readFileSync(local + "/d42/f0777").subarray(1000, 1100)) === 0 ? "identical" : "DIFFERENT";
  });
  step("read whole cloud/d07/f0001", () => Buffer.compare(Buffer.from(fs.readFileSync(C + "/d07/f0001")), nodefs.readFileSync(local + "/d07/f0001")) === 0 ? "identical" : "DIFFERENT");
  step("stat a missing path", () => fs.statSync(C + "/d42/nope"));
  step("write under the mount", () => fs.writeFileSync(C + "/new.txt", "x"));
  step("mkdir under the mount", () => fs.mkdirSync(C + "/newdir"));
  step("rename into the mount", () => fs.renameSync("/home/user/notes.txt", C + "/moved.txt"));
  step("read outside the mount (the fallback)", () => new TextDecoder().decode(fs.readFileSync("/home/user/notes.txt")));
  (self as any).postMessage({ end: out });
};
