// Private R2 bucket. The cf CLI percent-encodes "/" in a key, so the keys use "--".
import { plain } from "./response.ts";

interface R2Obj { size: number; httpEtag: string; range?: { offset?: number; length?: number }; body?: ReadableStream }
export interface R2Bucket {
  head(key: string): Promise<R2Obj | null>;
  get(key: string, opts?: { range?: { offset: number; length?: number } | { suffix: number } }): Promise<R2Obj | null>;
}
const UK = "unkernel-0.2.0-261123-8f039c5";
const JS = "text/javascript; charset=utf-8", TXT = "text/plain; charset=utf-8";
/** What /linux/assets/ serves: path -> type, size, sha256 (the bytes uploaded; the Worker checks the size). */
export const ASSETS: Record<string, { type: string; size: number; sha256: string }> = {
  [`${UK}/web.mjs`]: { type: JS, size: 358213, sha256: "35402c8fc2c61664025d80f3d8aed0161cdb696851387341a71968398d9f2535" },
  [`${UK}/_chunks/core.mjs`]: { type: JS, size: 475147, sha256: "ff385fd01d92c1a6038ac41f8e56842abbe24207904a2cc0a71fda4258c8a9b7" },
  [`${UK}/unkernel.wasm`]: { type: "application/wasm", size: 11383241, sha256: "e6c748fc99516b98997122d92781bf95c13956b76f87e8011e2d714cad0247aa" },
  [`${UK}/LICENSE`]: { type: TXT, size: 18002, sha256: "231f7edcc7352d7734a96eef0b8030f77982678c516876fcb81e25b32d68564c" },
  [`${UK}/LICENSE-MIT`]: { type: TXT, size: 1083, sha256: "e2aa219a64c76b5bd06d177c4229a95edfff44a0276af9eb4b4b8e20c613e05e" },
  [`${UK}/distros.json`]: { type: "application/json", size: 470, sha256: "93dff645db9796f3f1303d4d09cec15cf8e6e58e4732a02d41f15e96ad389e64" },
  "debian-13.7-08e8344aae97.erofs": { type: "application/octet-stream", size: 72749056, sha256: "08e8344aae97cfa8b31226da553fe409e39592790d8ac5ddb9928f4530251587" },
  // (the agent layer for Claude in this browser: Node and sagebrush-agent, no Anthropic package; built by
  //  ../../site/agent-layer/build-agent-layer.sh, reproducibly, its sha256 and size as ../../site/agent-layer/expected.json says)
  "agent-layer-c25881de02135642.ext4": { type: "application/octet-stream", size: 268435456, sha256: "c25881de02135642888ba68e1dc5e17a66ca230bcca402b2cf1f7fcf251f779d" },
  "xterm-6.0.0/xterm.mjs": { type: JS, size: 344970, sha256: "b336ec65a086c056d4804b3d4c2347da5663d3f23c3f25be866467bd8857ad59" },
  "xterm-6.0.0/xterm.css": { type: "text/css; charset=utf-8", size: 7112, sha256: "854a7c0fb70e8b1a083c16797ab827299fb18744f5ad34f227b48337e33293c6" },
  "xterm-6.0.0/LICENSE": { type: TXT, size: 1261, sha256: "b569f629d00f2626a8100df2a1798210535621e42164dfd426a6fe5aac7b0ccd" },
};
export const keyOf = (path: string) => path.replace(/\//g, "--");

/** One allow-listed asset from the bucket: all of it, or one range (bytes=a-b, a- or -n; nothing else). */
export async function serveAsset(req: Request, bucket: R2Bucket, path: string, head: boolean): Promise<Response> {
  const want = ASSETS[path];
  const headers: Record<string, string> = { "content-type": want.type, "accept-ranges": "bytes", "cache-control": "private, max-age=31536000, immutable" };
  const meta = await bucket.head(keyOf(path));
  // (the bucket's object must be the one listed: a missing or different-sized one is never served)
  if (!meta || meta.size !== want.size) return plain(502, "asset unavailable\n");
  headers.etag = meta.httpEtag;
  const size = meta.size, rh = req.headers.get("range");
  if (rh === null) {
    if (head) return new Response(null, { headers: { ...headers, "content-length": String(size) } });
    const obj = await bucket.get(keyOf(path));
    if (!obj?.body || obj.size !== want.size) return plain(502, "asset unavailable\n");
    return new Response(obj.body, { headers: { ...headers, "content-length": String(size) } });
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(rh.trim());
  let start: number, end: number;
  if (!m || (m[1] === "" && m[2] === "")) return plain(416, "one range only: bytes=a-b, a- or -n\n", { "content-range": `bytes */${size}` });
  if (m[1] === "") {
    const n = Number(m[2]);
    if (n === 0) return plain(416, "an empty range\n", { "content-range": `bytes */${size}` });
    start = Math.max(0, size - n); end = size - 1;
  } else {
    start = Number(m[1]); end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (start >= size || end < start) return plain(416, "out of range\n", { "content-range": `bytes */${size}` });
  }
  const length = end - start + 1;
  const range = { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(length) };
  if (head) return new Response(null, { status: 206, headers: range });
  const obj = await bucket.get(keyOf(path), { range: { offset: start, length } });
  if (!obj?.body || obj.size !== want.size) return plain(502, "asset unavailable\n");
  return new Response(obj.body, { status: 206, headers: range });
}
