// The figures' code, a chunk of its own (dist/sagebrush-latex-figures.js, web/build.ts): TikZ's drawing (tikz.mjs,
// tikz-plot.mjs) and LaTeX's picture environment (picture.mjs), fetched by the worker only for a document that needs it (a
// picture met by a render, or declared in its text: pipeline.mjs declaresFigures), installed by the host (render.mjs
// installFigures) and then rendered again; the CLI and the tests install it at once. Until it is, a picture is the
// placeholder [tikzpicture] or [picture].
import { renderTikz } from "./tikz.mjs";
import { tikzCount } from "./tikz-cites.mjs";
import { setPictureHost, tikzLabel, tikzRefs, pictureHtml } from "./picture.mjs";

/** Called once by render.mjs installFigures: the renderer's drawing of a picture; host: what picture.mjs uses of it. */
export function install(proto, host) {
  setPictureHost(host);
  proto.drawTikz = renderTikz;
  proto.tikzLabel = tikzLabel;
  proto.tikzRefs = tikzRefs;
  proto.tikzCount = tikzCount;   // (render.mjs's own, simpler, until this is here)
  proto.pictureHtml = function (kids, ctx) { return pictureHtml(this, kids, ctx); };
}
