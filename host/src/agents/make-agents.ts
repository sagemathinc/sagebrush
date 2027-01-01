// Several agents made at once from a list: `sagebrush-host agent new` (make-agents-cli.ts) over the host's own socket
// (release/admin.ts), and later a window of the page. One function makes them and says of each what it did.
//   - Nothing here makes a chat its own way: it's chats.create and chats.set, messages.setAgent (its name and projects, by
//     that file's rules), the sign-ins' own choice (accounts.ts), and chats.send.
//   - An entry with `n` ("7-10", "7,8,12") is one agent for each number, with {n} replaced in all its texts.
//   - The whole list is looked at first: with anything wrong in it, none is made.
//   - It can be run again: a name that's there already is left alone, and said. One that a stop of the host cut off
//     half made (known by its chat's `key`) is finished.
//   - They're made one after another, each with its first message, a few seconds apart (GAP_MS), so 30 programs don't all
//     start in one moment. A host that stops meanwhile leaves the rest unmade, and running the list again makes them.
//   - The first message counts as one from the command line (`by`), as with any text a program sends: never as the
//     person's own word (xchat/word.ts).
import { type Chats, MAX_CHATS, MAX_MESSAGE } from "../chats/chats.ts";
import { validOption } from "../chats/log.ts";
import { HANDLE_RE } from "../memory/store.ts";
import { MAX_TAGS, type Messages, TAG_RE } from "../messages/messages.ts";
import { hasCredential, inName } from "../secrets.ts";
import type { By } from "../xchat/word.ts";
import type { AccountChoice } from "./accounts.ts";
import { CLAUDE_MODELS, claudeLine } from "./claude-models.ts";
import { type AgentKind, agentName, CHAT_AGENTS, type ChatAgent } from "./programs.ts";

export const GAP_MS = 3000;
/** One agent, or with `n` one for each number. `first`: its first message's text. */
export type NewAgent = { name: string; on?: ChatAgent; title?: string; folder?: string; model?: string; effort?: string; account?: string; tags?: string[]; first?: string };
const TEXTS = ["name", "on", "title", "folder", "model", "effort", "account", "first"] as const;
/** What became of one: `there`: left alone, it was there; `finished`: a run before this one was cut off in it; `failed`:
 *  not made, or not all of it (`why`). */
export type Made = { name: string; did: "made" | "finished" | "there" | "failed"; conversation?: string; why?: string; /** its first message was sent now */ began?: true };
export type MadeAll = { ok: true; agents: Made[] } | { ok: false; error: string };
export type AgentLine = { conversation: string; name: string; title: string; on: string; model: string; folder: string; tags: string[]; state: "working" | "asking" | "waiting" | "idle" };

/** The numbers of "7-10", "7,8,12" or a list of numbers, in the order given; throws what's wrong. */
export function numbers(x: unknown): number[] {
  const no = (): never => { throw new Error("n: numbers like 7-10 or 7,8,12"); };
  const parts = Array.isArray(x) ? x : typeof x === "number" ? [x] : typeof x === "string" ? x.split(",") : no(), out = new Set<number>();
  for (const p of parts) {
    const m = /^\s*(\d{1,9})\s*(?:-\s*(\d{1,9})\s*)?$/.exec(String(p)) ?? no(), a = Number(m[1]), b = Number(m[2] ?? m[1]);
    if (b < a) no();
    if (b - a >= MAX_CHATS) throw new Error(`n: at most ${MAX_CHATS} conversations on a computer`);
    for (let i = a; i <= b; i++) out.add(i);
  }
  return out.size ? [...out] : no();
}
/** {n} replaced by the number in every text of it. */
export const withNumber = <T,>(x: T, n: number): T => (typeof x === "string" ? x.replaceAll("{n}", String(n)) : Array.isArray(x) ? x.map((y) => withNumber(y, n)) : x) as T;

/** The list as it came, checked in form: every agent it makes, or everything that's wrong with it. No word of what a
 *  text says is in a refusal (a key may be there). */
export function agentsOf(raw: unknown): { agents: NewAgent[]; wrong: string[] } {
  const wrong: string[] = [], agents: NewAgent[] = [];
  if (!Array.isArray(raw) || !raw.length) return { agents, wrong: ["a list of agents, each with a name"] };
  raw.forEach((x, i) => {
    const at = `entry ${i + 1}`;
    if (!x || typeof x !== "object" || Array.isArray(x)) return void wrong.push(`${at}: an agent, with a name`);
    const bad = Object.keys(x).filter((k) => !["n", "tags", ...TEXTS].includes(k));
    if (bad.length) return void wrong.push(`${at}: there's no field ${bad[0].replace(/[^\w-]/g, "?").slice(0, 40)}`);
    for (const k of TEXTS) if (x[k] !== undefined && typeof x[k] !== "string") return void wrong.push(`${at}: ${k}: a text`);
    if (x.tags !== undefined && !(Array.isArray(x.tags) && x.tags.every((t: unknown) => typeof t === "string"))) return void wrong.push(`${at}: tags: a list of texts`);
    const { n, ...it } = x as NewAgent & { n?: unknown };
    let of: (number | null)[];
    try { of = n === undefined ? [null] : numbers(n); } catch (e) { return void wrong.push(`${at}: ${(e as Error).message}`); }
    if (of.length > 1 && !it.name?.includes("{n}")) return void wrong.push(`${at}: with several numbers the name needs {n} in it`);
    if (agents.length + of.length > MAX_CHATS) return void wrong.push(`${at}: at most ${MAX_CHATS} conversations on a computer`);
    for (const k of of) {
      const a = k === null ? { ...it } : (Object.fromEntries(Object.entries(it).map(([f, v]) => [f, withNumber(v, k)])) as NewAgent);
      agents.push({ ...a, name: String(a.name ?? "").trim().replace(/^@/, "").toLowerCase() });
    }
  });
  const seen = new Set<string>();
  agents.forEach((a, i) => {
    if (!HANDLE_RE.test(a.name)) return void wrong.push(`agent ${i + 1}: the name: 3 to 40 lowercase letters, digits and dashes, not starting or ending with a dash`);
    const no = (why: string) => wrong.push(`${a.name}: ${why}`);
    if (seen.has(a.name)) no("is in the list twice");
    seen.add(a.name);
    if (a.on !== undefined && !CHAT_AGENTS.includes(a.on)) no(`on: ${CHAT_AGENTS.join(", ")}`);
    if (a.on === "open") {
      if (!a.model) no("model: which of this computer's open models, by its name at the provider (as deepseek/deepseek-v4.1-flash)");
      for (const k of ["account", "folder"] as const) if (a[k] !== undefined) no(`${k}: an open model has none to choose`);
    }
    if ((a.title?.length ?? 0) > 200) no("title: at most 200 characters");
    if ((a.folder?.length ?? 0) > 1024) no("folder: its path is too long");
    if (a.model && (a.on ?? "claude") === "claude" && !claudeLine(a.model)) no(`model: one of ${CLAUDE_MODELS.map((m) => m.id).join(", ")}`);
    for (const k of ["model", "effort"] as const) if (a[k] && !(k === "model" && claudeLine(a.model)) && !validOption(a[k]!)) no(`${k}: a letter or digit first, then letters, digits and . _ : / - only, at most 64`);
    if (a.tags && !(a.tags.length <= MAX_TAGS && a.tags.every((t) => TAG_RE.test(t)))) no(`tags: at most ${MAX_TAGS}, each lowercase letters, digits, - and _`);
    if (a.first !== undefined && !a.first.trim()) no("first: a message");
    if ((a.first?.length ?? 0) > MAX_MESSAGE) no(`first: at most ${MAX_MESSAGE} characters`);
  });
  return { agents, wrong };
}

/** Who the first message is from. */
const COMMAND_LINE: By = { kind: "cli", name: "the command line", device: "" };

export type MakeOptions = {
  chats: Pick<Chats, "create" | "set" | "send" | "ids" | "get" | "list" | "folders" | "paused" | "refuses">;
  messages: Pick<Messages, "setAgent" | "directory" | "handleOf" | "isAuto" | "handleFree">;
  accounts: Pick<AccountChoice, "mayBegin" | "beginOn">;
  /** the open models here */
  models?: () => readonly { id: string; model: string; where: string }[];
  known?: () => readonly string[];
  gapMs?: number;
  log?: (s: string) => void;
};
export type MakeAgents = ReturnType<typeof openMakeAgents>;
export function openMakeAgents(o: MakeOptions) {
  const { chats, messages, accounts } = o;
  let stopped = false, wake = () => {};
  const gap = () => new Promise<void>((ok) => { const t = setTimeout(ok, o.gapMs ?? GAP_MS); wake = () => { clearTimeout(t); ok(); }; });
  const why = (e: unknown) => (e as Error)?.message ?? String(e);

  /** The id of the open model called so: its own id, or its name at its provider if only one here has that. */
  function openModel(name: string): string {
    const l = o.models?.() ?? [], its = l.filter((m) => m.id === name || m.model === name);
    if (its.length === 1) return its[0].id;
    if (its.length) throw new Error(`model: ${its.length} open models here are called so: use one of ${its.map((m) => `${m.id} (${m.where})`).join(", ")}`);
    throw new Error(`model: no open model here is called so. ${l.length ? `There are: ${l.map((m) => m.model).join(", ")}` : "There's none yet: add one in Sagebrush first, with its key"}`);
  }
  /** What only this host knows is wrong with one. */
  function wrongHere(a: NewAgent): string[] {
    const out: string[] = [], on = a.on ?? "claude", known = o.known?.() ?? [];
    for (const [k, v] of Object.entries(a)) if (hasCredential(JSON.stringify(v), known) || (k !== "first" && inName(v, known))) out.push(`${k}: what looks like a key is in it: no key goes into a list of agents`);
    if (out.length) return out.map((s) => (inName(a.name, known) || hasCredential(a.name, known) ? s : `${a.name}: ${s}`));
    if (a.folder) try { if (!chats.folders) throw new Error("folder: there's none to choose here"); chats.folders.check(a.folder); } catch (e) { out.push(why(e)); }
    if (on === "open") try { openModel(a.model!); } catch (e) { out.push(why(e)); }
    else if (a.account !== undefined) try { accounts.mayBegin(on, a.account); } catch (e) { out.push(`account: ${why(e)}`); }
    return out.map((s) => `${a.name}: ${s}`);
  }
  const keyOf = (a: NewAgent) => `new-${a.name}`;
  /** What there is of it: nothing, the agent, or what a stop of the host left half made (its chat without its name, which
   *  comes last). */
  function found(a: NewAgent): { is: "none" } | { is: "there"; chat: string; why?: string } | { is: "half"; chat: string } | { is: "taken"; why: string } {
    const key = keyOf(a), mine = chats.ids().find((c) => chats.get(c)?.meta.key === key);
    if (mine) {
      const l = chats.get(mine)!, now = messages.handleOf(mine), named = !!now && !messages.isAuto(mine);
      if (named && now !== a.name) return { is: "there", chat: mine, why: `it's called @${now} now` };
      const used = l.meta.started || l.after(0, 1e9).some((e) => e.method === "chat.message");
      return !named && !used ? { is: "half", chat: mine } : { is: "there", chat: mine, ...(!used && a.first !== undefined ? { why: "it has had no message yet, and wasn't sent this one" } : {}) };
    }
    const other = messages.directory().find((x) => x.handle === a.name);
    if (other) return { is: "there", chat: other.conversation };
    return messages.handleFree(a.name, a.tags) ? { is: "none" } : { is: "taken", why: `@${a.name} was another agent's name here: use a new one` };
  }

  function make(a: NewAgent, dry: boolean): Made {
    const f = found(a), name = a.name;
    if (f.is === "there") return { name, did: "there", conversation: f.chat, ...(f.why ? { why: f.why } : {}) };
    if (f.is === "taken") return { name, did: "failed", why: f.why };
    const did = f.is === "none" ? "made" as const : "finished" as const, began = a.first === undefined ? {} : { began: true as const };
    if (dry) return { name, did, ...(f.is === "half" ? { conversation: f.chat } : {}), ...began };
    let chat = f.is === "half" ? f.chat : undefined;
    try {
      const on = a.on ?? "claude";
      chat ??= chats.create(on, a.title ?? name, keyOf(a)).id;
      chats.set(chat, { agent: on, title: a.title ?? name, ...(a.model ? { model: on === "open" ? openModel(a.model) : a.model } : {}), ...(a.effort ? { effort: a.effort } : {}), ...(a.folder ? { folder: a.folder } : {}) });
      if (on !== "open" && a.account !== undefined) accounts.beginOn(on, chat, a.account);
      const r = messages.setAgent(chat, { handle: name, ...(a.tags ? { tags: a.tags } : {}) });
      if (!r.ok) throw new Error(r.why);
      if (a.first !== undefined) chats.send(chat, { id: `first-${name}`, text: a.first, by: COMMAND_LINE });
      return { name, did, conversation: chat, ...began };
    } catch (e) { return { name, did: "failed", ...(chat ? { conversation: chat } : {}), why: why(e) }; }
  }

  async function all(raw: unknown, dry: boolean): Promise<MadeAll> {
    const { agents, wrong } = agentsOf(raw);
    if (!wrong.length) for (const a of agents) wrong.push(...wrongHere(a));
    if (wrong.length) return { ok: false, error: `nothing was made. ${wrong.slice(0, 20).join("\n")}${wrong.length > 20 ? `\nand ${wrong.length - 20} more` : ""}` };
    if (!dry && chats.paused && chats.refuses) return { ok: false, error: `nothing was made: ${chats.paused}` };
    const out: Made[] = [];
    let began = false;
    for (const a of agents) {
      // (only before another first message: what's there already is said at once)
      if (began && !dry && a.first !== undefined && ["none", "half"].includes(found(a).is)) await gap();
      if (stopped) { out.push({ name: a.name, did: "failed", why: "Sagebrush is stopping: run it again once it's up" }); continue; }
      // (it's about to be put back to an older version, which takes no message meanwhile)
      if (!dry && chats.paused && chats.refuses) { out.push({ name: a.name, did: "failed", why: chats.paused }); continue; }
      const m = make(a, dry);
      out.push(m);
      if (m.began) began = true;
    }
    if (!dry) o.log?.(`[agents] a list of ${agents.length}: ${out.filter((m) => m.did === "made").length} made, ${out.filter((m) => m.did === "finished").length} finished, ${out.filter((m) => m.did === "there").length} there already, ${out.filter((m) => m.did === "failed").length} not made`);
    return { ok: true, agents: out };
  }

  // (one list at a time: two at once would each start their programs)
  let line: Promise<unknown> = Promise.resolve();
  return {
    /** Make them, or with `dry` say what would be done. */
    make(raw: unknown, dry = false): Promise<MadeAll> { if (dry) return all(raw, true); const p = line.then(() => all(raw, false)); line = p.catch(() => {}); return p; },
    list: (): AgentLine[] => chats.list().map((c) => ({
      conversation: c.id, name: messages.handleOf(c.id) ?? "", title: c.title, on: agentName(c.agent as AgentKind) ?? "an open model", model: (c.agent === "open" && o.models?.().find((m) => m.id === c.model)?.model) || (c.model ?? ""), folder: c.folder ?? "",
      tags: messages.directory().find((x) => x.conversation === c.id)?.tags ?? [], state: c.questions?.length || c.approvals?.length ? "asking" as const : c.running ? "working" as const : c.queued ? "waiting" as const : "idle" as const,
    })),
    stop() { stopped = true; wake(); },
  };
}
