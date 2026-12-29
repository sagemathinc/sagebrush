// A chat's open model, as the Agents page names it and keeps it (no key in it, ever): what both the page (its header,
// the chat's agent name) and the open models' own chunk (om/chunk.ts, loaded when a chat needs it) read. No imports of
// the model loop here: the page's bundle carries only this.
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Thread } from "../../workspace/agent-chat/events";
import type { OpenPrice } from "../../workspace/agent-chat/prices";
import type { Caps } from "./core-backends";

export type Provider = "openrouter" | "endpoint" | "webllm";
/** A chat's open model (kept on the chat; no key in it, ever). */
export type OpenModel = {
  provider: Provider;
  /** the model's id at its provider (OpenRouter's "qwen/qwen3.5-9b", an endpoint's; a pinned model's on this browser's GPU) */
  model: string;
  /** an endpoint's base URL (…/v1); OpenRouter's is fixed */
  base?: string;
  /** (an endpoint's) it was used with a key: without one here, that is asked for first */
  keyed?: boolean;
  /** its name as shown: "Qwen3.5-9B" */
  name: string;
  /** what the model takes (OpenRouter's metadata) */
  caps?: Caps;
  /** OpenRouter's catalogue: open weights, its Hugging Face id, its licence when known */
  open?: boolean;
  hf?: string;
  licence?: string | null;
  /** settings: temperature (unset: the model's own while it thinks, else 0), the step cap (unset: DEFAULT_STEPS; 0: unlimited), tokens per step, its context (a model on
   *  this browser's GPU: unset is "auto", by the device) */
  temperature?: number;
  /** how much it thinks before it answers (core-backends.ts levelsOf; unset: the browser's last choice, high at first) */
  think?: string;
  /** the chat's name for OpenRouter (random: it says nothing of the chat or the person), which keeps a named chat with one
   *  provider, so what that has read already isn't paid for in full again */
  chatName?: string;
  maxSteps?: number;
  maxTokens?: number;
  context?: number;
  /** OpenRouter's prices of it, as its list last had them: what a turn is estimated by when OpenRouter doesn't say its cost */
  price?: OpenPrice;
  /** a free model (OpenRouter's catalogue prices it at nothing): its label says "free" */
  free?: boolean;
  /** OpenRouter's privacy routing: allow providers that may store or train on the prompts (off: data_collection deny);
   *  zero-data-retention endpoints only */
  allowCollection?: boolean;
  /** who allowed that for this chat (kept-for.ts mayTrain): it's of no one else */
  allowBy?: string[];
  zdr?: boolean;
  /** OpenRouter's web search (the openrouter:web_search server tool): unset, the browser's last choice (on at first);
   *  false off (to save money, for privacy, or to benchmark) */
  web?: boolean;
  /** a clone's summary of the chat it came from: before the words of a message its model hasn't been told it with; gone
   *  when the context is cleared */
  preamble?: string;
  /** whether the model takes native tool calls (OpenRouter's catalogue: supported_parameters "tools"); false: its turns
   *  get no server tools (web search) */
  tools?: boolean;
  /** (an endpoint's) it takes pictures, as the person says */
  sees?: boolean;
};
/** The chat's own model's transcript (Pi's: its tool calls and results), for its next turn: which model it is of, and
 *  how many "Context cleared" lines the chat had then (a clear since, or another model: not given, a handover instead).
 *  `turns`: the chat's answered turns it follows on from, and its own: one answered in another tab meanwhile isn't in it,
 *  so the chat's words are given instead. `saw`: the model could see pictures then: else it lacks the chat's recent ones, once it's said to. */
export type OMSession = { model: string; clears: number; messages: AgentMessage[]; turns?: string[]; saw?: boolean };
/** omFolder: the chat's working folder in this browser (/Agents/<chat>), named at its first turn with tools, and again
 *  after a "Context cleared" line (om/folder.ts): omFolderAt, the line it was named after ("" for none); omOld, the
 *  folders before it; omBack, the files of those the person opened again since the line `at`. */
export type OMThread = Thread & { openModel?: OpenModel; omSession?: OMSession; omFolder?: string; omFolderAt?: string; omOld?: string[]; omBack?: { at: string; paths: string[] }; /** the model that answered here last (a turn that failed is no answer), as it was set, and when */ omUsed?: { at: number; model: OpenModel } };

/** Whether it takes pictures: what OpenRouter's catalogue or, for their own endpoint, the person says; none on this browser's
 *  GPU does. null: not known (chosen before that was kept, or by an id the catalogue doesn't have). */
export const seesOf = (m: OpenModel): boolean | null => (m.provider === "webllm" ? false : m.provider === "endpoint" ? !!m.sees : m.caps?.sees ?? null);
/** Where the model runs, in words: "OpenRouter", "this browser", an endpoint's host. */
export function whereOf(m: OpenModel): string {
  if (m.provider === "openrouter") return "OpenRouter";
  if (m.provider === "webllm") return "this browser";
  try { return new URL(m.base ?? "").host || "your endpoint"; } catch { return "your endpoint"; }
}
/** The address an endpoint is asked at, all of it: two paths of one server are two endpoints ("": OpenRouter, this browser's own). */
export const addressOf = (m: Pick<OpenModel, "provider" | "base">): string => { if (m.provider !== "endpoint") return ""; try { const u = new URL(m.base ?? ""); return u.origin + u.pathname.replace(/\/+$/, ""); } catch { return m.base ?? ""; } };
/** Which model a chat, an answer or a saved key means: whose, at which address, and its id. Nothing else tells two apart (a
 *  name doesn't: two endpoints may both serve "local"), and nothing else is to be compared. */
export const modelKey = (m: Pick<OpenModel, "provider" | "base" | "model">): string => `${m.provider}|${addressOf(m)}|${m.model}`;
export const sameModel = (a: OpenModel | null | undefined, b: OpenModel | null | undefined): boolean => !!a && !!b && modelKey(a) === modelKey(b);
/** The same in a turn, which is shown, copied and shared: a short mark, from which no address can be read. */
export function modelMark(m: OpenModel): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (const c of new TextEncoder().encode(modelKey(m))) { a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `m${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
/** The model that answered in this chat last, set as it is now, and when. */
export function usedIn(t: OMThread): { at: number; model: OpenModel } | null {
  const u = t.omUsed;
  if (typeof u?.at !== "number" || !u.model) return null;
  return { at: u.at, model: t.openModel && sameModel(t.openModel, u.model) ? t.openModel : u.model };
}
/** A free model (OpenRouter's ":free" variant, or a catalogue name that says "(free)"). */
export const isFree = (m: Pick<OpenModel, "model" | "name"> & { free?: boolean }) => !!m.free || /:free$/.test(m.model) || /\(free\)\s*$/i.test(m.name);
/** Its name everywhere (header, turns, picker, Stop): "Qwen3.5-9B · OpenRouter", "INTELLECT-4 · OpenRouter, free" (a
 *  catalogue's "(free)" folded into where it's served, never a second pair of brackets). */
export const labelOf = (m: OpenModel) => (m.provider === "webllm" ? `${m.name} · this browser` : `${m.name.replace(/\s*\(free\)\s*$/i, "")} · ${whereOf(m)}${isFree(m) ? ", free" : ""}`);
/** OpenRouter's ":batch" variants are for its Batch API only (chat/completions answers 404 "cannot be used with the
 *  chat/completions endpoint"): never listed, and a saved one is its base model. */
export const isBatch = (id: string) => /:batch$/.test(id);
export const unbatch = (id: string) => id.replace(/:batch$/, "");
/** A catalogue entry the Batch API alone serves: a ":batch" id, or endpoints listed without chat/completions. */
export const batchOnly = (m: { id: string; endpoints?: unknown }) => isBatch(m.id) || (Array.isArray(m.endpoints) && m.endpoints.length > 0 && !m.endpoints.includes("/api/v1/chat/completions"));
/** A chat's saved model as it can run: a ":batch" choice made its base model ("(batch)" out of its name). */
export function normalizeSaved(m: OpenModel): boolean {
  // (a choice kept from when no model was let think: `reasoning` said so. How it thinks isn't known: on or off, till the
  //  catalogue says)
  const old = m.caps as (Caps & { reasoning?: unknown; maxTokens?: number }) | undefined;
  if (old && "reasoning" in old) {
    m.caps = { json: old.json, stop: old.stop, think: { must: !!old.maxTokens, efforts: [] }, guess: true };
    normalizeSaved(m);
    return true;
  }
  if (m.provider !== "openrouter" || !isBatch(m.model)) return false;
  m.model = unbatch(m.model); m.name = m.name.replace(/\s*\(batch\)\s*$/i, "");
  return true;
}
