// The independently built algorithms and programming chunks import implied.mjs. Their registration
// must reach the running worker's machine, not a second copy inside the chunk.
export function algorithmPlugins(entry) {
  if (entry !== "engine/algorithms.mjs" && entry !== "engine/programming.mjs") return [];
  return [{ name: "algorithm-machine", setup(build) {
    build.onResolve({ filter: /^\.\/demo-machine\.mjs$/ }, () => ({ path: "./sagebrush-latex-worker.js", external: true }));
  } }];
}
