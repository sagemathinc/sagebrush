// One display's equations typeset together, as in JupyterLab: for math.ts and the isolated frame (output-shell/shell.js).

/** The macros of one display (or one frame's render), for its first equation. A \label is taken and not shown, unless the
 * source defines its own. */
export const newMacros = () => ({ "\\label": (context) => (context.consumeArg(), "") });

/** KaTeX's options for one of its equations: what an earlier one defined at its top level (\newcommand, \def) is known. A
 * \newcommand of a name an earlier one defined defines it anew, as MathJax takes it, where KaTeX alone would call it an
 * error; a color left open by an equation with an error ends with it. */
export function sharedMacros(tex, macros) {
  delete macros["\\current@color"];
  for (const [, name] of tex.matchAll(/\\newcommand\s*(?:\{\s*)?(\\(?:[a-zA-Z@]+|[^]))/g)) delete macros[name];
  return { macros, globalGroup: true };
}

/** No equation is numbered by itself (KaTeX numbers align, gather and equation, by its stylesheet); a \tag stays. */
export function unnumbered(el) {
  for (const n of el.querySelectorAll(".eqn-num, .mml-eqn-num")) n.classList.remove("eqn-num", "mml-eqn-num");
}
