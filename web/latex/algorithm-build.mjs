/** CSS without the spaces and comments that say nothing; what is in quotes stays as it is. */
export const tightCss = (css) => css.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\/\*[^]*?\*\/|([^"'/]+|\/)/g, (_, quoted, rest) =>
  quoted ?? (rest ?? "").replace(/\s+/g, " ").replace(/ ?([{};]) ?/g, "$1").replace(/([:,]) /g, "$1").replace(/;}/g, "}"));

// The independently built algorithms and programming chunks import implied.mjs. Their registration
// must reach the running worker's machine, not a second copy inside the chunk.
export function algorithmPlugins(entry) {
  // (the page's styles, style.ts: strings, which the bundler's own minifying leaves as they are)
  const styles = { name: "latex-styles", setup(build) {
    build.onLoad({ filter: /[\\/]latex[\\/]style\.ts$/ }, async ({ path }) => ({ loader: "js", contents: Object.entries(await import(path)).map(([name, css]) => `export const ${name} = ${JSON.stringify(tightCss(css))};`).join("\n") }));
  } };
  if (entry !== "engine/algorithms.mjs" && entry !== "engine/programming.mjs") return [styles];
  return [styles, { name: "algorithm-machine", setup(build) {
    build.onResolve({ filter: /^\.\/demo-machine\.mjs$/ }, () => ({ path: "./sagebrush-latex-worker.js", external: true }));
  } }];
}
