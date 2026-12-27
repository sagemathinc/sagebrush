// A host's open models, as a chat there may be given one (host-agents.ts settings; host/src/verbs/models.ts): those
// it has, one added from the picker of this browser's own (om/picker.ts), what each may do there, and one removed.
//
// - A model's key goes to the host once, over its encrypted connection, as the model is added. It's kept there, not
//   here, and never comes back: its last four characters are what is shown.
// - A model reaches its chat's folder there and no more. Each thing beyond that is the person's own switch, pressed by
//   them and not a script, with what the host says of it while it's on. It's for every chat there with that model,
//   which is said, and nothing of it is changed until the settings' Save.
import { pickForHost } from "./open-models";

export type HostModel = {
  id: string; provider: "openrouter" | "endpoint"; model: string; name: string; label: string; where: string; key: string | null;
  web: boolean; run: boolean; readChats: boolean; ghReads: boolean; useNotes?: boolean; /** (not said by a host from before it) */ readMarks?: boolean; warnings: string[]; allowCollection?: boolean;
  keyInfo?: { limit: number | null; remaining: number | null; expires: string | null } | null;
};
/** `maxSteps`: the most steps a turn takes in a chat with no limit of its own; none: a host from before a chat had one. */
export type OpenModels = { models: HostModel[]; strict: boolean; maxSteps?: number };
type Reply = { result?: unknown; error?: { code: number; message: string } };
export type Call = (method: string, params?: unknown) => Promise<Reply>;

const why = (r: Reply, host: string) => (r.error ? (r.error.code === -32601 ? `${host} runs an older host program, which can't do this. Update it there.` : r.error.message) : `No answer from ${host}: it may have done it, or not.`);
/** The models a host has; null: it has no open models at all (an older host program); undefined: no answer. `fresh`:
 *  the one whose key it asks about first (what's left on it). */
export async function readModels(call: Call, fresh?: string): Promise<OpenModels | null | undefined> {
  const r = await call("models.list", fresh ? { fresh } : {}), v = r.result as Partial<OpenModels> | undefined;
  return r.error?.code === -32601 ? null : v && Array.isArray(v.models) ? { models: v.models, strict: v.strict === true, ...(Number.isSafeInteger(v.maxSteps) ? { maxSteps: v.maxSteps } : {}) } : undefined;
}
/** Another one, chosen by the person: its id there, or why not (`no`); null: none was chosen. `gone`: the host was
 *  forgotten meanwhile. */
export async function addModel(call: Call, host: string, gone: AbortSignal): Promise<{ id: string } | { no: string } | null> {
  const m = await pickForHost(host, gone);
  if (!m || gone.aborted) return null;
  const r = await call("models.add", { provider: m.provider, model: m.model, name: m.name, ...(m.base ? { base: m.base } : {}), ...(m._key ? { key: m._key } : {}), ...(m.allowCollection ? { allowCollection: true } : {}) });
  const id = (r.result as { model?: { id?: string } } | undefined)?.model?.id;
  return id ? { id } : { no: r.error ? `Not added: ${why(r, host)}` : why(r, host) };
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const usd = (x: number) => `$${Number.isInteger(x) ? x : x.toFixed(2)}`;
function keyWords(m: HostModel, host: string): string {
  if (!m.key) return "None.";
  const i = m.keyInfo;
  return [`${m.key === "set" ? "Kept" : m.key} on ${host}`, i && i.limit !== null && i.remaining !== null ? `${usd(i.remaining)} left of ${usd(i.limit)}` : i && i.limit === null ? "no credit limit" : "", i?.expires ? `expires ${new Date(i.expires).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""].filter(Boolean).join(", ");
}
type Switch = "web" | "run" | "readChats" | "ghReads" | "useNotes" | "readMarks";
/** What the person ticked or cleared of the model shown, and hasn't saved. */
export type May = Partial<Record<Switch, boolean>>;
const MAY: Record<Switch, (host: string) => string> = {
  web: () => "search the web",
  run: (host) => `run commands as you, which can read your keys on ${host}`,
  readChats: (host) => `read the other chats on ${host}, but for private ones`,
  useNotes: () => "read and write your notes and use the board",
  readMarks: () => "look through your bookmarks and history",
  ghReads: (host) => `read GitHub as ${host} is signed in there`,
};
/** What of `may` is another choice than the host has: what Save changes there. */
const changed = (m: HostModel, may: May) => Object.fromEntries(Object.entries(may).filter(([k, v]) => m[k as Switch] !== v)) as May;
/** The switches' changes saved, all of them or none: null, or why not. */
export async function saveMay(o: { call: Call; host: string; open: OpenModels | null | undefined; id: string; may: May }): Promise<{ model?: HostModel; no?: string }> {
  const m = o.open?.models.find((x) => x.id === o.id), set = m ? changed(m, o.may) : o.may;
  if (!Object.keys(set).length) return {};
  const r = await o.call("models.set", { id: o.id, ...set }), model = (r.result as { model?: HostModel } | undefined)?.model;
  // (no answer: nobody here knows, so it isn't said to be not saved)
  return model ? { model } : { no: r.error ? `Not saved: ${why(r, o.host)}` : why(r, o.host) };
}
/** What came of something changed there: the model as the host says it is now, one gone, or why not. */
export type Done = { at?: string; model?: HostModel; gone?: string; no?: string };
async function act(o: { call: Call; host: string; done: (d: Done) => void }, b: HTMLButtonElement, method: string, params: { id: string; [k: string]: unknown }) {
    const at = document.activeElement === b ? b.dataset.k : undefined;
    b.disabled = true;
    const r = await o.call(method, params), v = r.result as { model?: HostModel; removed?: boolean } | undefined;
    o.done({ at, ...(v ? (v.model ? { model: v.model } : { gone: params.id }) : { no: why(r, o.host) }) });
}
/** The part of a chat's settings that is what its open model may do, and its key. `may`: what was ticked and
 *  isn't saved yet, `tick`: one more of it (`at`, the box).  */
export function modelPart(o: { host: string; on: boolean; open: OpenModels; id: string | undefined; may: May; tick: (k: Switch, on: boolean, at: string) => void; }): Node[] {
  const { host, open } = o, m = open.models.find((x) => x.id === o.id);
  const sw = (k: Switch, title: string, words: string) => {
    // (a host that allows no open model any of it: off, whatever was chosen for this one before)
    const off = k !== "web" && open.strict, box = el("input", { type: "checkbox", checked: (o.may[k] ?? m![k]) && !off, disabled: !o.on || off });
    box.dataset.k = k;
    box.onclick = (e) => { if (!e.isTrusted) e.preventDefault(); };
    box.onchange = (e) => { if (e.isTrusted) o.tick(k, box.checked, k); };
    return el("label", { className: "hcs-may" }, box, el("span", {}, title, el("small", { className: "muted", textContent: words })));
  };
  if (!m) return [];
  // (ticked or cleared and not saved: what Save would do, before it does)
  const set = Object.entries(changed(m, o.may)) as [Switch, boolean][], list = (on: boolean) => set.filter(([, v]) => v === on).map(([k]) => MAY[k](host)).join("; ");
  const every = `every chat on ${host} that uses this model`;
  return [
    el("h4", { textContent: `What ${m.name} may do on ${host}` }),
    el("p", { className: "small hcs-every", textContent: `In ${every}, not only this one.` }),
    ...(m.provider === "openrouter" ? [sw("web", "Search the web", "through OpenRouter, on the same key")] : []),
    sw("run", "Run commands", `as you, on ${host}: they can read what you can there`),
    sw("readChats", `Read the other chats on ${host}`, "but for private ones"),
    ...(typeof m.useNotes === "boolean" ? [sw("useNotes", "Use your notes and the board",
      m.provider === "endpoint" ? "Off by default. Your endpoint may keep what it reads." :
      m.allowCollection ? "Off by default. Providers may store or train on what they read." :
      "read and write shared notes and board posts, excluding private notes")] : []),
    ...(m.readMarks === undefined ? [] : [sw("readMarks", "Look through your bookmarks and history", "from all your devices, when you ask for something")]),
    sw("ghReads", "Read GitHub", `as ${host} is signed in there, private repositories too`),
    ...(open.strict ? [el("p", { className: "muted small", textContent: `${host} was started so that no open model may do more than work in its chat's folder.` })] : m.warnings.map((w) => el("p", { className: "small hcs-warn", textContent: w }))),
    ...(list(true) ? [el("p", { className: "small hcs-warn hcs-new", textContent: `Not saved yet. With Save, it may ${list(true)}: in ${every}, not only this one.` })] : []),
    ...(list(false) ? [el("p", { className: "small hcs-new", textContent: `Not saved yet. With Save, it may no longer ${list(false)}: in ${every}.` })] : []),
    el("h4", { textContent: m.provider === "openrouter" ? "Its OpenRouter key" : "Its key" }),
    el("p", { className: "small hcs-key", textContent: keyWords(m, host) }),
  ];
}
/** What stands under the Model row, of an open model: which one it is and where, with the way to remove it from the host;
 *  or that there's none, with the button to choose one. */
export function modelLine(o: { call: Call; host: string; on: boolean; open: OpenModels; id: string | undefined; done: (d: Done) => void; add: () => void }): Node[] {
  const { host, open } = o, m = open.models.find((x) => x.id === o.id);
  if (!m) {
    const add = el("button", { type: "button", textContent: "Choose an open model…", onclick: o.add, disabled: !o.on });
    add.dataset.k = "add";
    return [...(open.models.length ? [] : [el("div", { className: "hcs-row" }, el("span", { textContent: "Model" }), add)]),
      ...(o.id || !open.models.length ? [el("p", { className: "muted small hcs-note", textContent: o.id ? `${host} doesn't have this model any more: this chat needs another one before it goes on.` : `${host} has no open model yet: one of OpenRouter's with a key of yours, or a server ${host} can reach.` })] : [])];
  }
  const drop = el("button", { type: "button", className: "hcs-drop", textContent: `Remove ${m.name} from ${host}…`, disabled: !o.on });
  drop.dataset.k = "drop";
  drop.onclick = () => { if (confirm(`Remove ${m.name} from ${host}, with its key? Chats that use it need another model before they go on.`)) void act(o, drop, "models.remove", { id: m.id }); };
  return [el("p", { className: "muted small hcs-note", textContent: `${m.model} at ${m.where}${m.allowCollection ? "; its providers may train on what it's sent" : ""}. ` }, drop)];
}
