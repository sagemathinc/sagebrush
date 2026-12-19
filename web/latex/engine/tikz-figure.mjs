// The figures chunk, loaded when the worker sees a tikzpicture (pipeline.mjs).
import { renderTikz } from "./tikz.mjs";

export function install(proto) {
  proto.drawTikz = renderTikz;
}
