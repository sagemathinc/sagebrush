// A host's open models, as a chat there may be given one (host-agents.ts settings; host/src/verbs/models.ts): those
// it has, one added from the picker of this browser's own (om/picker.ts), what each may do there, and one removed.
//
// - A model's key goes to the host once, over its encrypted connection, as the model is added. It's kept there, not
//   here, and never comes back: its last four characters are what is shown.
// - A model reaches its chat's folder there and no more. Each thing beyond that is the person's own switch, pressed by
//   them and not a script, with what the host says of it while it's on. It's for every chat there with that model,
//   which is said, and nothing of it is changed until the settings' Save.
import { pickForHost } from "./open-models";
import { type Asked, type KeyFacts, keyLine, OPENROUTER_KEYS } from "../../workspace/agent-chat/credit-help";

export type HostModel = {
  id: string; provider: "openrouter" | "endpoint"; model: string; name: string; label: string; where: string; base?: string; key: string | null;
  web: boolean; run: boolean; readChats: boolean; ghReads: boolean; /** (not said by a host from before it) */ readMarks?: boolean; readNotes?: boolean; warnings: string[]; allowCollection?: boolean;
  keyInfo?: KeyFacts | null; keyAs?: string;
  /** its thinking levels, the least first, and the one that runs when none is chosen (none: it has none, or its host doesn't say) */
  levels?: string[]; level?: string;
};
/** `keyOf`: a new model there can use the key of one it has. `maxSteps`: the most steps of a turn (0: no limit) of a chat that
 *  has none of its own; not said by a host whose chats can't have one, nor a temperature. */
export type OpenModels = { models: HostModel[]; strict: boolean; keyOf?: boolean; maxSteps?: number };
type Reply = { result?: unknown; error?: { code: number; message: string } };
export type Call = (method: string, params?: unknown) => Promise<Reply>;

const why = (r: Reply, host: string) => (r.error ? (r.error.code === -32601 ? `${host} runs an older Sagebrush, which can't do this. Update it there.` : r.error.message) : `No answer from ${host}: it may have done it, or not.`);
/** The models a host has; null: it has no open models at all (an older host program); undefined: no answer. `fresh`:
 *  the one whose key it asks about first (what's left on it). */
export async function readModels(call: Call, fresh?: string): Promise<OpenModels | null | undefined> {
  const r = await call("models.list", fresh ? { fresh } : {}), v = r.result as Partial<OpenModels> | undefined;
  return r.error?.code === -32601 ? null : v && Array.isArray(v.models) ? { models: v.models, strict: v.strict === true, ...(v.keyOf === true ? { keyOf: true } : {}), ...(typeof v.maxSteps === "number" ? { maxSteps: v.maxSteps } : {}) } : undefined;
}
/** Which key a model has: as its host says (`keyAs`); one from before that, by all it shows of it, so that none is left out. */
const keyIs = (m: HostModel) => m.keyAs ?? JSON.stringify([m.key, m.keyInfo?.label, m.keyInfo?.limit, m.keyInfo?.remaining, m.keyInfo?.expires]);
/** The keys a host has for OpenRouter's models, each with those that use it. */
function keysOf(open: OpenModels | null | undefined) {
  const by = new Map<string, { id: string; key: string; models: string[]; ids: string[]; info?: KeyFacts | null }>();
  for (const m of open?.models ?? []) {
    if (m.provider !== "openrouter" || !m.key) continue;
    const is = keyIs(m), k = by.get(is), i = m.keyInfo;
    if (!k) by.set(is, { id: m.id, key: m.key, models: [m.name], ids: [m.id], info: i });
    else { k.models.push(m.name); k.ids.push(m.id); if (i && (i.at ?? 0) > (k.info?.at ?? 0)) k.id = m.id, k.info = i; }
  }
  return [...by.values()];
}
/** Another one, chosen by the person: its id there, or why not (`no`); null: none was chosen. `gone`: the host was
 *  forgotten meanwhile. `open`: those it has, whose keys are shown. `other`: another key for that one instead.
 *  `pressed`: told as soon as one is chosen, before its host has it, with what comes of that. */
export async function addModel(call: Call, host: string, gone: AbortSignal, open?: OpenModels | null, other?: HostModel, pressed?: (adding: Promise<{ id: string } | { no: string }>) => void): Promise<{ id: string } | { no: string } | null> {
  const keys = keysOf(open).filter((k) => !other || k.ids.includes(other.id)), has = (open?.models ?? []).filter((m) => m.provider === "openrouter").map((m) => m.model);
  const ask = async (id: string) => { const l = await readModels(call, id), m = l?.models.find((x) => x.id === id); return m ? m.keyInfo ?? null : undefined; };
  const names = Object.fromEntries((open?.models ?? []).filter((m) => m.provider === "openrouter").map((m) => [m.model, m.name]));
  const ends = (open?.models ?? []).flatMap((m) => (m.provider === "endpoint" && m.base ? [{ base: m.base, model: m.model, name: m.name }] : []));
  const asked = other && { provider: other.provider, model: other.model, name: other.name, ...(other.provider === "endpoint" ? { base: other.base } : {}) };
  const m = await pickForHost({ host, gone, has, names, ends, keys, ask, lends: open?.keyOf === true, ...(other ? { other: true } : {}) }, asked ?? null);
  if (!m || gone.aborted) return null;
  // (another key: for that model, and nothing else of it is another)
  if (other && !m._key) return null;
  // (one it has already keeps the name it has there)
  const named = m.provider === "openrouter" ? (Object.hasOwn(names, m.model) ? names[m.model] : "") : ends.find((x) => x.base === m.base && x.model === m.model)?.name;
  const adding = call("models.add", asked ? { ...asked, key: m._key } : { provider: m.provider, model: m.model, name: named || m.name, ...(m.base ? { base: m.base } : {}), ...(m._key ? { key: m._key } : m._keyOf ? { keyOf: m._keyOf } : {}), ...(m.allowCollection ? { allowCollection: true } : {}) }).then((r) => {
    const id = (r.result as { model?: { id?: string } } | undefined)?.model?.id;
    return id ? { id } : { no: r.error ? `Not added: ${why(r, host)}` : why(r, host) };
  });
  pressed?.(adding);
  return adding;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
type Switch = "web" | "run" | "readChats" | "ghReads" | "readMarks" | "readNotes";
/** What the person ticked or cleared of the model shown, and hasn't saved. */
export type May = Partial<Record<Switch, boolean>>;
/** Who gets what this model is sent. */
const goesTo = (m: HostModel) => (m.provider === "openrouter" ? "OpenRouter, which passes them on to the company that runs the model" : m.where);
const MAY: Record<Switch, (host: string, m: HostModel) => string> = {
  web: () => "search the web",
  run: (host) => `run commands as you, which can read your keys on ${host}`,
  readChats: (host) => `read the other chats on ${host}, but for private ones`,
  readNotes: (_, m) => `be given notes from your memory that fit a message, but none marked “Not for other people”, and your posts on the message board, all sent to ${goesTo(m)}`,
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
/** The part of a chat's settings that is of its open model. `may`: what was ticked and
 *  isn't saved yet, `tick`: one more of it (`at`, the box). `done`: the model was removed there, or not; `at`, the button
 *  pressed. */
export function modelPart(o: { call: Call; host: string; on: boolean; open: OpenModels; id: string | undefined; may: May; tick: (k: Switch, on: boolean, at: string) => void; done: (d: Done) => void; add: (other?: HostModel) => void; asked?: Asked }): Node[] {
  const { host, open } = o, m = open.models.find((x) => x.id === o.id);
  const act = async (b: HTMLButtonElement, method: string, params: { id: string; [k: string]: unknown }) => {
    const at = document.activeElement === b ? b.dataset.k : undefined;
    b.disabled = true;
    const r = await o.call(method, params), v = r.result as { model?: HostModel; removed?: boolean } | undefined;
    o.done({ at, ...(v ? (v.model ? { model: v.model } : { gone: params.id }) : { no: why(r, host) }) });
  };
  const sw = (k: Switch, title: string, words: string) => {
    // (a host that allows no open model any of it: off, whatever was chosen for this one before)
    const off = k !== "web" && open.strict, box = el("input", { type: "checkbox", checked: (o.may[k] ?? m![k]) && !off, disabled: !o.on || off });
    box.dataset.k = k;
    box.onclick = (e) => { if (!e.isTrusted) e.preventDefault(); };
    box.onchange = (e) => { if (e.isTrusted) o.tick(k, box.checked, k); };
    return el("label", { className: "hcs-may" }, box, el("span", {}, title, el("small", { className: "muted", textContent: words })));
  };
  const add = el("button", { type: "button", textContent: open.models.length ? "Add another…" : "Add an open model…", onclick: () => o.add(), disabled: !o.on });
  add.dataset.k = "add";
  if (!m) return [el("p", { className: "muted small", textContent: o.id ? `${host} doesn't have this model any more: this chat needs another one before it goes on.` : open.models.length ? "" : `${host} has no open model yet: one of OpenRouter's with a key of yours, or a server ${host} can reach.` }), el("div", { className: "row hcs-acts" }, add)];
  const drop = el("button", { type: "button", textContent: "Remove…", disabled: !o.on });
  drop.dataset.k = "drop";
  drop.onclick = () => { if (confirm(`Remove ${m.name} from ${host}, with its key? Chats that use it need another model before they go on.`)) void act(drop, "models.remove", { id: m.id }); };
  const or = m.provider === "openrouter", other = el("button", { type: "button", textContent: "Use another key…", onclick: () => o.add(m), disabled: !o.on });
  other.dataset.k = "other";
  const manage = el("a", { href: OPENROUTER_KEYS, target: "_blank", rel: "noopener noreferrer", textContent: "Manage on OpenRouter" });
  manage.dataset.k = "manage";
  // (ticked or cleared and not saved: what Save would do, before it does)
  const set = Object.entries(changed(m, o.may)) as [Switch, boolean][], list = (on: boolean) => set.filter(([, v]) => v === on).map(([k]) => MAY[k](host, m)).join("; ");
  const every = `every chat on ${host} that uses this model`;
  return [
    el("p", { className: "muted small", textContent: `${m.model} at ${m.where}${m.key ? or ? "" : `; ${m.key === "set" ? "a key" : `key ${m.key}`} kept on ${host}` : "; no key"}${m.allowCollection ? "; its providers may train on what it's sent" : ""}.` }),
    ...(or && m.key ? [el("p", { className: "muted small hcs-key" }, `${keyLine(m.key, host, m.keyInfo, o.asked)} `, manage)] : []),
    el("p", { className: "small hcs-every", textContent: `What it may do, in ${every}:` }),
    ...(m.provider === "openrouter" ? [sw("web", "Search the web", "through OpenRouter, on the same key")] : []),
    sw("run", "Run commands", `as you, on ${host}: they can read what you can there`),
    sw("readChats", `Read the other chats on ${host}`, "but for private ones"),
    ...(m.readMarks === undefined ? [] : [sw("readMarks", "Look through your bookmarks and history", "from all your devices, when you ask for something")]),
    ...(m.readNotes === undefined ? [] : [sw("readNotes", "Get notes from your memory, and your posts on the board", `those that fit a message, but none marked “Not for other people”; they're sent to ${goesTo(m)}`)]),
    sw("ghReads", "Read GitHub", `as ${host} is signed in there, private repositories too`),
    ...(open.strict ? [el("p", { className: "muted small", textContent: `${host} was started so that no open model may do more than work in its chat's folder.` })] : m.warnings.map((w) => el("p", { className: "small hcs-warn", textContent: w }))),
    ...(list(true) ? [el("p", { className: "small hcs-warn hcs-new", textContent: `Not saved yet. With Save, it may ${list(true)}: in ${every}, not only this one.` })] : []),
    ...(list(false) ? [el("p", { className: "small hcs-new", textContent: `Not saved yet. With Save, it may no longer ${list(false)}: in ${every}.` })] : []),
    el("div", { className: "row hcs-acts" }, add, ...(or ? [other] : []), drop),
  ];
}
