// A published notebook's versions, as the Share dialog says them: how many times it was published and when last, and
// what changed since (its cells, added, removed or edited, compared by id, else by position).  Read from the share's
// own records only: the versions list (signed in, the owner's) and the latest version's notebook file.
import { parseExact } from "../../src/exact-json";
import type { LinkKind } from "./upload";

export interface Published {
  /** how many versions, and the latest's time (ms) */
  count: number;
  latestMs: number;
  /** what changed since the latest version, in a few words, or "" when nothing did; null: couldn't tell */
  changed: string | null;
  /** the latest version's id (its frozen link: /s/<id>@<its first 16 hex digits>) */
  latest: string | null;
  /** as the site has it; null: it doesn't say */
  kind: LinkKind | null;
}
/** A private link's own list of files, opened with its key (private.ts openPrivate); null: not here. */
export type Opened = { manifest: { title: string; author?: string; files: readonly { path: string; sha256: string }[] }; read: (path: string) => Promise<Uint8Array> } | null;

type Cell = { id?: string; cell_type?: string; source?: string | string[] };
const text = (c: Cell) => (Array.isArray(c.source) ? c.source.join("") : c.source ?? "");
const cellsOf = (bytes: ArrayBuffer | Uint8Array): Cell[] | null => {
  try {
    const nb = parseExact(new TextDecoder().decode(bytes));
    return Array.isArray(nb?.cells) ? nb.cells : null;
  } catch {
    return null;
  }
};
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** the cells added, removed and edited from `before` to `after`, in a few words ("" when none) */
export function cellChanges(before: Cell[], after: Cell[]): string {
  const keyed = before.every((c) => c.id) && after.every((c) => c.id);
  const key = (c: Cell, i: number) => (keyed ? c.id! : String(i));
  const old = new Map(before.map((c, i) => [key(c, i), c]));
  let edited = 0, added = 0;
  const seen = new Set<string>();
  after.forEach((c, i) => {
    const k = key(c, i), o = old.get(k);
    seen.add(k);
    if (!o) added++;
    else if (text(o) !== text(c) || (o.cell_type ?? "") !== (c.cell_type ?? "")) edited++;
  });
  const removed = [...old.keys()].filter((k) => !seen.has(k)).length;
  const parts = [edited && `${plural(edited, "cell")} edited`, added && `${added} added`, removed && `${removed} removed`].filter(Boolean);
  if (!parts.length) return "";
  // ("2 cells edited, 1 added": the noun once, on the first part)
  if (!edited) parts[0] = `${plural(added || removed, "cell")} ${added ? "added" : "removed"}`;
  return parts.join(", ");
}

/** What the site has of share `id`: as anyone gets it, or, where others may not have it now, as its owner does (`own`). */
export async function shareNow(id: string): Promise<any | null> {
  const get = (u: string) => fetch(u, { credentials: "same-origin" }).catch(() => null);
  let r = await get(`/api/share/c/${id}`);
  if (r?.status === 403) r = await get(`/api/share/mine/${id}`);
  return r?.ok ? r.json().catch(() => null) : null;
}
/** Where a file of it is: at the files host, or, of what only its owner has, asked for at the site (web/cloud/share/own-file.ts) */
export const fileOf = (c: any, sha256: string) => (c.own ? new URL(`/api/share/mine/${c.id}/${c.version}/${sha256}`, location.href) : new URL(`/c/${c.id}/${sha256}`, c.files_origin)).href;

/** share `id`'s versions and what changed in the notebook `nb` (its path in the share, and its bytes now) since the
 * latest; null if the share can't be read (signed out, another account's, offline) */
export async function published(id: string, nb: { path: string; data: Uint8Array }, open?: (c: any) => Promise<Opened>): Promise<Published | null> {
  const get = (u: string) => fetch(u, { credentials: "same-origin" }).then((r) => (r.ok ? r.json() : null), () => null);
  const [vs, c] = await Promise.all([get(`/api/share/collections/${id}/versions`), shareNow(id)]);
  const list: { created: number }[] | undefined = vs?.versions;
  if (!Array.isArray(list) || !list.length) return null;
  // (the server keeps seconds)
  const out: Published = { count: list.length, latestMs: 1000 * Math.max(...list.map((v) => v.created)), changed: null, latest: typeof vs.latest === "string" ? vs.latest : null, kind: c?.kind === "private" || c?.kind === "public" ? c.kind : null };
  const own = out.kind === "private" ? await open?.(c).catch(() => null) ?? null : null;
  const f = (own ?? c)?.manifest?.files?.find((x: { path: string }) => x.path === nb.path);
  if (!f) return out;
  if (hex(await crypto.subtle.digest("SHA-256", nb.data as BufferSource)) === f.sha256) return { ...out, changed: "" };
  try {
    const r = own ? null : await fetch(fileOf(c, f.sha256));
    const before = own ? cellsOf(await own.read(nb.path)) : r!.ok ? cellsOf(await r!.arrayBuffer()) : null, after = cellsOf(nb.data);
    out.changed = before && after ? cellChanges(before, after) || "only its outputs or settings" : null;
  } catch {}
  return out;
}

/** "Nov 13, 9:02 AM" */
export const when = (ms: number) => new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** a link with a Copy button beside it (`label`: the link's text, else the address itself) */
export function linkWithCopy(url: string, label?: string): HTMLElement {
  const span = document.createElement("span");
  span.className = "pubcopy";
  const a = Object.assign(document.createElement("a"), { href: url, target: "_blank", rel: "noopener", textContent: label ?? url.replace(/^https?:\/\//, "") });
  const b = Object.assign(document.createElement("button"), { type: "button", textContent: "Copy" });
  b.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(url);
      b.textContent = "Copied";
    } catch {
      b.textContent = "Couldn't copy";
    }
    setTimeout(() => (b.textContent = "Copy"), 2000);
  });
  span.append(a, " ", b);
  return span;
}
