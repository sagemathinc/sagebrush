// What a client may choose for a conversation (chat.set's model and effort), per agent: the Claude models the host
// offers, each by its exact version (claude-models.ts), and Claude Code's --effort levels, and Codex's own catalog on this host (`codex debug models`), read once, when first asked. A value
// chosen still goes through log.ts's OPT_RE (a letter or digit first), so the catalog can't put a flag on an argv.
import { validOption } from "../chats/log.ts";
import type { Subprocess } from "bun";
import { placeFor } from "../share.ts";
import { claudeModelList } from "./claude-models.ts";

export type ModelChoice = { slug: string; name: string; efforts?: string[]; isDefault?: boolean };
export type Models = { claude: { models: ModelChoice[]; efforts: string[] }; codex: { models: ModelChoice[] } };

/** (the default first: what a conversation with none chosen runs) */
export const CLAUDE_CHOICES: ModelChoice[] = claudeModelList().map((m, i) => ({ slug: m.id, name: m.label, ...(i ? {} : { isDefault: true }) }));
export const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const MAX_CODEX_MODELS = 40;
/** how long Codex may take to list its models, and how long a menu waits for that: less than a
 *  page waits for its answer (it has them the next time it asks) */
const CATALOG_MS = 180_000, MENU_MS = 10_000;
const CATALOG_BYTES = 1 << 20;

/** Codex's catalog from its own output (`codex debug models`): the listed models, by its priority, each with its
 *  reasoning levels; anything that isn't a plain option is left out. */
export function codexCatalog(out: string): ModelChoice[] {
  let j: any;
  try { j = JSON.parse(out); } catch { return []; }
  const list = Array.isArray(j?.models) ? j.models : [];
  return list
    .filter((m: any) => m && typeof m === "object" && m.visibility === "list" && typeof m.slug === "string" && validOption(m.slug))
    .sort((a: any, b: any) => (Number.isFinite(a.priority) ? a.priority : 99) - (Number.isFinite(b.priority) ? b.priority : 99))
    .slice(0, MAX_CODEX_MODELS)
    .map((m: any) => ({
      slug: m.slug,
      name: String(m.display_name ?? m.slug).slice(0, 60),
      efforts: (Array.isArray(m.supported_reasoning_levels) ? m.supported_reasoning_levels : [])
        .map((l: any) => l?.effort).filter((e: unknown): e is string => typeof e === "string" && validOption(e)).slice(0, 10),
      ...(m.is_default === true ? { isDefault: true } : {}),
    }));
}

/** The host's choices: Claude's fixed list, and Codex's catalog, asked of `codexBin` until it gives a non-empty one (a
 *  host without Codex, or a Codex without a catalog, offers its default model only: an empty list, asked again next
 *  time). */
export function modelChoices(o: { codexBin: () => string | Promise<string>; env?: () => Record<string, string | undefined>; log?: (s: string) => void; menuMs?: number }) {
  let codex: Promise<ModelChoice[]> | null = null;
  const read = async (): Promise<ModelChoice[]> => {
    try {
      const env = o.env?.(), place = placeFor([await o.codexBin(), "debug", "models"], env);
      let p: Subprocess<"ignore", "pipe", "ignore">;
      try { p = Bun.spawn(place.argv, { stdout: "pipe", stderr: "ignore", stdin: "ignore", env }); } catch (e) { place.over(); throw e; }
      void p.exited.then(() => place.over());
      const timer = setTimeout(() => p.kill(9), CATALOG_MS);
      const out = await new Response(p.stdout).text().finally(() => clearTimeout(timer));
      return out.length > CATALOG_BYTES ? [] : codexCatalog(out);
    } catch (e) {
      o.log?.(`models: no Codex catalog (${(e as Error).message})`);
      return [];
    }
  };
  return {
    async get(): Promise<Models> {
      // (an empty catalog isn't kept: Codex may be installed, or log in, after the first ask)
      if (!codex) { const c = (codex = read()); void c.then((m) => { if (!m.length && codex === c) codex = null; }); }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const models = await Promise.race([codex, new Promise<ModelChoice[]>((r) => { timer = setTimeout(() => r([]), o.menuMs ?? MENU_MS); })]);
      clearTimeout(timer);
      return { claude: { models: CLAUDE_CHOICES, efforts: CLAUDE_EFFORTS }, codex: { models } };
    },
  };
}
