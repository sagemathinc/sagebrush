// The open models' chunk (web/build.ts: dist/agents/open-models.js), loaded by the Agents page (page/open-models.ts)
// only when a chat in this browser has an open model or the person chooses one: Pi's loop and the OpenAI SDK stay out
// of the page's own bundle.
export { openModels, type OpenModels } from "./open-model";
export { pickOpenModel } from "./picker";
