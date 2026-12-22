// What the equations of one display (math.ts) or one frame's render (output-shell/shell.js) share: the macros one defines at
// its top level (\newcommand, \def) are known in the later ones, as in JupyterLab.

/** KaTeX's options for that; `macros`: an object of the display's own, {} at its first equation. A \newcommand of a name an
 * earlier equation defined defines it anew, as MathJax takes it, where KaTeX alone would call it an error. */
export function sharedMacros(tex, macros) {
  for (const [, name] of tex.matchAll(/\\newcommand\s*(?:\{\s*)?(\\(?:[a-zA-Z@]+|[^]))/g)) delete macros[name];
  return { macros, globalGroup: true };
}
