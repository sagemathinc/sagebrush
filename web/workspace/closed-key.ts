// This browser's key of My files after the account was closed here: it stays while the account can still be kept, or keeping it would
// open no file again. It opens nothing meanwhile, as nobody is signed in. It goes only
//   - as the person says so ("This isn't my computer"), or
//   - once the site has said in so many words that the account is gone. For that the site gave this browser a random word as the account
//     was closed, asked about without a sign-in. No answer, a word it doesn't know, or anything else isn't that: the key stays.
// The same account signed in here again: the word is let go of, and nothing else.
import { accountHash } from "../sync-protocol/protocol";
import { e2eAccountOf, here } from "./e2e-here";

export const GONE_URL = "/api/share/account/gone";
export const CLOSED_KEY = "sagebrush-closed-accounts";
const ASK_MS = 15_000, EVERY_MS = 6 * 3_600_000;
/** by the account's hash: the word, from when on it's worth asking, and when that was last done (ms) */
type Held = Record<string, { word: string; from: number; asked?: number }>;

function held(): Held {
  try {
    const v = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? "{}") as Held;
    return Object.fromEntries(Object.entries(v ?? {}).filter(([h, x]) => /^[0-9a-f]{64}$/.test(h) && typeof x?.word === "string" && typeof x.from === "number"));
  } catch { return {}; }
}
function put(h: Held) { try { if (Object.keys(h).length) localStorage.setItem(CLOSED_KEY, JSON.stringify(h)); else localStorage.removeItem(CLOSED_KEY); } catch {} }
function drop(hash: string) { const h = held(); if (hash in h) { delete h[hash]; put(h); } }

/** Whether this browser has a key of this account's; null: that can't be read. */
export const keyHere = async (account: string): Promise<boolean | null> => here.keyed(await accountHash(account)).catch(() => null);
/** The account was closed here, and is deleted from `goes` (seconds) on. */
export async function holdWord(account: string, word: string, goes: number): Promise<void> { put({ ...held(), [await accountHash(account)]: { word, from: goes * 1000 } }); }

async function forget(hash: string): Promise<void> {
  const m = (await import(/* @vite-ignore */ new URL("/sagebrush-e2e.js", location.href).href)) as Pick<typeof import("./e2e-start"), "forgetKeys">;
  await m.forgetKeys(e2eAccountOf(hash));
  drop(hash);
}
/** As the person says so. */
export const forgetKey = async (account: string): Promise<void> => forget(await accountHash(account));

/** As a page loads, once who is signed in here is known (`account`; null: nobody, or not known). */
export async function lookAtClosed(account: string | null, now = Date.now()): Promise<void> {
  if (account) drop(await accountHash(account));
  for (const [hash, x] of Object.entries(held())) {
    if (now < x.from || (x.asked !== undefined && now >= x.asked && now - x.asked < EVERY_MS)) continue;
    put({ ...held(), [hash]: { ...x, asked: now } });
    try {
      const r = await fetch(GONE_URL, { method: "POST", credentials: "omit", cache: "no-store", redirect: "error", headers: { "content-type": "application/json" }, body: JSON.stringify({ word: x.word }), signal: AbortSignal.timeout(ASK_MS) });
      // (signed in again meanwhile, in any tab, or closed anew: that word isn't asked about any more)
      if (r.status === 200 && ((await r.json()) as { gone?: unknown } | null)?.gone === true && held()[hash]?.word === x.word) await forget(hash);
    } catch (e) { console.warn("a closed account's key:", e); }
  }
}
