// The figures' code, a chunk of its own (dist/sagebrush-latex-figures.js, web/build.ts): TikZ's drawing (tikz.mjs,
// tikz-plot.mjs), fetched by the worker only for a document that needs it (a tikzpicture met by a render, or declared
// in its text: pipeline.mjs declaresFigures), installed by the host (render.mjs installFigures) and then rendered
// again; the CLI and the tests install it at once. Until it is, a tikzpicture is a placeholder that says it is loading.
import { renderTikz } from "./tikz.mjs";

/** Called once by render.mjs installFigures: the renderer's drawing of a picture. */
export function install(proto) {
  proto.drawTikz = renderTikz;
}
