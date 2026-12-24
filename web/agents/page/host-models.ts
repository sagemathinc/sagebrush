// A computer's open models, as a chat there may be given one (host-agents.ts settings; host/src/verbs/models.ts): those
// it has, one added from the picker of this browser's own (om/picker.ts), what each may do there, and one removed.
//
// - A model's key goes to the computer once, over its encrypted connection, as the model is added. It's kept there, not
//   here, and never comes back: its last four characters are what is shown.
// - A model reaches its chat's folder there and no more. Each thing beyond that is the person's own switch, pressed by
//   them and not a script, with what the computer says of it while it's on.
import { toast } from "./dom";
import { pickForHost } from "./open-models";

export type HostModel = {
  id: string; provider: "openrouter" | "endpoint"; model: string; name: string; label: string; where: string; key: string | null;
  web: boolean; run: boolean; readChats: boolean; ghReads: boolean; warnings: string[]; allowCollection?: boolean;
  keyInfo?: { limit: number | null; remaining: number | null; expires: string | null } | null;
};
export type OpenModels = { models: HostModel[]; strict: boolean };
type Reply = { result?: unknown; error?: { code: number; message: string } };
export type Call = (method: string, params?: unknown) => Promise<Reply>;

const why = (r: Reply, host: string) => (r.error ? (r.error.code === -32601 ? `${host} runs an older host program, which can't do this. Update it there.` : r.error.message) : `No answer from ${host}: it may have done it, or not.`);
/** The models a computer has; null: it has no open models at all (an older host program); undefined: no answer. */
export async function readModels(call: Call): Promise<OpenModels | null | undefined> {
  const r = await call("models.list", {}), v = r.result as Partial<OpenModels> | undefined;
  return r.error?.code === -32601 ? null : v && Array.isArray(v.models) ? { models: v.models, strict: v.strict === true } : undefined;
}
/** Another one, chosen by the person: its id there, or null. `gone`: the computer was forgotten meanwhile. */
export async function addModel(call: Call, host: string, gone: AbortSignal): Promise<string | null> {
  const m = await pickForHost(host, gone);
  if (!m || gone.aborted) return null;
  const r = await call("models.add", { provider: m.provider, model: m.model, name: m.name, ...(m.base ? { base: m.base } : {}), ...(m._key ? { key: m._key } : {}), ...(m.allowCollection ? { allowCollection: true } : {}) });
  const id = (r.result as { model?: { id?: string } } | undefined)?.model?.id;
  if (id) return id;
  toast(`Not added: ${why(r, host)}`, 8000);
  return null;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const usd = (x: number) => `$${Number.isInteger(x) ? x : x.toFixed(2)}`;
function keyWords(m: HostModel, host: string): string {
  if (!m.key) return "no key";
  const i = m.keyInfo;
  return [`key ${m.key === "set" ? "kept" : m.key} on ${host}`, i && i.limit !== null && i.remaining !== null ? `${usd(i.remaining)} left of ${usd(i.limit)}` : i && i.limit === null ? "no credit limit" : "", i?.expires ? `expires ${new Date(i.expires).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""].filter(Boolean).join(", ");
}
type Switch = "web" | "run" | "readChats" | "ghReads";
/** The part of a chat's settings that is of its open model. `changed`: what the computer has is read again;
 *  `at`, the button pressed. */
export function modelPart(o: { call: Call; host: string; on: boolean; open: OpenModels; id: string | undefined; changed: (at?: string) => void; add: () => void }): Node[] {
  const { host, open } = o, m = open.models.find((x) => x.id === o.id);
  const act = async (b: HTMLInputElement | HTMLButtonElement, method: string, params: unknown) => {
    const at = document.activeElement === b ? b.dataset.k : undefined;
    b.disabled = true;
    const r = await o.call(method, params);
    if (!r.result) toast(why(r, host), 6000);
    o.changed(at);
  };
  const sw = (k: Switch, title: string, words: string) => {
    const wide = k !== "web", box = el("input", { type: "checkbox", checked: m![k], disabled: !o.on || (wide && open.strict && !m![k]) });
    box.dataset.k = k;
    box.onclick = (e) => { if (!e.isTrusted) e.preventDefault(); };
    box.onchange = (e) => { if (e.isTrusted) void act(box, "models.set", { id: m!.id, [k]: box.checked }); };
    return el("label", { className: "hcs-may" }, box, el("span", {}, title, el("small", { className: "muted", textContent: words })));
  };
  const add = el("button", { type: "button", textContent: open.models.length ? "Add another…" : "Add an open model…", onclick: o.add, disabled: !o.on });
  add.dataset.k = "add";
  if (!m) return [el("p", { className: "muted small", textContent: open.models.length ? "" : `${host} has no open model yet: one of OpenRouter's with a key of yours, or a server ${host} can reach.` }), el("div", { className: "row hcs-acts" }, add)];
  const drop = el("button", { type: "button", textContent: "Remove…", disabled: !o.on });
  drop.dataset.k = "drop";
  drop.onclick = () => { if (confirm(`Remove ${m.name} from ${host}, with its key? Chats that use it need another model before they go on.`)) void act(drop, "models.remove", { id: m.id }); };
  return [
    el("p", { className: "muted small", textContent: `${m.model} at ${m.where}; ${keyWords(m, host)}${m.allowCollection ? "; its providers may train on what it's sent" : ""}.` }),
    ...(m.provider === "openrouter" ? [sw("web", "Search the web", "through OpenRouter, on the same key")] : []),
    sw("run", "Run commands", `as you, on ${host}: they can read what you can there`),
    sw("readChats", `Read the other chats on ${host}`, "but for private ones"),
    sw("ghReads", "Read GitHub", `as ${host} is signed in there, private repositories too`),
    ...(open.strict ? [el("p", { className: "muted small", textContent: `${host} was started so that no open model may do more than work in its chat's folder.` })] : m.warnings.map((w) => el("p", { className: "small hcs-warn", textContent: w }))),
    el("div", { className: "row hcs-acts" }, add, drop),
  ];
}
