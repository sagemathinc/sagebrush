// The verbs of open models (P8): the person's clients add, change and remove the host's open models. Every call is from
// a paired device of the person's (the transport checks that first); a peer host can't call these. A key comes in
// once, over the host's encrypted channel, and never goes back out (models.ts).
//   models.list {fresh?: id}                                             -> {models: [view], strict, maxSteps, keyOf: true}
//                                                                        (maxSteps: the most steps of a turn, 0 for no limit,
//                                                                         of a chat that has none of its own (chat.set))
//                                                                        (fresh: that one's key asked about first: what's
//                                                                         left on it now, or after 8 s what was known;
//                                                                         keyOf: this host's models.add knows that field;
//                                                                         what's being asked about a key now is waited for,
//                                                                         2 s at most)
//                                                                        (a view's levels and level: what chat.set's
//                                                                         effort may be, and what runs without one)
//   models.add {provider: "openrouter"|"endpoint", model, base?, name?, key? | keyOf?: id, allowCollection?, zdr?, web?,
//               run?, readChats?, ghReads?, readMarks?, readNotes?}   (keyOf: it takes the key of that model, both OpenRouter's)
//                                                                        -> {model: view}
//   models.set {id, name?, allowCollection?, zdr?, web?, run?, readChats?, ghReads?, readMarks?, readNotes?}
//                                                                        -> {model: view}   (all of it, or none)
// Open models are strict by default: their file tools in the working folder only, no run, and of the host's tools only
// those that reach nothing beyond the conversation. Each wider reach is the person's own per-model switch, off by
// default: `run`, `readChats` (the host's other conversations), `ghReads` (GitHub as the host's sign-in sees it), `readMarks`
// (the person's bookmarks and history), `readNotes` (memory notes that fit a message, and the person's posts on the board, given
// with its messages); a view lists a plain warning for each switch that's on (`warnings`). `strict` in models.list: this host refuses every
// switch to every open model (--open-models-strict), whatever a model's choice.
//   models.remove {id}                                                   -> {removed}
import type { ModelStore } from "../agents/openmodel/models.ts";
import { OPEN_MODEL_ID_RE } from "../agents/openmodel/models.ts";
import { ERR } from "../protocol.ts";
import { obj, str, VerbError, type VerbTable } from "../verbs.ts";

const bool = (o: Record<string, unknown>, k: string): boolean | undefined => {
  if (o[k] === undefined) return undefined;
  if (typeof o[k] !== "boolean") throw new VerbError(ERR.BAD_PARAMS, `${k}: true or false`);
  return o[k] as boolean;
};
const idOf = (o: Record<string, unknown>) => {
  const id = str(o, "id", { max: 16 });
  if (!OPEN_MODEL_ID_RE.test(id)) throw new VerbError(ERR.BAD_PARAMS, "id: an open model's id");
  return id;
};
const plain = <T>(f: () => T): T => { try { return f(); } catch (e) { if (e instanceof VerbError) throw e; throw new VerbError(ERR.BAD_PARAMS, (e as Error).message); } };

export function registerModelVerbs(t: VerbTable, d: { models: ModelStore; strict: () => boolean; maxSteps: number; log?: (s: string) => void }) {
  t.register({ name: "models.list", params: (raw) => { const o = obj(raw); return { fresh: o.fresh === undefined ? undefined : idOf({ id: o.fresh }) }; }, handler: async (p) => { const facts = d.models.refreshFacts(p.fresh ? (d.models.get(p.fresh)?.model ?? "") : undefined); if (p.fresh) await Promise.all([d.models.refreshKey(p.fresh), Promise.race([facts, new Promise((r) => setTimeout(r, 8000))])]); await d.models.keysAsked(2000); return { models: d.models.list(), strict: d.strict(), maxSteps: d.maxSteps, keyOf: true }; } });
  t.register({
    name: "models.add",
    params: (raw) => {
      const o = obj(raw);
      const provider = o.provider;
      if (provider !== "openrouter" && provider !== "endpoint") throw new VerbError(ERR.BAD_PARAMS, "provider: openrouter or endpoint");
      return {
        provider: provider as "openrouter" | "endpoint", model: str(o, "model", { max: 128 }),
        base: o.base === undefined ? undefined : str(o, "base", { max: 500 }), name: o.name === undefined ? undefined : str(o, "name", { max: 60 }),
        key: o.key === undefined ? undefined : str(o, "key", { max: 400 }), keyOf: o.keyOf === undefined ? undefined : idOf({ id: o.keyOf }),
        allowCollection: bool(o, "allowCollection"), zdr: bool(o, "zdr"), web: bool(o, "web"), run: bool(o, "run"), readChats: bool(o, "readChats"), ghReads: bool(o, "ghReads"), readMarks: bool(o, "readMarks"), readNotes: bool(o, "readNotes"),
      };
    },
    handler: (p) => {
      const model = plain(() => d.models.add(p));
      // (its key's limit and expiry, asked of OpenRouter in the background: shown with the model once known)
      void d.models.refreshKey(model.id).catch(() => {});
      void d.models.refreshFacts();
      return { model };
    },
  });
  t.register({
    name: "models.set",
    params: (raw) => { const o = obj(raw); return { id: idOf(o), name: o.name === undefined ? undefined : str(o, "name", { max: 60 }), allowCollection: bool(o, "allowCollection"), zdr: bool(o, "zdr"), web: bool(o, "web"), run: bool(o, "run"), readChats: bool(o, "readChats"), ghReads: bool(o, "ghReads"), readMarks: bool(o, "readMarks"), readNotes: bool(o, "readNotes") }; },
    handler: (p) => ({ model: plain(() => d.models.set(p.id, p)) }),
  });
  t.register({ name: "models.remove", params: (raw) => ({ id: idOf(obj(raw)) }), handler: (p) => ({ removed: plain(() => d.models.remove(p.id)) }) });
}
