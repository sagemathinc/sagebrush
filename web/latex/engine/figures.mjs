// The figures' code, a chunk of its own (dist/sagebrush-latex-figures.js, web/build.ts): TikZ's drawing (tikz.mjs,
// tikz-plot.mjs) and LaTeX's picture environment (picture.mjs), fetched by the worker only for a document that needs it (a
// picture met by a render, or declared in its text: pipeline.mjs declaresFigures), installed by the host (render.mjs
// installFigures) and then rendered again; the CLI and the tests install it at once. Until it is, a picture is the
// placeholder [tikzpicture] or [picture].
import { renderTikz } from "./tikz.mjs";
import { isTikzError } from "./tikz-shared.mjs";
import { tikzCount } from "./tikz-cites.mjs";
import { setPictureHost, tikzLabel, tikzRefs, pictureHtml } from "./picture.mjs";

/** Called once by render.mjs installFigures: the renderer's drawing of a picture; host: what picture.mjs uses of it. */
export function install(proto, host) {
  setPictureHost(host);
  proto.drawTikz = renderTikz;
  // (a tikzpicture: its paths, styles, transforms, \foreach; what isn't drawn, a placeholder naming it, and check's
  //  problem says it)
  proto.tikzEnv = function (src, ctx, flow) {
    try { flow.html(this.drawTikz(src, { styles: this.tikzStyles || "", loads: this.loads, label: (t, f) => this.tikzLabel(t, f, this.macros, this.macroSig, this.stats, (x) => this.tikzRefs(x)) }, this), ctx.st); }
    catch (e) {
      if (!isTikzError(e)) throw e;
      if (e.katex) this.needMath = true;
      const why = e.why.replace(/\{\ue001[^{}]*\}?/g, "{...}");
      this.problem("not-rendered", "tikzpicture (" + why + ")");
      flow.block('<div class="placeholder">[tikzpicture: ' + host.esc(why) + "]</div>");
      this.tikzCount(src);
    }
  };
  proto.tikzLabel = tikzLabel;
  proto.tikzRefs = tikzRefs;
  proto.tikzCount = tikzCount;   // (render.mjs's own, simpler, until this is here)
  proto.pictureHtml = function (kids, ctx) { return pictureHtml(this, kids, ctx); };
}
