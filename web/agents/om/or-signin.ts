// "Sign in with OpenRouter": a key for this browser (or for one of the person's hosts) made at OpenRouter, where they say how
// much it may spend and for how long, instead of one made there by hand and pasted here. OAuth with PKCE, S256
// (openrouter.ai/docs/guides/overview/auth/oauth):
//   - a verifier made anew for each press, kept in this tab alone (its sessionStorage: a phone may drop the tab meanwhile);
//     OpenRouter's page is given its hash;
//   - that page, in a tab of its own, sends the person to /agents/openrouter/ of this site with a code (answer.js there),
//     which takes it out of its address at once and leaves it for the tab that asked, in localStorage, each answer in a place
//     of its own. It is worth nothing without the verifier, and is taken away as it's read, or once it's too old;
//   - an answer whose `state` this tab didn't ask with is left alone here, and one nobody asked for isn't even kept there;
//   - the code and the verifier go to OpenRouter, once, for the key. The key goes where a typed one does (picker.ts keyRow).
import { openRouterBase } from "./open-model";

/** What is asked for; at OpenRouter the person may change both. */
export const LIMIT = 5, DAYS = 90;
export const CALLBACK = "/agents/openrouter/";
/** Shared with answer.js: the questions open now, {state: when}, and an answer waiting (its state after the name). */
export const ASKED = "sb-openrouter-asked", ANSWER = "sb-openrouter-answer";
const MINE = "sb-openrouter-mine", OPEN_MS = 2 * 3_600_000, CODE_MS = 10 * 60_000;
/** Says what the person should know though the window it was for is gone: the page's (page/open-models.ts). */
export const unused: { say(words: string): void } = { say() {} };
type Mine = { state: string; verifier: string; who: string; host: string; at: number };

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const read = (s: Storage, k: string): any => { try { return JSON.parse(s.getItem(k) ?? "null"); } catch { return null; } };
const drop = (s: Storage, k: string) => { try { s.removeItem(k); } catch {} };
const fresh = (a: any, now: number) => typeof a?.at === "number" && Math.abs(now - a.at) < CODE_MS;
/** The answers nobody took in time go. */
const tidy = (now: number) => { try { for (const k of Object.keys(localStorage)) if (k.startsWith(ANSWER + "-") && !fresh(read(localStorage, k), now)) drop(localStorage, k); } catch {} };

/** Whether this page can: OpenRouter answers to https, and to this computer. */
export const canSignIn = () => !!globalThis.crypto?.subtle && (location.protocol === "https:" || /^(localhost|127\.0\.0\.1)$/.test(location.hostname));

/** The link to OpenRouter's page, and what is said beside it. `host`: the host it's for, by its name, and `id`, which tells two of one name apart; `who`: whoever is signed in here now (null: not known);
 *  `give`: the key, once it's there; `live`: the link is still shown. */
export function signInLink(o: { host?: string; id?: string; who(): string | null; give(key: string): void; live(): boolean }): { link: HTMLAnchorElement; says: HTMLElement } {
  const link = document.createElement("a"), says = document.createElement("p");
  link.className = "om-signin"; link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = "Sign in with OpenRouter";
  says.className = "om-note om-signin-says"; says.setAttribute("role", "status");
  const say = (words: string, bad = false) => { says.textContent = words; says.classList.toggle("om-err", bad); };
  let next: Mine | null = null;
  const whose = o.id ?? o.host ?? "";
  // (the address is there before the press: a page opened after waiting for something isn't the person's any more, and is blocked)
  const prepare = async () => {
    const m = { state: random(), verifier: random(), host: whose }, hash = b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(m.verifier))));
    const u = new URL(openRouterBase().replace(/\/api\/v1$/, "") + "/auth");
    for (const [k, v] of Object.entries({ callback_url: location.origin + CALLBACK, code_challenge: hash, code_challenge_method: "S256", key_label: o.host ? "Sagebrush, on a host" : "Sagebrush", limit: String(LIMIT), expiration: `${DAYS}-days`, state: m.state })) u.searchParams.set(k, v);
    next = { ...m, who: "", at: 0 }; link.href = u.href;
  };
  const press = (e: Event) => {
    const who = o.who(), m = next;
    if (who === null || !m) { e.preventDefault(); say(who === null ? "It isn't known yet who is signed in here. Check your connection, then try again." : "Try again in a moment."); return; }
    const now = Date.now(), open = read(localStorage, ASKED), asked: Record<string, number> = {};
    for (const [k, at] of Object.entries(open && typeof open === "object" ? open : {})) if (typeof at === "number" && now - at < OPEN_MS) asked[k] = at;
    asked[m.state] = now;
    try {
      sessionStorage.setItem(MINE, JSON.stringify({ ...m, who, at: now }));
      localStorage.setItem(ASKED, JSON.stringify(asked));
    } catch { e.preventDefault(); say("This browser's storage is full, so OpenRouter's answer couldn't be kept. Make a key there and paste it below.", true); return; }
    say("Waiting for OpenRouter, in the other tab. Come back here once you're done.");
    // (another press asks anew, with another verifier; this one's address goes with the press first)
    next = null; setTimeout(() => void prepare(), 0);
  };
  link.addEventListener("click", press); link.addEventListener("auxclick", (e) => { if (e.button === 1) press(e); });
  let busy = false;
  const look = async () => {
    if (!o.live()) { for (const e of EVENTS) removeEventListener(e, heard); return; }
    tidy(Date.now());
    const m = read(sessionStorage, MINE) as Mine | null, at = `${ANSWER}-${m?.state}`, a = m && read(localStorage, at) as { code?: unknown } | null;
    if (busy || !a || !m || m.host !== whose || typeof a.code !== "string") return;
    const who = o.who();
    // (not known yet: at the next look)
    if (who === null) return;
    drop(localStorage, at); drop(sessionStorage, MINE);
    if (who !== m.who) return say("Somebody else is signed in here now, so that key wasn't made.", true);
    busy = true; say("Getting your key from OpenRouter…");
    try {
      const r = await fetch(`${openRouterBase()}/auth/keys`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: a.code, code_verifier: m.verifier, code_challenge_method: "S256" }), credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", signal: AbortSignal.timeout(20_000) });
      const key = r.ok ? (await r.json())?.key : undefined;
      if (typeof key !== "string" || !/^[\x21-\x7e]{8,500}$/.test(key)) return say(r.status === 403 ? "OpenRouter says that sign-in is no longer good. Sign in again." : `OpenRouter gave no key (${r.status}). Try again, or paste a key.`, true);
      // (whoever pressed is here still, and the form is: else nobody gets it)
      if (o.who() !== m.who || !o.live()) return unused.say("OpenRouter made a key that wasn't used here; you can delete it there.");
      say(""); o.give(key);
    } catch { say("OpenRouter couldn't be reached for the key. Sign in again.", true); } finally { busy = false; }
  };
  const EVENTS = ["storage", "focus", "pageshow"], heard = () => void look();
  for (const e of EVENTS) addEventListener(e, heard);
  void prepare(); setTimeout(heard, 0);
  return { link, says };
}
