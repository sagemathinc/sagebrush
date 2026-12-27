// Private R2 bucket. The cf CLI percent-encodes "/" in a key, so the keys use "--".
import { plain } from "./response.ts";

interface R2Obj { size: number; httpEtag: string; range?: { offset?: number; length?: number }; body?: ReadableStream }
export interface R2Bucket {
  head(key: string): Promise<R2Obj | null>;
  get(key: string, opts?: { range?: { offset: number; length?: number } | { suffix: number } }): Promise<R2Obj | null>;
}
const UK = "unkernel-0.2.0-261123-8f039c5";
// (the standalone /linux/ page stays on 0.2.0 until it moves; /linux/frame needs 0.3.0)
export const UK3 = "unkernel-0.3.0-261211-8c60aa6";
const JS = "text/javascript; charset=utf-8", TXT = "text/plain; charset=utf-8";
// (the frame's rows: exactly the content types their R2 objects were uploaded with)
const MJS = "text/javascript", PLAIN = "text/plain";
export type AssetList = Record<string, { type: string; size: number; sha256: string }>;
/** What /linux/frame uses, served by every deployment: path -> type, size, sha256 (the bytes uploaded; the Worker checks
 *  the size, copy-assets.mjs the sha256 as a bucket is filled). */
export const FRAME_ASSETS: AssetList = {
  "xterm-6.0.0/xterm.mjs": { type: JS, size: 344970, sha256: "b336ec65a086c056d4804b3d4c2347da5663d3f23c3f25be866467bd8857ad59" },
  "xterm-6.0.0/xterm.css": { type: "text/css; charset=utf-8", size: 7112, sha256: "854a7c0fb70e8b1a083c16797ab827299fb18744f5ad34f227b48337e33293c6" },
  "xterm-6.0.0/LICENSE": { type: TXT, size: 1261, sha256: "b569f629d00f2626a8100df2a1798210535621e42164dfd426a6fe5aac7b0ccd" },
  // ---- /linux/frame (Claude and Codex in the Agents page): unkernel 0.3.0, whose addCommand, mount and cpus the frame
  // uses, its Debian image (abi 7), xterm's web-links addon, and the two agents' pinned releases. Each file exactly as
  // its publisher released it (unkernel's npm tarball; the image as unkernel's CLI fetched and verified it). The GPU
  // files are listed because the SDK names them beside web.mjs, but the frame boots with gpu and gl off, so it never
  // asks for them.
  [`${UK3}/web.mjs`]: { type: MJS, size: 518984, sha256: "ccdec27a04d1ad6439ed2aafce2cef2943b85384b41242b6c2c3cb739185fc90" },
  [`${UK3}/_chunks/core.mjs`]: { type: MJS, size: 1108248, sha256: "89964df580cfd84757be69612c7d9d0d8b7f78fd8bafb1aaad91722821071c92" },
  [`${UK3}/_chunks/client.mjs`]: { type: MJS, size: 179350, sha256: "c9cc231ed46a169b6a5dadf040dd5e19ecde25152bb0b09ad1ead1425c44075b" },
  [`${UK3}/_chunks/vk-host.mjs`]: { type: MJS, size: 410, sha256: "31144191d1f426a40633952cde4cca66d71a5c77cc34a6741b12bc51e058561e" },
  [`${UK3}/_chunks/vk-shader.mjs`]: { type: MJS, size: 43, sha256: "10fa58e384c1786282a938145f8f36b36bc9b2e70d73c48134b0c0c018afb4e7" },
  [`${UK3}/unkernel.wasm`]: { type: "application/wasm", size: 13346400, sha256: "462be42ae29e3b0797dbb49fd55bf1a092d8b7f31c4dcd781c42038edd52d61b" },
  [`${UK3}/kwvk-naga.wasm`]: { type: "application/wasm", size: 1478369, sha256: "62e1aaeb43fcff7eb0696137816f6f3de628294565f44d89e73e672c51c0efae" },
  [`${UK3}/virgl.mjs`]: { type: MJS, size: 112812, sha256: "ab244c6bbd34b22a36a3042b01acb92412d109ef7f6ca61c41abc1b2d8276115" },
  [`${UK3}/virgl.wasm`]: { type: "application/wasm", size: 490165, sha256: "8d0fa5ff9ac7c9360f82fd3d88b530e2d9510076d0d6fef0a7ff2cb344d35979" },
  [`${UK3}/LICENSE`]: { type: PLAIN, size: 18002, sha256: "231f7edcc7352d7734a96eef0b8030f77982678c516876fcb81e25b32d68564c" },
  [`${UK3}/LICENSE-MIT`]: { type: PLAIN, size: 1083, sha256: "e2aa219a64c76b5bd06d177c4229a95edfff44a0276af9eb4b4b8e20c613e05e" },
  [`${UK3}/distros.json`]: { type: "application/json", size: 470, sha256: "dfc6d8fa14157817715307b45925764fd30ccd0a7bacc7ececda778d1adf2d01" },
  "debian-13.7-f690ed220a14dcec.erofs": { type: "application/octet-stream", size: 77791232, sha256: "15c80aff5089bf6cbcd82964bcecafa1bea5086aa526170bcbd4974b947cdf78" },
  "xterm-addon-web-links-0.12.0/addon-web-links.mjs": { type: MJS, size: 3148, sha256: "cce9cc1905c4d369dfa70ef0ed1eea12700754818a6c480d1fd94895dddd1a25" },
  "xterm-addon-web-links-0.12.0/LICENSE": { type: PLAIN, size: 1103, sha256: "689ceb10716bd7a87a804c14951d7c2b818cbd60aab83d540902470ce3b13444" },
  // (the agents, provided to the guest unmodified (William, Dec 21: served from our storage, checksum-checked). Claude
  //  Code: gzip of Anthropic's linux-arm64 binary; the guest checks the binary inside against Anthropic's manifest
  //  sha256 (frame-client.js PROVIDED) before it runs. Codex: npm's tarball, unchanged; the guest checks npm's sha512)
  "agents/claude-2.1.354-linux-arm64.gz": { type: "application/gzip", size: 165508923, sha256: "f123dcaa0db5df5ca2448f181925cc703dc298493929e193ebccd49f3d7d9969" },
  "agents/codex-0.177.4-linux-arm64.tgz": { type: "application/gzip", size: 158903045, sha256: "bdc7e9f5645badfaac5af26f147e7c885bab95e98662c4d4d49fccffb0f90b1c" },
};
/** What /linux/assets/ serves on DEV: those, and what only the standalone /linux/ page uses. */
export const ASSETS: AssetList = {
  ...FRAME_ASSETS,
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
