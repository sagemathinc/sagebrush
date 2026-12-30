// A private link's files, opened in the browser of whoever has the link (/sagebrush-share-private.js, loaded by view.ts for
// such a link only). What the server gives is sealed (web/workspace/e2e/link-seal.ts); its key was in the link.
import { linkKey, MANIFEST, openFile, openManifest, plainSize, type LinkFile } from "../workspace/e2e/link-seal";

type Sealed = { path: string; sha256?: string; size: number };
/** What isn't there, or isn't what this link was made with, in words for whoever opened it. */
export const PRIVATE_LINK = {
  noKey: "This is a private link, and the end of it is missing: the part after the # is its key. Ask for the whole link again, or copy all of it.",
  wrongKey: "This private link doesn't open. Its key isn't the one it was made with: copy the whole link again.",
  notPrivate: "This isn't the private link you were given: what is at this address now is public, so it isn't shown. Ask whoever sent it to you.",
  file: (path: string) => `${path} couldn't be opened: what the server has isn't the file this link was made with.`,
};

/** The link's list of files, and how each is read; or why it can't be opened. `sealed`: what the server lists of it;
 *  `urlOf`: where each of those is. */
export async function openPrivate(text: string | null, sealed: readonly Sealed[], urlOf: (f: Sealed) => string) {
  const key = text === null ? null : await linkKey(text);
  if (!key) return text ? PRIVATE_LINK.wrongKey : PRIVATE_LINK.noKey;
  const get = async (f: Sealed) => {
    // (the owner's own way asks the site first, by their session: view.ts)
    const url = new URL(urlOf(f), location.href);
    const r = await fetch(url, { credentials: url.origin === location.origin ? "same-origin" : "omit", referrerPolicy: "no-referrer" });
    if (!r.ok) throw new Error(`The files couldn't be loaded (HTTP ${r.status}). Try again in a moment.`);
    return new Uint8Array(await r.arrayBuffer());
  };
  const at = new Map(sealed.map((f) => [f.path, f])), list = at.get(MANIFEST);
  if (!list) return PRIVATE_LINK.wrongKey;
  const bytes = await get(list);
  const m = await openManifest(key, bytes).catch(() => null);
  // (each file at its place in the list, and of its size: else the server's list isn't this manifest's)
  if (!m || m.files.some((f, i) => { const s = at.get(`${i}`); return !s || plainSize(s.size) !== f.size; })) return PRIVATE_LINK.wrongKey;
  const where = new Map<string, Sealed>(m.files.map((f, i) => [f.path, at.get(`${i}`)!]));
  return {
    manifest: { ...m, files: m.files as LinkFile[] },
    /** where a file's sealed bytes are: a name for it, as the page's other files have (read() opens them) */
    urlOf: (path: string) => urlOf(where.get(path)!),
    async read(path: string): Promise<Uint8Array> {
      const f = m.files.find((x) => x.path === path), s = where.get(path);
      if (!f || !s) throw new Error(`${path} isn't in this link`);
      const b = await get(s);
      return openFile(key, f, b).catch(() => { throw new Error(PRIVATE_LINK.file(path)); });
    },
  };
}
