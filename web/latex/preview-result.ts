// The worker reply after rendering: pieces, preview bounds and the agent report share one source of truth.
// Pure: exercised without a Worker or DOM by test-latex-tools-unit.mjs.
import { boundRender, tall, tooLargeProblem } from "./split";
import { itemKey } from "./engine/sagetex.mjs";

export function previewResult(r: any, text: string) {
    // (each piece with its UTF-8 size, b: the page's patch budget charges the same measure as split.ts; a chunk shown
    //  as a placeholder: latex_check's warning at its place, check.ts; past RENDER_BOUNDS, the document up to there and
    //  a note where it stops, said to latex_check too)
    const tooLarge: { kind: string; name: string; at: number }[] = [];
    const { items, groups, pos, cut } = boundRender(r.chunks, r.chunkPos, text, (g, why, size) => tooLarge.push(tooLargeProblem(why, size, r.chunkPos?.[g])));
    if (cut) tooLarge.push({ kind: "toolong", name: "the rest of the document", at: cut.at });
    return { ok: true, items: items.map((x) => ({ ...x, px: tall(x.h) })), groups, pos, imageRefs: r.imageRefs || [], inputRefs: r.inputRefs || [], stats: r.stats, tooLarge: !!cut,
      // (the document's page: paper and margins in mm, text width and font size in pt, engine/page.mjs; null for beamer)
      page: r.page ?? null,
      // (what latex_check reports, check.ts: small, the problems bounded by the renderer)
      check: { outcome: String(r.stats.outcome), beamer: !!r.beamer, problems: (r.problems || []).concat(tooLarge), frames: r.frames || [], sage: (r.sageItems || []).map((it: any, k: number) => ({ mode: String(it.mode), err: it.err ?? null, at: typeof it.at === "number" ? it.at : -1, ...(r.sageStates?.[k] ? { s: r.sageStates[k].s, msg: r.sageStates[k].msg } : {}),
        // (and what the editor's Run needs, run-core.mjs: the item's key, its code, a refused one's name; the code
        //  is the document's own, so all of it is at most the text sent)
        key: itemKey(it), ...(typeof it.code === "string" && !it.err ? { code: it.code } : {}), ...(it.name ? { name: String(it.name) } : {}) })) } };
}
