// How a document's code items (SageTeX's, PythonTeX's, Magma's) and their results are shown, a lazy chunk
// (dist/sagebrush-latex-sageshow.js): sagetex.mjs's own functions, bundled here instead of in the main group, which asks for
// them when a document has such an item (render.mjs needSageShow; pipeline.mjs declaresSage preloads it). The CLI and the
// tests install it at once.
export { stateOf, savedStates, mathPart, inlineHtml, blockHtml, mathFailHtml, whyRejected, staleTitle } from "./sagetex.mjs";
export { sageArg } from "./sagearg.mjs";
