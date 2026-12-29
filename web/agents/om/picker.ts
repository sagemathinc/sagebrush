// "Open model…": the picker for a chat's open model (open-model.ts), in the agent chooser of a chat in this browser
// (the next UI, ?ui=next). Three ways, one tab each:
//   - OpenRouter: its live catalogue (public, no key), filterable by name, open weights and a permissive licence, each
//     model's context, prices and per-step cost, ordered "Best for agents" by default (model-rank.ts), and (open
//     weights) its Hugging Face card and licence; the person's key, kept only in this browser;
//   - This browser (WebLLM): the pinned models (webllm/models.json, permissively licensed weights only), each with its
//     download size, the GPU memory it needs and whether it likely fits this GPU; downloaded once, kept in this browser;
//   - Your endpoint: any OpenAI-compatible URL (Ollama, LM Studio, vLLM, llama.cpp's server), a model id, an optional key.
// Plain DOM; it resolves with the chosen model (no key in it), or null.
// Read top to bottom at a person's pace (William, Dec 20: "Imagine the human slowly ... reading the modal from top to
// bottom"): a title, one short line, the tabs, the key, the filter and its sort, the list; every longer explanation in
// one "Details" disclosure, closed. Keys are typed into a masked TEXT field (-webkit-text-security: Chrome, Safari,
// Firefox 114+), never a password field, so no browser offers to save or update a "password" after using it.
import { PERMISSIVE, STEP, stepCostAt, type KeyInfo } from "./core-backends";
import { allowAlways, allowedAlways, allowTraining, FULL, offered, onKept, take } from "./kept-for";
import { askedNow, keyLabel, keyLine, OPENROUTER_KEYS, type Asked, type KeyFacts } from "../../workspace/agent-chat/credit-help";
import { signedInHere, whoseNow } from "../../workspace/signed-in";
import { focusBack } from "../../workspace/focus-back";
import { leftWords, lineWarnings } from "./settings";
import { rankModels, signalSources, type Ranked } from "./model-rank";
import { fitOf, gpuInfo, theEngine, withEngine, WEBLLM_MODELS } from "./webllm/engine";
import { cacheState, items, totalBytes } from "./webllm/pins";
import { askCredit, catalogue, endpointBase, forgetKey, unbatch, keyFor, keyAllowed, keyInfoWords, keyRemembered, keySlot, KEY_MIN, loopbackOverride, NOT_A_KEY, notAKey, openRouterBase, setKey, shortName, thinkOf, UNKNOWN, type CatModel, type OpenModel, type Provider } from "./open-model";


function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string | null)[]): HTMLElementTagNameMap[K] { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids.filter((k): k is Node | string => k !== null)); return e; }
/** A field for a key or token: a masked TEXT field (never type=password: no browser's "save/update password?"), with
 *  every password manager told to leave it alone. */
function secretInput(cls: string, placeholder: string, value = ""): HTMLInputElement {
  const k = el("input", { type: "text", className: `${cls} om-masked`, placeholder, value, autocomplete: "off", spellcheck: false });
  k.setAttribute("autocapitalize", "off"); k.setAttribute("autocorrect", "off");
  k.setAttribute("data-1p-ignore", ""); k.setAttribute("data-lpignore", "true"); k.setAttribute("data-bwignore", ""); k.setAttribute("data-form-type", "other");
  return k;
}
/** The "Details" disclosure's body for a tab: its longer explanations, replaced when the tab is drawn. */
type Det = (...n: (Node | string)[]) => void;
const para = (text: string, cls = "") => el("p", { className: cls, textContent: text });
const per = (x: number) => (x === 0 ? "free" : `$${x < 0.1 ? x.toFixed(3) : x.toFixed(2)}`);
const LAST = "sb-open-model-last-tab";

let styled = false;
function style() {
  if (styled) return; styled = true;
  document.head.append(el("style", { textContent: `
  .om-dlg { position: fixed; inset: 0; background: rgba(0,0,0,.35); z-index: 2100; display: flex; align-items: center; justify-content: center; font: 14px system-ui, sans-serif; }
  .om-box { background: var(--card, #fff); color: var(--ink, #111); border-radius: 14px; box-shadow: 0 12px 40px #0004; width: min(720px, calc(100vw - 24px)); max-height: calc(100vh - 40px); display: flex; flex-direction: column; padding: 16px 18px 12px; box-sizing: border-box; }
  .om-box h2 { margin: 0 0 2px; font-size: 18px; }
  .om-box p.om-sub { margin: 0 0 10px; color: var(--muted, #666); font-size: 13px; }
  .om-tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line, #ddd); margin-bottom: 10px; }
  .om-tabs button { border: 0; background: none; padding: 7px 12px; font: inherit; cursor: pointer; border-bottom: 2px solid transparent; color: var(--muted, #666); }
  .om-tabs button[aria-selected=true] { color: var(--ink, #111); border-bottom-color: var(--accent2, #4a6b49); font-weight: 600; }
  .om-pane { display: flex; flex-direction: column; gap: 8px; min-height: 0; flex: 1 1 auto; overflow: auto; margin: 0 -3px; padding: 3px; }
  .om-pane > * { flex-shrink: 0; } .om-pane > .om-list { flex-shrink: 1; }
  /* (a low window, as a phone's with its keyboard up: no room for a list that scrolls by itself, so the whole box does, its buttons in sight) */
  @media (max-height: 560px) {
    .om-dlg .om-box { overflow: auto; padding-bottom: 0; } .om-dlg .om-pane { flex: none; overflow: visible; }
    .om-dlg .om-foot { position: sticky; bottom: 0; padding-bottom: 12px; background: var(--card, #fff); }
  }
  .om-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .om-row input[type=text], .om-row input[type=url] { flex: 1 1 220px; padding: 6px 8px; border: 1px solid var(--line, #ccc); border-radius: 8px; font: inherit; background: var(--bg, #fff); color: inherit; }
  .om-row label { display: inline-flex; gap: 5px; align-items: center; font-size: 13px; }
  .om-note { color: var(--muted, #666); font-size: 12px; margin: 0; }
  .om-dlg [hidden] { display: none !important; }
  .om-masked { -webkit-text-security: disc; }
  .om-key-saved, .om-key-confirm { font-size: 13px; color: var(--muted, #666); gap: 6px 8px; }
  .om-key-saved .om-key-state { margin-right: auto; }
  .om-row.om-key-before { flex-wrap: nowrap; margin-bottom: 8px; font-size: 13px; } .om-key-before > button { flex: none; }
  .om-host-keys { display: flex; flex-direction: column; gap: 6px; font-size: 13px; } .om-host-lines { display: flex; flex-direction: column; gap: 6px; max-height: 25vh; overflow-y: auto; }
  .om-host-key { display: flex; gap: 6px; align-items: baseline; } .om-host-key small { color: var(--muted, #666); }
  .om-host-acts { gap: 6px 12px; } .om-dlg a.om-manage { color: inherit; font-size: 13px; }
  .om-key-confirm > span { margin-right: auto; color: var(--ink, #111); }
  .om-small { padding: 3px 10px; border-radius: 7px; border: 1px solid var(--line, #ccc); background: var(--card, #fff); color: inherit; font: inherit; font-size: 12.5px; cursor: pointer; }
  .om-small.om-key-forget { border-color: light-dark(#b3412f, #e9826f); color: light-dark(#b3412f, #e88270); }
  .om-row select.om-sort { padding: 5px 6px; border: 1px solid var(--line, #ccc); border-radius: 8px; font: inherit; font-size: 13px; background: var(--card, #fff); color: inherit; }
  .om-filters { gap: 4px 14px; }
  .om-row.om-q-row { flex-wrap: nowrap; }
  .om-row.om-q-row input[type=text] { flex: 1 1 0; min-width: 0; }
  .om-row.om-q-row select { flex: none; }
  .om-details { margin-top: 8px; font-size: 12.5px; color: var(--muted, #666); }
  .om-details > summary { cursor: pointer; width: max-content; }
  .om-details[open] > summary { margin-bottom: 6px; }
  .om-details .om-details-body { display: flex; flex-direction: column; gap: 6px; max-height: 30vh; overflow: auto; }
  .om-details p { margin: 0; }
  .om-list { overflow: auto; border: 1px solid var(--line, #ddd); border-radius: 10px; min-height: 120px; max-height: 46vh; }
  .om-item { display: grid; grid-template-columns: 1fr auto; gap: 2px 10px; padding: 7px 10px; border-bottom: 1px solid var(--line, #eee); cursor: pointer; }
  .om-item:last-child { border-bottom: 0; }
  .om-item.om-older { padding-left: 26px; background: color-mix(in srgb, var(--side, #f4f6f8) 55%, transparent); }
  .om-more { display: block; width: 100%; text-align: left; border: 0; border-bottom: 1px solid var(--line, #eee); background: none; color: var(--muted, #666); font: inherit; font-size: 12px; padding: 3px 10px 3px 26px; cursor: pointer; }
  .om-more:hover { color: inherit; }
  .om-item:hover { background: var(--side, #f4f6f8); }
  .om-item[aria-selected=true] { background: color-mix(in srgb, var(--accent2, #4a6b49) 9%, transparent); }
  .om-item b { font-weight: 600; }
  .om-item .om-id { color: var(--muted, #666); font-size: 12px; font-family: ui-monospace, monospace; }
  .om-item .om-facts { grid-column: 1 / -1; font-size: 12px; color: var(--muted, #666); display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .om-badge { font-size: 11px; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--line, #ccc); color: var(--ink, #333); white-space: nowrap; }
  .om-badge.open { border-color: light-dark(#3a9d5d, #52a66c); color: light-dark(#23774a, #77b98f); }
  .om-badge.perm { background: light-dark(#e6f5ec, #1e2c24); border-color: light-dark(#3a9d5d, #52a66c); color: light-dark(#23774a, #77b98f); }
  .om-badge.lic { border-color: light-dark(#b08a2a, #a88736); color: light-dark(#86661a, #bca065); }
  .om-badge.fits { background: light-dark(#e6f5ec, #1e2c24); border-color: light-dark(#3a9d5d, #52a66c); color: light-dark(#23774a, #77b98f); }
  .om-badge.tight { background: light-dark(#fff6e0, #2c240f); border-color: light-dark(#c9a23a, #836611); color: light-dark(#86661a, #bca065); }
  .om-badge.unlikely, .om-badge.no { background: light-dark(#fdecec, #322424); border-color: light-dark(#c55, #da726f); color: light-dark(#a33, #f08780); }
  .om-foot { display: flex; gap: 8px; justify-content: flex-end; align-items: center; margin-top: 10px; }
  .om-foot .om-chosen { margin-right: auto; font-size: 13px; color: var(--muted, #666); }
  .om-foot .om-chosen { min-width: 0; overflow-wrap: anywhere; } @media (max-width: 520px) { .om-foot { flex-wrap: wrap; } .om-foot .om-chosen:not(:empty) { flex: 1 0 100%; } }
  .om-foot button { padding: 6px 14px; border-radius: 8px; border: 1px solid var(--line, #ccc); background: var(--card, #fff); color: inherit; font: inherit; cursor: pointer; }
  .om-foot button.primary { background: var(--accent2, #4a6b49); border-color: var(--accent2, #4a6b49); color: light-dark(#fff, #10140f); }
  .om-foot button:disabled { opacity: .5; cursor: default; }
  .om-err { color: light-dark(#a33, #f08780); font-size: 13px; }
  .om-keyinfo { color: var(--muted, #666); font-size: 12px; }
  .om-train { grid-column: 1 / -1; margin-top: 6px; padding: 6px 6px 6px 10px; border-left: 3px solid light-dark(#c9a23a, #836611); background: color-mix(in srgb, #c9a23a 9%, transparent); border-radius: 0 7px 7px 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; cursor: default; }
  .om-train-text { flex: 1 1 180px; font-size: 12.5px; color: var(--ink, #333); }
  .om-train-btns { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-left: auto; }
  .om-train-btns button { white-space: nowrap; }
  .om-train button { padding: 3px 10px; border-radius: 7px; border: 1px solid var(--line, #ccc); background: var(--card, #fff); color: inherit; font: inherit; font-size: 12.5px; cursor: pointer; }
  .om-train button.primary { background: var(--accent2, #4a6b49); color: light-dark(#fff, #10140f); border-color: var(--accent2, #4a6b49); }
  .om-train button.om-train-no { border: 0; background: none; padding: 2px 6px; font-size: 16px; line-height: 1; color: var(--muted, #666); }
  .om-keyinfo.om-warn, .om-warn { color: light-dark(#a3530f, #d99060); }
  .lp-opt.om-open-opt .lp-logo { color: #5b6656; display: inline-flex; align-items: center; justify-content: center; font-size: 26px; }
  .lp-opt.om-open-opt .om-on-pi { font-size: 12px; color: var(--muted, #666); margin-top: 2px; }
  ` }));
}

const usd = (x: number) => `$${x >= 100 ? x.toFixed(0) : x < 10 && x % 1 ? x.toFixed(2) : String(+x.toFixed(2))}`;
const dayOf = (s: string) => { const d = new Date(s); return Number.isFinite(d.getTime()) ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : s; };

// (licences, from each open model's Hugging Face card: kept in this browser a week)
const LIC_KEY = "sb-open-model-licences";
const lic: Record<string, { l: string | null; t: number }> = (() => { try { return JSON.parse(localStorage.getItem(LIC_KEY) ?? "{}"); } catch { return {}; } })();
const hfBase = () => loopbackOverride("sb-open-model-hf") ?? "https://huggingface.co";
async function licence(hf: string): Promise<string | null> {
  const c = lic[hf];
  if (c && Date.now() - c.t < 7 * 864e5) return c.l;
  const l = await fetch(`${hfBase()}/api/models/${hf.split("/").map(encodeURIComponent).join("/")}`, { credentials: "omit", referrerPolicy: "no-referrer" })
    .then((r) => (r.ok ? r.json() : null)).then((j) => (j ? String(j.cardData?.license ?? (j.tags ?? []).find((t: string) => t.startsWith("license:"))?.slice(8) ?? "") || null : null)).catch(() => null);
  lic[hf] = { l, t: Date.now() };
  try { localStorage.setItem(LIC_KEY, JSON.stringify(lic)); } catch {}
  return l;
}
const known = (m: CatModel) => (m.hf && m.hf in lic ? lic[m.hf].l : undefined);

let cat: CatModel[] | null = null, catFor = "";
/** Which asking of that list each answer is of (a late one never takes a newer one's place), and the models that went from it
 *  in this page. */
let catAsked = 0, catGot = 0;
const catGone = new Set<string>();
/** How long Use waits for the list being asked again (ms); after that, or where it can't be had, the known one counts. */
const LIST_MS = 8000;

/** A key a host has for OpenRouter's models: as it's shown, those that use it, what's known of its credit. `id`: one of them. */
export type HostKey = { id: string; key: string; models: string[]; info?: KeyFacts | null };
/** The host the picker is for. `has`: OpenRouter's models it has; `ask`: what's left on a key, asked now (undefined: no answer);
 *  `lends`: a new model there can use a key it has. `other`: it's for another key for the model it opens with. */
export type ToHost = { host: string; gone: AbortSignal; has?: string[]; keys?: HostKey[]; ask?: (id: string) => Promise<KeyFacts | null | undefined>; lends?: boolean; other?: boolean; /** those models' names there */ names?: Record<string, string>; /** the endpoints' models it has */ ends?: { base: string; model: string; name: string }[] };
type Picked = OpenModel & { _key?: string; _keyOf?: string; _allow?: "chat" | "model" };
/** A free model (its providers, OpenRouter's free ones, may store or train on prompts): shown on request, chosen with
 *  one inline yes (for this chat, or for this model always). */
const zeroPriced = (m: { inPerM: number; outPerM: number }) => m.inPerM === 0 && m.outPerM === 0;
const freeModel = (m: { id: string; inPerM?: number; outPerM?: number; name?: string }) => /:free$/.test(m.id) || (m.inPerM === 0 && m.outPerM === 0) || /\(free\)\s*$/i.test(m.name ?? "");
/** The one inline question, one short line (the row above already names the model; the advice in its tooltip): allow
 *  for this chat (the primary), or always for this model; × (or another row) picks another. */
function askTrain(at: HTMLElement, _name: string, done: (a: "chat" | "model" | null) => void, toHost?: string) {
  at.querySelector(".om-train")?.remove();
  const b = (cls: string, t: string, a: "chat" | "model" | null, title = "") => { const x = el("button", { type: "button", className: cls, textContent: t, title }); x.onclick = (e) => { e.stopPropagation(); box.remove(); done(a); }; return x; };
  const no = b("om-train-no", "×", null, "Not this one");
  no.setAttribute("aria-label", "Not this one");
  const box = el("div", { className: "om-train" },
    el("span", { className: "om-train-text", textContent: "Its providers may train on your prompts.", title: "Fine for public data, such as big tables of mathematical data." }),
    el("div", { className: "om-train-btns" }, ...(toHost ? [b("om-train-model primary", `Allow it on ${toHost}`, "model")] : [b("om-train-chat primary", "Allow for this chat", "chat"), b("om-train-model", "Always allow this model", "model")]), no));
  box.onclick = (e) => e.stopPropagation();
  at.append(box);
}
/** `other`: it's for another key of the model `now`, which this browser runs, and for nothing else.
 *  The picker: resolves with the model chosen (and its key kept as the person said), or null. `now`: the chat's model.
 *  `to`: one for a host of the person's, which calls it: the model comes with the key typed (`_key`), or which model's key there it uses (`_keyOf`), nothing of it is
 *  kept in this browser, and it closes if the host is forgotten (`gone`).
 *  The models IN this browser: only while this tab is open; the key stays here. `left`: it closes, nothing chosen.
 *  `writes`: whether the chat's model is writing an answer now, which another model ends. */
export function pickOpenModel(now?: OpenModel | null, to?: ToHost, left = to?.gone, other = false, writes?: () => boolean): Promise<(OpenModel & { _key?: string; _keyOf?: string }) | null> {
  if (to?.other) other = true;
  const toHost = to?.host;
  wanted = now?.think;
  style();
  return new Promise((done) => {
    const dlg = el("div", { className: "om-dlg" });
    dlg.setAttribute("role", "dialog"); dlg.setAttribute("aria-label", "Open model");
    // (closed: nothing holds on to it, or to a key typed in it; the keyboard is where it was before)
    const from = document.activeElement as HTMLElement | null, gone = () => close(null);
    // (all in it is of who was in as it opened, or was last while that isn't known: somebody else is now, and it closes.
    //  The same one, or the first ever: what's typed stays, and the key's row says what is theirs)
    let whose = whoseNow() ?? signedInHere(), row: Key | null = null;
    const still = () => { const now = whoseNow(); if (now === null || now === whose || whose === null) { whose = now ?? whose; return true; } gone(); return false; };
    const off = onKept(() => { if (still()) row?.refresh(); });
    dlg.addEventListener("click", (e) => { if (!still()) e.stopPropagation(); }, true);
    const close = (v: OpenModel | null) => { off(); left?.removeEventListener("abort", gone); dlg.remove(); if (to || v === null) for (const k of dlg.querySelectorAll<HTMLInputElement>(".om-key")) k.value = ""; focusBack(() => from, { preventScroll: true }); done(v); };
    left?.addEventListener("abort", gone, { once: true });
    const box = el("div", { className: "om-box" });
    const tabs: [Provider, string][] = other ? [[now!.provider, "OpenRouter"]] : [["openrouter", "OpenRouter"], ...(toHost ? [] : [["webllm", "This browser (WebLLM)"] as [Provider, string]]), ["endpoint", "Your endpoint"]];
    let tab: Provider = now?.provider ?? ((() => { try { return localStorage.getItem(LAST) as Provider | null; } catch { return null; } })() ?? "openrouter");
    if (!tabs.some(([k]) => k === tab)) tab = tabs[0][0];
    const tabBar = el("div", { className: "om-tabs", role: "tablist" });
    const pane = el("div", { className: "om-pane" });
    // (every longer explanation, closed: what it is and does first, then the tab's own)
    const detBody = el("div", { className: "om-details-body" });
    const details = el("details", { className: "om-details" }, el("summary", { textContent: "Details" }), detBody);
    const about = toHost ? `${toHost} runs it, with or without this page open. It reads and changes files in its chat's folder there; what more it may do is yours to say, in the chat's settings.` : "It runs in this tab, and only while this tab is open: no sensors, nothing on its own. A model that calls tools reads and changes your files by address (in this browser; elsewhere only if you allow it in its settings), runs Python in this browser, and on OpenRouter can search the web.";
    const det: Det = (...n) => detBody.append(...n.map((x) => (typeof x === "string" ? para(x) : x)));
    const chosenLine = el("span", { className: "om-chosen" });
    const use = el("button", { type: "button", className: "primary om-use", textContent: other ? "Use this key" : toHost ? `Add it to ${toHost}` : "Use this model", disabled: true });
    const cancel = el("button", { type: "button", textContent: "Cancel" });
    cancel.onclick = () => close(null);
    let pick: (() => Picked | null) | null = null;
    const setPick = (f: (() => Picked | null) | null, words = "") => { pick = f; use.disabled = !f; chosenLine.textContent = words; };
    const ends = el("p", { className: "om-note om-ends", textContent: "An answer is being written. Another model ends it; the same one doesn't.", hidden: !writes?.() });
    ends.style.marginBottom = "8px";
    // (Use gives the model of the tab shown, as it is now: never one an earlier tab's late callback chose)
    use.onclick = () => { const m = pick?.(); if (m && m.provider === tab) close(m); };
    // (each tab's pane, drawn afresh, with its own pick setter, dead once another tab is drawn: what one that's no
    //  longer shown finishes later (OpenRouter's catalogue, choosing the chat's model in it; the GPU's probe) never sets
    //  the choice, nor presses Use)
    let drawn = 0;
    const where = el("p", { className: "om-sub", textContent: toHost ? `${toHost} runs it. Your key goes there and stays there.` : "" });
    const draw = () => {
      if (!toHost && !other) try { localStorage.setItem(LAST, tab); } catch {}
      tabBar.replaceChildren(...tabs.map(([k, label]) => { const b = el("button", { type: "button", textContent: label }); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(k === tab)); b.dataset.tab = k; b.onclick = () => { tab = k; draw(); }; return b; }));
      const mine = ++drawn, live = () => mine === drawn && dlg.isConnected;
      setPick(null);
      const sp = (f: (() => Picked | null) | null, w?: string) => { if (live()) setPick(f, w); };
      detBody.replaceChildren(para(about, "om-about"));
      const go = () => { if (live()) use.click(); };
      if (!toHost) where.textContent = tab === "openrouter" ? "The model runs at OpenRouter. Your key is kept in this browser and sent only there." : tab === "webllm" ? "The model runs on this computer, in this browser." : "The model runs at your endpoint. Your key is kept in this browser and sent only there.";
      row = other && (!to || tab === "endpoint") ? drawKey(pane, now!, sp, toHost) : tab === "openrouter" ? drawOpenRouter(pane, now, sp, go, det, to) : tab === "endpoint" ? drawEndpoint(pane, now, sp, det, toHost, to?.ends) : null;
      if (tab === "webllm") drawWebLLM(pane, now, sp, det);
      box.scrollTop = pane.scrollTop = 0; // (another tab begins at its top)
    };
    box.append(el("h2", { textContent: other ? `Another key for ${now?.name || now?.model}${to ? ` on ${toHost}` : ""}` : toHost ? `Open model on ${toHost}` : "Open model in this browser" }),
      where,
      ...(tabs.length > 1 ? [tabBar] : []), ends, pane, details, el("div", { className: "om-foot" }, chosenLine, cancel, use));
    dlg.append(box);
    dlg.onpointerdown = (e) => { if (e.target === dlg) close(null); };
    dlg.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(null); } });
    document.body.append(dlg);
    draw();
  });
}

/** The person's Remember, per key slot, as they last set it in this tab (a slot with a key: where that key is kept). */
const remChoice = new Map<string, boolean>();
const rememberFor = (slot: string) => (keyFor(slot) ? keyRemembered(slot) : remChoice.get(slot) ?? true);
/** The key row. With a key kept in this browser: ONE quiet line, "Key saved in this browser · $1.97 left of $2 · expires
 *  Dec 20" (its warnings amber), with Replace (the field back, with Remember, focused) and Clear (a one-line "Forget
 *  this key?", then gone); the key itself never put back in the page (William, Dec 20: "Once the key is entered ... the
 *  input box for the key can go away"). Without one: a masked field (secretInput) and Remember. On a host's form: the
 *  field alone (its key goes there). `note`: where the key goes, for Details.
 *  A key belongs to one slot (an endpoint's base): the row is of the slot shown (setSlot, as the URL changes), a key
 *  typed for one slot is cleared when another is shown, Remember starts as the person left it for that slot, and only
 *  that slot is ever written; an empty field forgets nothing (Clear does). */
type Key = ReturnType<typeof keyRow>;
const manage = () => el("a", { href: OPENROUTER_KEYS, target: "_blank", rel: "noopener noreferrer", className: "om-manage", textContent: "Manage on OpenRouter" });
/** The keys a host has for OpenRouter, in place of the empty field: each in one line, with what's left on it asked for now.
 *  The field comes for another one; a host whose keys a new model can't use needs it again, which is said. */
function hostKeys(to: ToHost, keys: HostKey[], key: Key) {
  let use = to.other || !to.lends ? null : keys[0].id, last = keys[0].id;
  const many = keys.length > 1, group = `om-host-key-${Math.random().toString(36).slice(2)}`;
  const lines = keys.map((k) => {
    const words = el("span"), radio = many && to.lends && !to.other ? el("input", { type: "radio", name: group, checked: k.id === use }) : null;
    const say = (i: KeyFacts | null | undefined, asked?: Asked) => { words.textContent = keyLine(k.key, to.host, i, asked); };
    if (radio) radio.onchange = () => { use = last = k.id; };
    if (to.ask) { say(k.info, { is: "asking" }); void to.ask(k.id).then((i) => say(i ?? k.info, askedNow(k.info, i)), () => say(k.info, { is: "failed" })); } else say(k.info);
    return el("label", { className: "om-host-key" }, radio, el("span", {}, words, many ? el("small", { textContent: ` for ${k.models.join(", ")}` }) : null));
  });
  const other = el("button", { type: "button", className: "om-small om-other-key", hidden: !to.lends || !!to.other });
  const draw = () => {
    key.row.hidden = use !== null;
    other.textContent = use === null ? "Use the one that's there" : "Use another key";
    for (const r of row.querySelectorAll<HTMLInputElement>("input")) { r.disabled = use === null; r.checked = !r.disabled && lines.indexOf(r.closest("label")!) === keys.findIndex((k) => k.id === use); }
  };
  other.onclick = () => { use = use === null ? last : null; key.input.value = ""; draw(); if (use === null) key.input.focus(); };
  const row = el("div", { className: "om-host-keys" }, el("div", { className: "om-host-lines" }, ...lines), el("div", { className: "om-row om-host-acts" }, manage(), other),
    to.lends || to.other ? null : el("p", { className: "om-note om-key-again", textContent: `To add another model, ${to.host} needs the key again, or a new one.` }));
  draw();
  return { row, /** the model whose key there is used; null: the one typed */ using: () => use };
}
function keyRow(slot0: string, label: string, where: string, optional = false, toHost?: string, info = false) {
  let slot = slot0;
  let stored = toHost ? "" : keyFor(slot);
  const k = secretInput("om-key", optional ? "Key (optional)" : label);
  k.setAttribute("aria-label", label);
  const rem = el("input", { type: "checkbox", checked: rememberFor(slot) });
  rem.onchange = () => { if (slot) remChoice.set(slot, rem.checked); };
  const remL = el("label", { title: "Remember the key in this browser" }, rem, "Remember");
  // (the slot the key in the field was typed for: "" while no endpoint was named, bound then to the first one named)
  let typedFor: string | null = null;
  k.addEventListener("input", () => { typedFor = k.value.trim() ? slot : null; });
  const inputRow = toHost ? el("div", { className: "om-row om-key-row" }, k) : el("div", { className: "om-row om-key-row" }, k, remL);
  const state = el("span", { className: "om-key-state" });
  const replace = el("button", { type: "button", className: "om-key-replace om-small", textContent: "Replace" });
  const clear = el("button", { type: "button", className: "om-key-clear om-small", textContent: "Clear" });
  const savedRow = el("div", { className: "om-row om-key-saved" }, state, info ? manage() : null, replace, clear);
  // (a key too short to be one: said under the field, and the model not chosen)
  const bad = el("p", { className: "om-err om-key-bad", hidden: true });
  k.addEventListener("input", () => { bad.hidden = true; });
  // (one that doesn't say whose it is, or typed signed out: kept-for.ts offered)
  const useIt = el("button", { type: "button", className: "om-key-take om-small", textContent: "Use it" });
  const before = el("div", { className: "om-row om-key-before" }, el("span", { textContent: "This browser has a key from before. Is it yours?" }), useIt);
  const say = (words: string) => { bad.textContent = words; bad.hidden = false; };
  useIt.onclick = () => {
    const typed = k.value;
    bad.hidden = true; k.value = "";
    if (!take({ keys: [slot] })) { k.value = typed; return say(FULL); }
    typedFor = null; (saved ? clear : k).focus();
  };
  const block = el("div", { className: "om-key-block" }, savedRow, before, inputRow, bad);
  let saved = !!stored;
  const listeners: (() => void)[] = [];
  const show = () => { savedRow.hidden = !saved || !!block.querySelector(".om-key-confirm"); inputRow.hidden = saved; before.hidden = saved || !!toHost || !offered().keys.includes(slot); for (const f of listeners) f(); };
  // (the line: kept where, and (OpenRouter) its limit, what's left and its expiry, asked of OpenRouter; warnings amber)
  const paint = (i: KeyInfo | null | undefined) => {
    const head = keyRemembered(slot) ? "Key saved in this browser" : "Key kept until this tab closes";
    const parts = [head, ...(keyLabel(i) ? [keyLabel(i)] : [])];
    if (i && i.limit !== null) parts.push(`${leftWords(i).replace(/ left$/, "")} left of ${usd(i.limit)}`);
    if (i?.expires) parts.push(`expires ${dayOf(i.expires)}`);
    const warns = i ? [...(i.limit === null ? ["no credit limit"] : []), ...lineWarnings({ keyInfo: i })] : [];
    state.replaceChildren(parts.join(" · "), ...warns.map((w) => el("span", { className: "om-warn om-key-warn", textContent: ` · ${w}` })));
  };
  const said = () => { const key = stored; paint(undefined); if (info) askCredit(key, (i) => { if (saved && stored === key) paint(i); }); };
  if (saved) said();
  /** what whoever is here has now, or has no longer (a key being typed stays) */
  const refresh = () => {
    const now = toHost || !slot ? "" : keyFor(slot);
    if (whoseNow() !== null && bad.textContent === UNKNOWN) bad.hidden = true;
    if (now !== stored) { stored = now; saved = !!now && !k.value.trim(); if (saved) said(); }
    show();
  };
  const anew = () => { saved = false; k.value = ""; typedFor = null; show(); k.focus(); };
  replace.onclick = anew;
  clear.onclick = () => {
    // (the key asked about is the slot's shown now: Forget it forgets that one, even if the URL names another meanwhile)
    const of = slot;
    const yes = el("button", { type: "button", className: "om-key-forget om-small", textContent: "Forget it" });
    const no = el("button", { type: "button", className: "om-small", textContent: "Cancel" });
    const ask = el("div", { className: "om-row om-key-confirm" }, el("span", { textContent: "Forget this key in this browser?" }), yes, no);
    savedRow.hidden = true; block.prepend(ask);
    no.onclick = () => { ask.remove(); show(); clear.focus(); };
    yes.onclick = () => {
      ask.remove(); if (!forgetKey(of)) say(UNKNOWN);
      if (slot === of) { stored = ""; saved = false; k.value = ""; typedFor = null; rem.checked = rememberFor(slot); }
      show(); (saved ? clear : k).focus();
    };
    no.focus();
  };
  show();
  const note = el("p", { className: "om-key-where", textContent: toHost ? `Your key goes to ${toHost} over this page's encrypted connection and is kept there (a file only ${toHost}'s user reads): never shown back, never in a chat, never given to the agent's tools. ${toHost} sends it only to ${where}.` : `Your key stays in this browser: it goes only to ${where}, never into a chat, never to your hosts.` });
  return {
    row: block, note, input: k, anew,
    /** the key a model chosen now uses: the one typed, else the one kept (only while it's shown as kept) */
    value: () => k.value.trim() || (saved ? stored : ""),
    /** whether the key typed (if any) can be one: else NOT_A_KEY said under the field, and it focused */
    ok: () => {
      const v = k.value.trim(), unknown = !toHost && whoseNow() === null && (!!v || !optional);
      if (!unknown && (!v || keyAllowed(slot, v))) { bad.hidden = true; return true; }
      say(unknown ? UNKNOWN : notAKey(v)); k.focus(); return false;
    },
    refresh,
    /** kept as the person said, for this row's slot only (`s`, the slot of the model chosen, must be it): a key typed
     *  replaces what was kept there; an empty field changes nothing. False: there was no room to remember it, which the
     *  row says, and that it's kept in this tab */
    keep: (s = slot): boolean => {
      const v = k.value.trim(), remember = rem.checked && v.length >= KEY_MIN;
      if (toHost || saved || s !== slot || !slot || !keyAllowed(slot, v)) return true;
      setKey(slot, v, remember);
      if (!remember || keyRemembered(slot)) return true;
      stored = v; saved = true; k.value = ""; typedFor = null; said(); show(); say("This browser's storage is full, so the key is kept until this tab closes.");
      return false;
    },
    /** the slot shown now (an endpoint's URL changed): a key typed for another slot cleared; this slot's kept key
     *  shown as kept (never put in the field); Remember as the person left it for this slot */
    setSlot: (s: string) => {
      if (s === slot) return;
      // (a key typed before any endpoint was named stays, with its Remember, until the URL settles (bind); a key typed
      //  for another endpoint is cleared)
      const typed = !!k.value.trim(), unbound = typed && typedFor === "";
      slot = s;
      if (typed && !unbound) { k.value = ""; typedFor = null; }
      stored = toHost || !s ? "" : keyFor(s);
      saved = !!stored && !unbound;
      if (!unbound) rem.checked = rememberFor(s);
      if (saved) paint(undefined);
      show();
    },
    /** the URL settled (its field left): a key typed before it was named is now that endpoint's */
    bind: () => { if (typedFor === "" && slot) typedFor = slot; },
    slot: () => slot,
    saved: () => saved,
    onShow: (f: () => void) => listeners.push(f),
  };
}


// (the sorts, in the Sort menu's order: "Cheapest" is an agent step's estimated cost, its thinking counted (core-backends.ts STEP);
//  "Newest", the catalogue's created; "Largest context"; ties by name. Another order (e.g. a ranking for agents) is one
//  more entry here, put first: the menu and the list read only SORTS and sortBy.)
const SORT = "sb-open-model-sort", DEFAULT_SORT = "best";
//  (how much it thinks is the chat's: a model chosen for it keeps that)
let wanted: string | undefined;
const levelNow = (m: { caps?: CatModel["caps"] }) => thinkOf({ caps: m.caps, think: wanted });
export const stepCost = (m: Pick<CatModel, "inPerM" | "outPerM"> & { caps?: CatModel["caps"] }) => stepCostAt(m, levelNow(m));
const stepOf = (m: { caps?: CatModel["caps"] }) => { const n = STEP.think[levelNow(m) ?? ""] ?? 0; return `${STEP.in / 1000}k in + ${STEP.out / 1000}k out${n ? ` + about ${n / 1000}k of thinking` : ""}`; };
export const stepWords = (x: number) => (x <= 0 ? "free" : x < 0.00001 ? "<$0.00001" : `$${x >= 0.01 ? x.toFixed(3).replace(/0+$/, "").replace(/\.$/, "") : Number(x.toPrecision(2))}`);
const byKey = (key: (m: CatModel) => number) => (ms: CatModel[]) => [...ms].sort((a, b) => key(a) - key(b) || a.name.localeCompare(b.name));
/** "Best for agents" (model-rank.ts): each current line's newest version first, by agent quality for the price; its
 *  older versions and variants (":tee", "~…-latest") in `more`, under it; what the order can't rank (no tool calling,
 *  retired) after all of them, each with why. The models given are already filtered; `query` only orders them. */
export type BestRow = { m: CatModel; why: string; more: { m: CatModel; why: string }[] };
export function bestRows(ms: CatModel[], query = ""): BestRow[] {
  const by = new Map(ms.map((m) => [m.id, m]));
  const r = rankModels(ms.map((m) => m.raw ?? { id: m.id, name: m.name, context_length: m.context, pricing: { prompt: m.inPerM / 1e6, completion: m.outPerM / 1e6 }, supported_parameters: m.tools ? ["tools"] : [] }), query);
  // (its cost a step in the row's own words (as the row and Cheapest say), never a second
  //  estimate beside it)
  const stepSaid = (m: CatModel | undefined) => { if (!m) return null; const c = stepCost(m); return Number.isFinite(c) ? (c > 0 ? `≈${stepWords(c)} a step` : "free") : null; };
  // (and how many times it the newest version costs, of the same)
  const times = (e: Ranked, m?: CatModel) => { const n = m && by.get(e.newerVersion ?? ""), x = n ? stepCost(n) / stepCost(m!) : NaN; return Number.isFinite(x) ? `, ${x >= 10 ? Math.round(x) : Number(x.toFixed(1))}× the price` : null; };
  const why = (e: Ranked, m?: CatModel) => { const s = stepSaid(m), x = times(e, m); const reason = (s ? e.reason.replace(/≈\S+ a step/, s) : e.reason).replace(/, \d+× the price/, (was) => x ?? was); return `${reason}${e.basis !== "rated" && !/estimat/i.test(e.reason) ? " (quality estimated from related versions)" : ""}`; };
  const seen = new Set<string>(), out: BestRow[] = [];
  for (const e of r.entries) {
    const m = by.get(e.id);
    if (!m || seen.has(e.id)) continue;
    seen.add(e.id);
    const more: BestRow["more"] = [];
    const variants = (r: Ranked, of: string) => { for (const v of r.variants) { const x = by.get(v.id); if (x && !seen.has(v.id)) { seen.add(v.id); more.push({ m: x, why: `${v.kind === "tee" ? "the same model on a provider with a trusted execution environment" : v.kind === "latest" ? "an alias for the newest version" : "the free variant"} (${of})` }); } } };
    variants(e, shortName(m.name, m.id));
    for (const o of e.older) {
      const x = by.get(o.id);
      if (x && !seen.has(o.id)) { seen.add(o.id); more.push({ m: x, why: `an older version of ${shortName(m.name, m.id)} · ${why(o, x)}` }); }
      variants(o, x ? shortName(x.name, x.id) : o.id);
    }
    out.push({ m, why: why(e, m), more });
  }
  const dropped = new Map(r.dropped.map((d) => [d.id, d.why]));
  for (const m of byKey(stepCost)(ms)) if (!seen.has(m.id)) out.push({ m, why: `not ranked for agents: ${dropped.get(m.id) ?? "no evidence"}`, more: [] });
  return out;
}
export const SORTS: { v: string; label: string; order: (ms: CatModel[], query?: string) => CatModel[] }[] = [
  { v: "best", label: "Best for agents", order: (ms, query) => bestRows(ms, query).flatMap((r) => [r.m, ...r.more.map((x) => x.m)]) },
  { v: "cheap", label: "Cheapest", order: byKey(stepCost) },
  { v: "new", label: "Newest", order: byKey((m) => -(m.created ?? 0)) },
  { v: "ctx", label: "Largest context", order: byKey((m) => -m.context) },
];
/** The models in the order `by` (a SORTS entry's v; an unknown one: the default). */
export function sortBy(ms: CatModel[], by: string, query = ""): CatModel[] {
  return (SORTS.find((x) => x.v === by) ?? SORTS.find((x) => x.v === DEFAULT_SORT)!).order(ms, query);
}
(globalThis as any).__sbOmSort = { stepCost, stepWords, sortBy, bestRows };

/** Another key for the model this browser's chat has, or an endpoint's on a host (`toHost`): its field alone. The one there is stays till then. */
function drawKey(pane: HTMLElement, now: OpenModel, setPick: (f: (() => Picked | null) | null, w?: string) => void, toHost?: string) {
  const or = now.provider === "openrouter", slot = keySlot(now), key = keyRow(slot, or ? "Your OpenRouter key" : "Key", or ? "OpenRouter (openrouter.ai)" : "that endpoint", false, toHost, or);
  key.anew();
  pane.replaceChildren(key.row, el("p", { className: "om-note", textContent: toHost ? `Every chat on ${toHost} with this model goes on with the new one.` : "Every chat in this browser that uses this key goes on with the new one." }));
  setPick(() => { if (!key.ok()) return null; if (!key.value()) { key.input.focus(); key.input.placeholder = "Enter the other key first"; return null; } return key.keep(slot) ? { ...now, ...(toHost ? { _key: key.value() } : {}) } : null; });
  setTimeout(() => key.input.focus(), 0);
  return key;
}

function drawOpenRouter(pane: HTMLElement, now: OpenModel | null | undefined, setPick: (f: (() => Picked | null) | null, w?: string) => void, go: () => void, det: Det, to?: ToHost) {
  const toHost = to?.host;
  const key = keyRow("openrouter", "Your OpenRouter key", "OpenRouter (openrouter.ai)", false, toHost, true);
  const there = to?.keys?.length ? hostKeys(to, to.keys, key) : null;
  // (a key just for this: OpenRouter's own limits (a credit limit, a reset, an expiry) are what it's worth)
  const mk = el("p", { className: "om-key-advice" }, el("a", { href: "https://openrouter.ai/settings/keys", target: "_blank", rel: "noopener noreferrer", textContent: "Make a key" }), toHost ? ` just for ${toHost}, with a credit limit (e.g. $5) and an expiry. Any agent on ${toHost} can read it, so the limit is what it's worth.` : " just for this browser, with a credit limit (e.g. $5) and an expiry. Pages of this site in this browser could read it, so the limit is what it's worth.");
  // (in this browser: its limit, asked of OpenRouter with it as it's typed; on a host, the host asks once it has it)
  const kinfo = el("p", { className: "om-note om-keyinfo" });
  // (no key yet: where to make one, in a few words (the advice in Details))
  const noKey = () => { if (whoseNow() === null) return; kinfo.classList.remove("om-warn"); kinfo.replaceChildren(...(toHost || offered().keys.includes("openrouter") ? [] : ["No key yet: ", el("a", { href: "https://openrouter.ai/settings/keys", target: "_blank", rel: "noopener noreferrer", className: "om-make-key", textContent: "Make a key" }), " (with a credit limit)."])); };
  let kt = 0;
  const askInfo = () => { clearTimeout(kt); kinfo.hidden = key.saved(); if (toHost || key.saved()) return; kt = window.setTimeout(() => { const k = key.input.value.trim(); if (!k) { noKey(); return; }
    // (one that can't be a key is told, and sent nowhere)
    if (!keyAllowed("openrouter", k)) { const w = notAKey(k); kinfo.textContent = w === NOT_A_KEY ? "" : w; kinfo.classList.add("om-warn"); return; }
    askCredit(k, (i) => { if (key.input.value.trim() !== k) return; const w = keyInfoWords(i); kinfo.textContent = w.text; kinfo.classList.toggle("om-warn", w.warn); }); }, 400); };
  key.input.addEventListener("input", askInfo); key.onShow(askInfo); askInfo();
  const q = el("input", { type: "text", placeholder: "Filter: a name or id (qwen, llama, 3b…)", spellcheck: false });
  q.setAttribute("aria-label", "Filter models");
  const openOnly = el("input", { type: "checkbox", checked: true }), perm = el("input", { type: "checkbox" });
  // (the three filters, each one narrowing the list (AND): open weights only, a permissive licence only, free only. Free
  //  models (both prices 0: OpenRouter's ":free" variants and any zero-priced entry) are rate-limited and their
  //  providers may train on the prompts: hidden unless "Free only" is ticked, which shows them alone, with that said)
  const freeOnly = el("input", { type: "checkbox", className: "om-free-only", title: "Only free models: rate-limited, and their providers may train on your prompts" });
  freeOnly.onchange = () => fill();
  const freeNote = el("p", { className: "om-note om-warn om-free-note", textContent: "Free models are rate-limited, and their providers may train on your prompts.", hidden: true });
  const count = el("p", { className: "om-note", textContent: "Loading OpenRouter's list…" });
  const list = el("div", { className: "om-list", role: "listbox" });
  list.setAttribute("aria-label", "OpenRouter's models");
  let sel: CatModel | null = null;
  // (the list is being asked again: Use waits for it, and then goes on by itself; `later`: what else the line under it says)
  let pending = false, waits = false, later = "";
  // (a free model's question, open: asked again in its row each time the list is drawn (a licence that lands redraws it))
  let asking: { m: CatModel; answer: (a: "chat" | "model" | null) => void } | null = null;
  const openGroups = new Set<string>();
  const privNote = el("p", { className: "om-privacy-note", textContent: "Sagebrush asks OpenRouter for providers that don't store or train on your prompts (data_collection: deny); a model none of whose providers promise that says so in its chat. OpenRouter's catalogue doesn't list providers' data policies, so every model is listed." });
  // (the order, said and chosen: cheapest per agent step (10k tokens in, 1k out), newest, or the largest context;
  //  remembered in this browser)
  const sort = el("select", { className: "om-sort" });
  sort.setAttribute("aria-label", "Sort");
  for (const x of SORTS) sort.append(new Option(x.label, x.v));
  sort.value = (() => { try { const v = localStorage.getItem(SORT); return v && SORTS.some((x) => x.v === v) ? v : DEFAULT_SORT; } catch { return DEFAULT_SORT; } })();
  sort.onchange = () => { try { localStorage.setItem(SORT, sort.value); } catch {} fill(); };
  const catWords = el("p", { className: "om-cat-words" });
  pane.replaceChildren(...(there ? [there.row] : []), key.row, kinfo,
    el("div", { className: "om-row om-q-row" }, q, sort),
    el("div", { className: "om-row om-filters" }, el("label", {}, openOnly, "Open weights"), el("label", {}, perm, "Permissive licence"), el("label", { className: "om-free-only-row" }, freeOnly, "Free only")),
    freeNote, el("p", { className: "om-note", textContent: "A step is one thing the agent does, such as reading a file or running a cell. Its price is an estimate." }), count, list);
  det(key.note, mk, privNote,
    para("Free models (OpenRouter's free variants, both prices 0) are rate-limited, and their providers may store or train on your prompts: they're hidden unless you tick Free only, and choosing one asks you first. Fine for public data, such as big tables of mathematical data."),
    para(`Cheapest sorts by an agent step's estimated cost: ${STEP.in / 1000}k tokens in, ${STEP.out / 1000}k out and what it's likely to think, at the model's prices.`),
    para(`Best for agents puts each model's newest version first, by how well it does as an agent (Agent Arena's votes on coding-agent sessions) for its cost per step; a model with no rating of its own is estimated from related versions, and its tooltip says so. Hover a model for why it's where it is. ${signalSources().lines.join(" ")}`),
    catWords);
  const choose = (m: CatModel) => {
    asking = null; waits = false;
    // (Free only: a model not priced at nothing (a paid one, or one whose prices aren't known yet) is never chosen)
    if (freeOnly.checked && !zeroPriced(m)) { sel = null; setPick(null); for (const x of list.querySelectorAll<HTMLElement>(".om-item")) x.setAttribute("aria-selected", "false"); return; }
    sel = m;
    for (const x of list.querySelectorAll<HTMLElement>(".om-item")) x.setAttribute("aria-selected", String(x.dataset.id === m.id));
    const has = !!to?.has?.includes(m.id), as = to?.names?.[m.id];
    const pickWith = (allow: "chat" | "model" | null) => {
      const words = `${shortName(m.name, m.id)} on OpenRouter${allow ? ` · free · may train (allowed ${toHost ? `on ${toHost}` : allow === "model" ? "for this model, always" : "for this chat"})` : ""}${has ? `. ${toHost} has it already${as && as !== shortName(m.name, m.id) ? `, as ${as}` : ""}. Another key here is for every chat there that uses it` : ""}${later}`;
      const give = (): Picked | null => {
      if (!key.ok()) return null;
      // (one that host has already keeps its key; a new one uses one that's there, or the one typed)
      const lent = there?.using() ?? null, keeps = !!to && !to.lends && !!to.has?.includes(m.id);
      if (!key.value() && !lent && !keeps) { key.input.focus(); key.input.placeholder = "Enter your OpenRouter key first"; return null; }
      // (Free only: a model that isn't priced at nothing is never given (its prices unknown, or not free))
      if (freeOnly.checked && !zeroPriced(m)) return null;
      if (pending) { waits = true; setPick(give, "Asking OpenRouter whether it still has it…"); return null; }
      if (!key.keep()) return null;
      const leave: Pick<Picked, "model" | "allowCollection" | "allowBy"> = { model: m.id, ...(allow ? { allowCollection: true } : {}) };
      // (always: no room to keep that, and it's for this chat)
      if (allow && !toHost && !(allow === "model" && allowAlways(m.id))) allowTraining(leave, true);
      return { provider: "openrouter", model: m.id, name: shortName(m.name, m.id), caps: m.caps, ...(m.price ? { price: m.price } : {}), tools: m.tools, open: m.open, ...(m.inPerM === 0 && m.outPerM === 0 ? { free: true } : {}), ...(m.hf ? { hf: m.hf, licence: known(m) ?? null } : {}), ...(!toHost ? {} : lent ? { _keyOf: lent } : key.value() ? { _key: key.value() } : {}), ...leave, ...(allow ? { _allow: allow } : {}) };
      };
      setPick(give, words);
    };
    // (a free model: once, inline, whether its providers may store or train on the prompts; never for one allowed always)
    if (freeModel(m) && !(!toHost && allowedAlways().includes(m.id))) {
      setPick(null);
      const row = list.querySelector<HTMLElement>(`.om-item[data-id="${CSS.escape(m.id)}"]`) ?? list;
      const answer = (a: "chat" | "model" | null) => { asking = null; if (a) { pickWith(a); go(); } else { sel = null; for (const x of list.querySelectorAll<HTMLElement>(".om-item")) x.setAttribute("aria-selected", "false"); } };
      asking = { m, answer };
      askTrain(row, shortName(m.name, m.id), answer, toHost);
    } else pickWith(freeModel(m) ? "model" : null);
    if (m.open && m.hf && !(m.hf in lic)) void licence(m.hf).then(() => fill());
  };
  const item = (m: CatModel, why?: string, older?: boolean) => {
    const l = known(m);
    const free = m.inPerM === 0 && m.outPerM === 0;
    const cost = el("span", { className: "om-step", textContent: free ? "" : `≈${stepWords(stepCost(m))} a step`, title: `${per(m.inPerM)} in, ${per(m.outPerM)} out per million tokens${m.perPicture ? `, and ${stepWords(m.perPicture)} a picture` : ""}; a step ≈ ${stepOf(m)}` });
    const facts = el("div", { className: "om-facts" },
      free ? el("span", { className: "om-badge", textContent: "free (rate-limited)", title: "Free on OpenRouter: rate-limited. Sagebrush asks for providers that don't store or train on your prompts; if none of this model's do, the chat says so." }) : null,
      `${Math.round(m.context / 1000)}k context${free ? "" : " · "}`, free ? null : cost,
      m.caps.sees && !toHost ? el("span", { className: "om-badge", textContent: "sees pictures", title: `It is sent the pictures in your messages and the plots it makes${free ? "" : m.perPicture ? `: ${stepWords(m.perPicture)} each, beside their tokens` : ": paid as input tokens"}` }) : null,
      m.caps.json === "json_schema" ? el("span", { className: "om-badge", textContent: "schema", title: "Its turns are held to the step schema (structured outputs)" }) : null,
      m.open ? el("span", { className: "om-badge open", textContent: "open weights", title: m.hf ? `Hugging Face: ${m.hf}` : "open weights" }) : null,
      l ? el("span", { className: `om-badge ${PERMISSIVE.test(l) ? "perm" : "lic"}`, textContent: l, title: PERMISSIVE.test(l) ? "A permissive licence" : "Check its terms before training on its outputs" }) : null);
    const d = el("div", { className: `om-item${older ? " om-older" : ""}`, role: "option" }, el("b", { textContent: shortName(m.name, m.id) }), el("span", { className: "om-id", textContent: m.id }), facts);
    d.dataset.id = m.id;
    if (why) d.title = why;
    d.setAttribute("aria-selected", String(sel?.id === m.id));
    d.onclick = () => choose(m);
    d.ondblclick = () => { choose(m); go(); };
    return d;
  };
  const fill = () => {
    if (!cat) return;
    const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const shown = cat.filter((m) => (freeOnly.checked ? zeroPriced(m) : !freeModel(m)) && (!openOnly.checked || m.open) && (!perm.checked || (m.open && PERMISSIVE.test(known(m) ?? ""))) && words.every((w) => `${m.id} ${m.name}`.toLowerCase().includes(w)));
    // (the chosen model hidden by a filter (Free only, a name): no longer chosen, Use off; one typed by hand, not in
    //  the list, stays)
    if (sel && cat.some((x) => x.id === sel!.id) && !shown.some((x) => x.id === sel!.id)) { sel = null; asking = null; setPick(null); }
    const ms = sortBy(shown, sort.value, q.value.trim());
    count.textContent = `${ms.length}${freeOnly.checked ? " free" : ""} model${ms.length === 1 ? "" : "s"}`;
    freeNote.hidden = !freeOnly.checked;
    catWords.textContent = `OpenRouter's list, now: ${cat.length} models, ${cat.filter((m) => m.open).length} with open weights, ${cat.filter((m) => zeroPriced(m)).length} free. Batch-API-only entries (":batch", or served by the Batch API alone) aren't listed: they can't be used in a chat.`;
    if (sort.value === "best") {
      // (each line's newest version, its older versions and variants folded under it: "3 older versions", opened on a
      //  click and kept open while the list is drawn again; the chat's own model's group opened)
      const rows = bestRows(shown, q.value.trim()).slice(0, 300), nodes: HTMLElement[] = [];
      for (const r of rows) {
        nodes.push(item(r.m, r.why));
        if (!r.more.length) continue;
        const isOpen = openGroups.has(r.m.id) || r.more.some((x) => x.m.id === sel?.id);
        const tog = el("button", { type: "button", className: "om-more", textContent: `${isOpen ? "▾" : "▸"} ${r.more.length} older version${r.more.length === 1 ? "" : "s"} and variants` });
        tog.setAttribute("aria-expanded", String(isOpen));
        tog.onclick = (e) => { e.stopPropagation(); if (openGroups.has(r.m.id)) openGroups.delete(r.m.id); else openGroups.add(r.m.id); fill(); };
        nodes.push(tog);
        if (isOpen) for (const x of r.more) nodes.push(item(x.m, x.why, true));
      }
      list.replaceChildren(...nodes);
    } else list.replaceChildren(...ms.slice(0, 300).map((m) => item(m)));
    if (ms.length > 300) list.append(el("p", { className: "om-note", textContent: `…and ${ms.length - 300} more: filter by name.` }));
    if (asking) { const a = asking, row = list.querySelector<HTMLElement>(`.om-item[data-id="${CSS.escape(a.m.id)}"]`); if (row) askTrain(row, shortName(a.m.name, a.m.id), a.answer, toHost); }
  };
  q.oninput = fill; openOnly.onchange = fill;
  // (permissive only: each open model's licence looked up, a few at a time, then the list filtered)
  perm.onchange = async () => {
    if (perm.checked && cat) {
      const todo = cat.filter((m) => m.open && m.hf && !(m.hf in lic));
      let i = 0;
      count.textContent = `Looking up ${todo.length} licences on Hugging Face…`;
      await Promise.all(Array.from({ length: 6 }, async () => { while (i < todo.length) await licence(todo[i++].hf!); }));
    }
    fill();
  };
  // (another key for a model that host has: the field and no list, for it's that model and no other)
  if (to?.other && now) {
    pane.replaceChildren(...(there ? [there.row] : []), key.row);
    setPick(() => { if (!key.ok()) return null; if (!key.value()) { key.input.focus(); key.input.placeholder = "Enter the other key first"; return null; } return { ...now, _key: key.value() }; }, "");
    setTimeout(() => key.input.focus(), 0);
    return key;
  }
  const base = openRouterBase(), old = cat && catFor === base ? cat : null;
  // (asked anew each time it opens: a model may have gone, or cost more. What was known is there meanwhile; the one chosen
  //  stays chosen if it's still there, and one that isn't can't be used)
  const nth = ++catAsked, gone = (m: CatModel) => { sel = null; asking = null; waits = false; setPick(null, `${shortName(m.name, m.id)} is no longer on OpenRouter's list`); fill(); };
  const asked = catalogue(base).then((c) => {
    if (cat && catFor === base && nth < catGot) return cat;
    if (cat && catFor === base) for (const x of cat) catGone.add(x.id);
    for (const x of c) catGone.delete(x.id);
    catGot = nth; cat = c; catFor = base;
    return c;
  });
  if (old) {
    pending = true;
    // (Use pressed meanwhile: it goes on, unless its price is another now)
    const goesOn = () => { const on = waits; pending = waits = false; if (on) go(); };
    const limit = setTimeout(goesOn, LIST_MS);
    void asked.then((c) => {
      clearTimeout(limit);
      if (!pane.isConnected) return;
      const was = sel, now = was && c.find((x) => x.id === was.id), top = list.scrollTop;
      if (was && !now && catGone.has(was.id)) { pending = false; gone(was); }
      else {
        fill();
        // (a question about training that's open stays as it is; one that has just become free asks it)
        if (now && !asking && JSON.stringify(now) !== JSON.stringify(was)) { pending = false; if (waits) later = ". Its price or terms have just changed"; choose(now); later = ""; }
        goesOn();
      }
      list.scrollTop = top;
    }, () => { clearTimeout(limit); goesOn(); });
  }
  (old ? Promise.resolve(old) : asked)
    .then(() => {
      fill();
      // (the chat's model; a saved ":batch" choice as its base model, if listed)
      const was = now?.provider === "openrouter" ? cat!.find((m) => m.id === unbatch(now.model)) : undefined;
      // (only if the person hasn't chosen one meanwhile: a typed id)
      if (was && !sel) { if (!was.open) openOnly.checked = false; if (zeroPriced(was)) freeOnly.checked = true; fill(); choose(was); list.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }
    }, (e) => { count.className = "om-err"; count.textContent = `OpenRouter's list didn't load (${String((e as Error)?.message ?? e).slice(0, 200)}). Type a model id in the filter and press Enter to use it as typed.`; });
  q.onkeydown = (e) => {
    if (e.key !== "Enter") return;
    const id = unbatch(q.value.trim());
    if (!/^[\w.-]+\/[\w.:-]+$/.test(id)) return;
    if (catGone.has(id)) { q.value = ""; return gone({ id, name: id } as CatModel); }
    // (one not in the list: its prices unknown (NaN: never "free", never a question about training), so the chat asks
    //  for the default privacy, providers that don't store or train on the prompts)
    const m = cat?.find((x) => x.id === id) ?? { id, name: id, context: 0, inPerM: NaN, outPerM: NaN, caps: { json: "json_schema", stop: true }, tools: false, open: false } as CatModel;
    choose(m);
  };
  if (!key.value() && !toHost) noKey();
  setTimeout(() => (key.value() || key.row.hidden ? q : key.input).focus(), 0);
  return key;
}


const GB = (b: number) => `${(b / 1e9).toFixed(b < 1e9 ? 2 : 1)} GB`;
/** This browser's models: on this computer's GPU, nothing of the conversation leaves the browser (the weights are
 *  downloaded once, from Hugging Face, checked and kept here). Each row: its size, the GPU memory it needs and a fit
 *  verdict for this GPU (WebGPU says no memory size, so a guess); a model that can't run here can't be chosen. */
function drawWebLLM(pane: HTMLElement, now: OpenModel | null | undefined, setPick: (f: (() => Picked | null) | null, w?: string) => void, det: Det) {
  const state = el("p", { className: "om-note", textContent: "Checking this browser's GPU…" });
  const list = el("div", { className: "om-list", role: "listbox" });
  list.setAttribute("aria-label", "Models for this browser");
  pane.replaceChildren(el("p", { className: "om-note", textContent: "On this computer's GPU: your conversation never leaves this browser." }), state, list);
  det("Each model is downloaded once from Hugging Face (every file checked against its pinned sha256) and kept in this browser; nothing of your conversation is sent anywhere. Small models are much weaker than OpenRouter's large ones, and slower on a laptop. Only models whose weights are under a permissive licence (Apache-2.0 or MIT) are listed.");
  void gpuInfo().then((g) => {
    if (!pane.isConnected) return;
    state.textContent = g.ok ? `WebGPU: ${g.vendor}${g.description ? ` (${g.description})` : ""}${g.integrated ? "; an integrated GPU (it shares the computer's memory)" : ""}${g.f16 ? "" : "; no shader-f16, which these models need"}.` : (g as { why: string }).why;
    if (!g.ok) state.className = "om-err";
    list.replaceChildren(...WEBLLM_MODELS.map((m) => {
      const f = g.ok ? fitOf(m.vram_required_MB, g) : null;
      const verdict = !g.ok || !g.f16 ? { v: "no", w: g.ok ? "needs shader-f16" : "no WebGPU here" } : { v: f!.verdict, w: f!.verdict === "fits" ? "likely fits this GPU" : f!.why };
      const have = el("span", { className: "om-badge om-have", hidden: true, textContent: "downloaded" });
      // (a downloaded model can be removed from this browser: its files deleted from the cache, after any step using it)
      const rm = el("button", { type: "button", className: "om-rm", hidden: true, textContent: "Remove from this browser", title: `Delete ${m.label}'s ${GB(totalBytes(m))} from this browser (it's downloaded again if used)` });
      rm.onclick = (e) => {
        e.stopPropagation();
        if (!confirm(`Remove ${m.label} (${GB(totalBytes(m))}) from this browser? It's downloaded again if a chat uses it.`)) return;
        rm.disabled = true;
        void withEngine(async () => {
          const eng = theEngine();
          if (eng.model === m.id) eng.terminate("the model was removed from this browser");
          for (const it of items(m)) await (await caches.open(it.scope)).delete(it.url);
        }).finally(() => cacheState(m).then((c) => { have.hidden = rm.hidden = c.files === 0; rm.disabled = false; if (c.files !== c.of) have.hidden = true; }, () => {}));
      };
      const d = el("div", { className: "om-item", role: "option" }, el("b", { textContent: m.label }), el("span", { className: "om-id", textContent: m.id }),
        el("div", { className: "om-facts" }, `${GB(totalBytes(m))} download · ~${(m.vram_required_MB / 1024).toFixed(1)} GB of GPU memory · context up to ${m.context.toLocaleString()}`,
          el("span", { className: "om-badge perm", textContent: m.licence, title: `The weights' licence (${m.base} on Hugging Face)` }), have,
          el("span", { className: `om-badge ${verdict.v}`, textContent: verdict.v === "no" ? "can't run here" : verdict.v, title: verdict.w }), rm));
      d.dataset.id = m.id;
      d.setAttribute("aria-selected", String(now?.provider === "webllm" && now.model === m.id));
      // (whether it's already in this browser: read from the Cache API alone, WebLLM not loaded)
      void cacheState(m).then((c) => { have.hidden = c.files !== c.of; rm.hidden = c.files === 0; }, () => {});
      d.onclick = () => {
        for (const x of list.querySelectorAll<HTMLElement>(".om-item")) x.setAttribute("aria-selected", String(x === d));
        if (verdict.v === "no") { setPick(null, `${m.label} can't run in this browser: ${verdict.w}.`); return; }
        setPick(() => ({ provider: "webllm", model: m.id, name: m.label, open: true, hf: m.base, licence: m.licence, ...(now?.provider === "webllm" && now.model === m.id && now.context ? { context: now.context } : {}) }), `${m.label} in this browser${verdict.v !== "fits" ? ` (${verdict.v}: ${verdict.w})` : ""}`);
      };
      return d;
    }));
  });
}

function drawEndpoint(pane: HTMLElement, now: OpenModel | null | undefined, setPick: (f: (() => Picked | null) | null, w?: string) => void, det: Det, toHost?: string, ends?: ToHost["ends"]) {
  const was = now?.provider === "endpoint" ? now : null;
  const url = el("input", { type: "url", placeholder: "http://localhost:11434/v1", value: was?.base ?? "", spellcheck: false });
  url.setAttribute("aria-label", "Endpoint URL");
  url.className = "om-url";
  const model = el("input", { type: "text", placeholder: "Model id (qwen3:8b)", value: was?.model ?? "", spellcheck: false });
  model.setAttribute("aria-label", "Model id");
  model.className = "om-model";
  const err = el("p", { className: "om-err" });
  const key = keyRow(was ? keySlot(was) : "", "Key (optional)", "that endpoint", true, toHost);
  // (nothing in the API says it; a computer's open models take no pictures yet)
  const sees = toHost ? null : el("input", { type: "checkbox", className: "om-sees", checked: !!was?.sees });
  const refresh = () => {
    const okBase = endpointBase(url.value);
    err.textContent = url.value.trim() && !okBase ? `The URL is the endpoint's base: https://, or http:// only to ${toHost ? `${toHost} itself` : "this computer"} or a private address (ending in /v1 as a rule).` : "";
    if (!okBase || !model.value.trim()) return setPick(null);
    const base = okBase, id = model.value.trim().slice(0, 128), there = ends?.find((x) => x.base === base && x.model === id);
    setPick(() => {
      const m: Picked = { provider: "endpoint", base, model: id, name: id.split("/").pop()!.slice(0, 60), ...(sees?.checked ? { sees: true } : {}) };
      // (the key row is of the endpoint shown: a key for any other is never given or kept for this one)
      if (key.slot() !== keySlot(m)) return null;
      if (!key.ok()) return null;
      if (toHost && key.value()) m._key = key.value();
      return key.keep(keySlot(m)) ? m : null;
    }, `${id} at ${new URL(base).host}${there ? `. ${toHost} has it already${there.name !== id.split("/").pop() ? `, as ${there.name}` : ""}. Another key here is for every chat there that uses it` : ""}`);
  };
  // (a key belongs to the endpoint it was typed or kept for: the key row follows the URL's endpoint (its kept key shown
  //  as kept, never put in the field); a key typed for one endpoint is cleared when the URL names another; a URL that
  //  isn't a whole allowed base names none)
  const slotOf = () => { const b = endpointBase(url.value); return b ? keySlot({ provider: "endpoint", base: b }) : ""; };
  url.oninput = () => { key.setSlot(slotOf()); refresh(); };
  url.onchange = () => { key.setSlot(slotOf()); key.bind(); refresh(); };
  model.oninput = refresh; key.input.addEventListener("input", refresh);
  pane.replaceChildren(el("p", { className: "om-note", textContent: "Any OpenAI-compatible server (Ollama, LM Studio, vLLM, llama.cpp)." }), el("div", { className: "om-row" }, url), el("div", { className: "om-row" }, model), ...(sees ? [el("label", { className: "om-row" }, sees, "It sees pictures")] : []), key.row, err);
  det(toHost ? `${toHost} calls it, so ${toHost} must reach it.` : "It's called from this tab, so it must allow this page's origin (CORS).", key.note);
  refresh();
  setTimeout(() => url.focus(), 0);
  return key;
}
