// "I have opened this version": a browser of the person's opens the copy of a folder with what the ACCOUNT keeps, before that copy may
// be the only one. Which copy it is, and what opens it, come from the account's own list and keys, never from the computer that saved it: a
// wrong password there, or one sealed for another copy, is found while the folder is still in its place.
// It says what it saw, by name: the copy, the version that HEAD names, and the SHA-256 of HEAD and of the key file that the password opened.
// And it reads the few files of that version that the computer names, and says the size and SHA-256 of each, by their order: no name of a file
// is in the word. It proves that it has the password (host/src/drive/opened-proof.ts) and never hands it over. What it doesn't say: that
// every file is there, nor that the recovery code opens it.
import { openedProof, type Opened } from "../../../host/src/drive/opened-proof";
import type { openCopy } from "../copy-reader";
import { DRIVE_API, saysWhich, type Ask } from "./drive-ask";

export type OpenedWord = Omit<Opened, "host"> & { proof: string };
/** none: the account's list has no such copy. device: it doesn't say which they are to this browser. keys: this browser can't open what's sealed for
 *  the account, or nothing is. password: what's sealed doesn't open this copy */
export type NoWord = { no: "none" | "device" | "keys" | "password" };

const HEX = /^[0-9a-f]{64}$/, MOST = 64 << 20, FILE = 16 << 20;
const sumOf = async (b: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>)), (x) => x.toString(16).padStart(2, "0")).join("");

/** `host`, `folder`: the computer's id, and which of its folders. `number`: what the computer asks with, new each time; `files`: the few that it wants read. `kept`: what the account keeps for a copy, and the sealed row it was in, as the site gave it (copy-keys.ts kept). Throws when it
 *  can't be told now: that's no answer, and is asked again. */
export async function openedWord(o: { host: string; folder: string; number: string; files: string[]; ask: Ask; kept: (host: string, volume: string) => Promise<{ password: string; row: string } | null>; load: () => Promise<{ openCopy: typeof openCopy }> }): Promise<OpenedWord | NoWord> {
  const where = `host=${encodeURIComponent(o.host)}&folder=${encodeURIComponent(o.folder)}`;
  const get = async (url: string) => {
    const r = await o.ask(DRIVE_API + url, { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) { void r.body?.cancel(); throw Object.assign(new Error(`the copy can't be read now (${r.status})`), { status: r.status }); }
    return r;
  };
  const object = async (key: string) => {
    const r = await get(`object?${where}&key=${encodeURIComponent(key)}`);
    if (Number(r.headers.get("content-length") ?? 0) > MOST) { void r.body?.cancel(); throw new Error("a part of the copy is too big"); }
    return new Uint8Array(await r.arrayBuffer());
  };
  let short = false;
  const l = await o.ask(DRIVE_API + "hosts", { cache: "no-store" }, { enough: saysWhich, without: () => { short = true; } });
  if (!l.ok) throw new Error(`the site can't say which copies there are (${l.status})`);
  const list = (await l.json()) as { folders?: { host?: unknown; folder?: unknown; volume?: unknown }[] };
  if (short) return { no: "device" };
  const volume = (Array.isArray(list.folders) ? list.folders : []).find((f) => f.host === o.host && f.folder === o.folder)?.volume;
  if (typeof volume !== "string" || !volume) return { no: "none" };
  const kept = await o.kept(o.host, volume);
  if (!kept) return { no: "keys" };
  const { password } = kept;

  const head = await object("HEAD"), h = JSON.parse(new TextDecoder().decode(head)) as { snapshot: string; generation: number; time: number; index: string[] };
  if (!HEX.test(h?.snapshot) || !Array.isArray(h.index) || !h.index.every((i) => HEX.test(i))) throw new Error("the copy's HEAD isn't one");
  // (the key file asked for last before it opened is the one that did)
  let key: Uint8Array | null = null;
  const { openCopy } = await o.load();
  let r: Awaited<ReturnType<typeof openCopy>>;
  try {
    r = await openCopy({
      password,
      keys: async () => ((await (await get(`keys?${where}`)).json()) as { keys: string[] }).keys,
      async object(k) { const b = await object(k); if (k.startsWith("repo/keys/")) key = b.slice(); return b; },
    });
  } catch (e) { if ((e as { kind?: unknown } | null)?.kind === "BadKey") return { no: "password" }; throw e; }
  const opened = key as Uint8Array | null;
  if (!opened) throw new Error("the copy was opened without a key file");
  await r.at(h as Parameters<typeof r.at>[0]);
  await r.list("");
  const sums: Opened["sums"] = [];
  for (const path of o.files) {
    // (they are small ones: a page doesn't take a large one into its memory because it is asked to)
    const cut = path.lastIndexOf("/"), n = (await r.list(cut < 0 ? "" : path.slice(0, cut))).find((x) => x.name === path.slice(cut + 1));
    if (n?.type !== "file" || !(n.size <= FILE)) throw new Error("a file that it wants read isn't a small one in this copy");
    const b = await r.read(path); sums.push({ size: b.length, sha256: await sumOf(b) });
  }
  // (saved anew meanwhile: the word would be for what isn't there any more)
  if ((await sumOf(await object("HEAD"))) !== (await sumOf(head))) throw new Error("the copy changed while it was opened");
  const w = { volume, snapshot: h.snapshot, head: await sumOf(head), key: await sumOf(opened), row: await sumOf(new TextEncoder().encode(kept.row)), sums };
  return { ...w, proof: await openedProof(password, o.number, { host: o.host, ...w }) };
}
