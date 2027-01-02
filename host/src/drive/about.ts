// What a saved copy says of itself (host/docs/drive.md): the host's name, the folder that's saved and the home folder,
// and this version's number and time, sealed in HEAD beside them. So a browser that never met the host, and has only what
// opens the copy, can say whose it is and where its files go, and HEAD's number is no longer only the site's word.
//
//   about = base64url(nonce (12) ‖ AES-256-GCM of the JSON below, padded with spaces to a multiple of 512 bytes)
//     key: HKDF-SHA256 of the copy's password, under LABEL; associated data: LABEL, the host's id and the snapshot's
//   {"v": 1, "name", "folder", "home", "generation", "at", "trees"?}
//
// It's bound to its snapshot: another version's in its place doesn't open. WebCrypto alone, since the page reads it too.
export type About = { name: string; folder: string; home: string; generation: number; at: number;
  /** git worktrees in a folder that's put away: what their repositories keep of them, in a version of its own beside this one (away-tree.ts). `path`: in
   *  the folder ("": itself); `at`: the repository's folder for it; `sum`: of its files, by their names; they lie in that version under its place in this list */
  trees?: { snapshot: string; of: { path: string; at: string; sum: string }[] } };
const HEX = /^[0-9a-f]{64}$/;
const isTrees = (t: About["trees"]): boolean => !!t && HEX.test(t.snapshot) && Array.isArray(t.of) && t.of.every((x) => typeof x?.path === "string" && typeof x.at === "string" && HEX.test(x.sum));
type Of = { host: string; snapshot: string };
const LABEL = "sagebrush.host-copy.about.v1", PAD = 512, te = new TextEncoder();
const aad = (o: Of) => te.encode(JSON.stringify([LABEL, o.host, o.snapshot]));
async function keyOf(password: string, use: "encrypt" | "decrypt") {
  const k = await crypto.subtle.importKey("raw", te.encode(password), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: te.encode(LABEL) }, k, { name: "AES-GCM", length: 256 }, false, [use]);
}

export async function sealAbout(password: string, of: Of, a: About): Promise<string> {
  const text = te.encode(JSON.stringify({ v: 1, name: a.name, folder: a.folder, home: a.home, generation: a.generation, at: a.at, ...(a.trees ? { trees: a.trees } : {}) }));
  const plain = new Uint8Array(Math.ceil(text.length / PAD) * PAD).fill(32), iv = crypto.getRandomValues(new Uint8Array(12));
  plain.set(text);
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(of) }, await keyOf(password, "encrypt"), plain));
  let s = "";
  for (const b of [iv, box]) for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Null: it isn't this copy's word on this version, or is in a form this doesn't know. */
export async function openAbout(password: string, of: Of, about: string): Promise<About | null> {
  try {
    const b = Uint8Array.from(atob(about.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const a = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12), additionalData: aad(of) }, await keyOf(password, "decrypt"), b.subarray(12)))) as About & { v: number };
    return a.v === 1 && typeof a.name === "string" && [a.folder, a.home].every((x) => typeof x === "string" && x) && Number.isSafeInteger(a.generation) && Number.isSafeInteger(a.at) ? { name: a.name, folder: a.folder, home: a.home, generation: a.generation, at: a.at, ...(isTrees(a.trees) ? { trees: a.trees } : {}) } : null;
  } catch { return null; }
}
