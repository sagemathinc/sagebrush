// The models this browser may run (models.json, pinned): their files, where each is cached (WebLLM's Cache API scopes,
// under the very URLs WebLLM asks for), and how much of each is cached now. Shared by the page (the picker's "downloaded"
// and sizes, without loading WebLLM) and the worker (worker.ts: the download, the check, the load).
import PINS from "./models.json";

export { PINS };
export type Pin = (typeof PINS.models)[number];
export type Item = { name: string; url: string; scope: string; bytes: number; sha: string };
export const pinOf = (id: string): Pin => { const m = PINS.models.find((x) => x.id === id); if (!m) throw new Error(`no pinned model ${id}`); return m; };
export const pinned = (id: string): Pin | null => PINS.models.find((x) => x.id === id) ?? null;
export const items = (m: Pin): Item[] => [
  ...Object.entries(m.files).map(([name, [bytes, sha]]) => ({ name, url: m.model + name, scope: name === "mlc-chat-config.json" ? "webllm/config" : "webllm/model", bytes: bytes as number, sha: sha as string })),
  { name: "model library (wasm)", url: m.lib.url, scope: "webllm/wasm", bytes: m.lib.bytes, sha: m.lib.sha256 },
];
export const totalBytes = (m: Pin) => items(m).reduce((a, b) => a + b.bytes, 0);
/** How much of `m` is in this browser's cache: bytes and files (present only; the worker checks each against its pin). */
export async function cacheState(m: Pin) {
  let have = 0, files = 0;
  const all = items(m);
  for (const it of all) if (await (await caches.open(it.scope)).match(it.url)) { have += it.bytes; files++; }
  return { have, total: totalBytes(m), files, of: all.length };
}
