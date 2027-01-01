// With a browser removed from My files, every other sign-in of the account ends too (POST /auth/logout-others): whoever has
// that browser could else go on as the person, without the keys. This browser stays signed in, and the account's computers
// stay connected. A part of the keys' dialogs (my-files-keys-ui.ts).
//
// That it is to be done is written down here before the browser is removed, and stays until the site has said that it did it.
// So a page that is closed in between, or a sign-out that fails once the keys are gone, is told at the top of Files, with a
// button, for as long as it lasts.
import { accountHash } from "../sync-protocol/protocol";
import { e2eAccountOf } from "./e2e-here";

const KEY = "sagebrush-end-sign-ins:", ME = "/api/share/me", OTHERS = "/auth/logout-others", MS = 30_000;
/** The browsers removed, or about to be; `gone`: one of them is for certain. */
export type Owed = { ids: string[]; names: string[]; gone: boolean };
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.length > 0 && x.every((y) => typeof y === "string");
/** (where the storage takes nothing: for as long as the page is open) */
const here = new Map<string, Owed>();

/** `id`: the account, as its keys name it. */
export function owed(id: string): Owed | null {
  try {
    const o = JSON.parse(localStorage.getItem(KEY + id) ?? "null");
    if (o && strings(o.ids) && strings(o.names)) return { ids: o.ids, names: o.names, gone: o.gone === true };
  } catch {}
  return here.get(id) ?? null;
}
function write(id: string, o: Owed | null) {
  if (o) here.set(id, o); else here.delete(id);
  try { if (o) localStorage.setItem(KEY + id, JSON.stringify(o)); else localStorage.removeItem(KEY + id); } catch {}
}
/** Before a browser is removed (`gone`: once it is). What an earlier removal still has to do stays in it. */
export function owe(id: string, x: { id: string; name: string }, gone = false): void {
  const o = owed(id), had = o?.ids.includes(x.id);
  write(id, { ids: o ? (had ? o.ids : [...o.ids, x.id]) : [x.id], names: o ? (had ? o.names : [...o.names, x.name]) : [x.name], gone: gone || o?.gone === true });
}
/** Those of `ids` are taken off it: they weren't removed after all. */
export function notOwed(id: string, ids: readonly string[]): void {
  const o = owed(id);
  if (!o) return;
  const left = o.ids.flatMap((x, i) => (ids.includes(x) ? [] : [i]));
  write(id, left.length ? { ...o, ids: left.map((i) => o.ids[i]), names: left.map((i) => o.names[i] ?? "") } : null);
}
export const settled = (id: string): void => write(id, null);

const fail = (code: string, more: object = {}) => Object.assign(new Error(code), { code, ...more });
/** Who is signed in here, and whether this site can end the others' sign-ins; null: that can't be said now. */
async function me(ms = MS): Promise<{ account: string; can: boolean } | null> {
  const r = await fetch(ME, { credentials: "same-origin", signal: AbortSignal.timeout(ms) }).catch(() => null);
  if (r?.status === 401) throw fail("sign_in");
  const v = r?.ok ? ((await r.json().catch(() => null)) as { account_id?: unknown; sign_out_others?: unknown } | null) : null;
  return typeof v?.account_id === "string" ? { account: v.account_id, can: v.sign_out_others === true } : null;
}
/** Whether this site can do it: false only where it says so. */
export const canEnd = async (): Promise<boolean> => (await me(5000).catch(() => null))?.can !== false;

/** Every other sign-in of the account ends. Throws, with a code: "sign_in" or "fresh_auth_required" (then `say`, where it has
 *  to be by another way than the last one); "site": this site can't do it; "other_account": somebody else is signed in here now. */
export async function endOthers(id: string): Promise<void> {
  const who = await me();
  if (!who) throw fail("unreachable");
  if (e2eAccountOf(await accountHash(who.account)) !== id) throw fail("other_account");
  if (!who.can) throw fail("site");
  const r = await fetch(OTHERS, { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: who.account }), signal: AbortSignal.timeout(MS) }).catch(() => null);
  const v = (await r?.json().catch(() => null)) as { ended?: unknown; error?: unknown; ways?: unknown } | null | undefined;
  // (only its own word counts: any other answer may be some other page's)
  if (r?.ok && v?.ended === "others") return;
  if (r?.status === 401) throw fail(v?.error === "fresh_auth_required" ? "fresh_auth_required" : "sign_in");
  if (r?.status === 403 && v?.error === "way_not_ready") throw strings(v.ways) ? fail("fresh_auth_required", { say: `Sign in once more, ${byWay(v.ways)}: only then can your other browsers be signed out.` }) : fail("site");
  if (r?.status === 404) throw fail("site");
  throw fail(r?.status === 409 ? "other_account" : "unreachable");
}
const WAY: Record<string, string> = { passkey: "with your passkey", google: "with Google", password: "with your password", magic: "with the code we email you", sso: "with your organization's account" };
const byWay = (ways: string[]) => ways.map((w) => WAY[w] ?? "").filter(Boolean).join(" or ") || "in another way";
