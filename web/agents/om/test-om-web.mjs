// ci: web-runner order=609 runner=bun
// Open models' web search (pi-harness.ts): OpenRouter's openrouter:web_search server tool, on by default for OpenRouter
// models (William, Dec 20: "YES, but there could be a checkbox so the user can turn it off"). What a request's stream
// says of its searches: the url_citation annotations (each page once, http(s) only, at most 40) and the usage's
// server_tool_use_details.web_search_requests, told once, at the usage chunk; nothing told for a request with no search.
//   bun web/agents/om/test-om-web.mjs
import { WEB_TOOL, WEB_TURN_MAX, webTap } from "./pi-harness.ts";

let failures = 0;
const ok = (c, msg, extra) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && extra !== undefined ? " " + JSON.stringify(extra).slice(0, 600) : "")); if (!c) failures++; };
const ann = (url, title = "") => ({ choices: [{ index: 0, delta: { content: "", annotations: [{ type: "url_citation", url_citation: { url, title, start_index: 0, end_index: 0, content: "x" } }] } }] });
const usage = (n, cost = 0.007) => ({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 2, cost, server_tool_use_details: { web_search_requests: n, tool_calls_requested: n, tool_calls_executed: n } } });

ok(WEB_TOOL.type === "openrouter:web_search" && WEB_TOOL.parameters.engine === "exa" && WEB_TOOL.parameters.max_results === 5, "the tool: OpenRouter's web search, Exa, 5 results");
ok(WEB_TURN_MAX === 5, "at most 5 searches a turn");
{
  const got = [];
  const t = webTap((w) => got.push(w));
  t(ann("https://www.python.org/downloads/release/python-3153/", "Python 3.15.3"));
  t(ann("https://www.python.org/downloads/release/python-3153/", "again"));
  t(ann("javascript:alert(1)", "bad"));
  t(ann("https://blog.python.org/2026/12/x/", "Insider"));
  t({ choices: [{ delta: { content: "Python 3.15.3, Dec 8" } }] });
  t(usage(1, 0.0070488));
  t(usage(1));
  ok(got.length === 1, "told once, at the usage chunk", got);
  ok(got[0]?.searches === 1 && got[0]?.cost === 0.0070488, "the searches and the request's cost", got[0]);
  ok(JSON.stringify(got[0]?.sources) === JSON.stringify([{ url: "https://www.python.org/downloads/release/python-3153/", title: "Python 3.15.3" }, { url: "https://blog.python.org/2026/12/x/", title: "Insider" }]), "each page once, http(s) only, in order", got[0]?.sources);
}
{
  const got = [];
  const t = webTap((w) => got.push(w));
  t({ choices: [{ delta: { content: "no search" } }] });
  t({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 1, cost: 0.0001 } });
  ok(got.length === 0, "a request with no search: nothing told");
}
{
  const got = [];
  const t = webTap((w) => got.push(w));
  for (let i = 0; i < 60; i++) t(ann(`https://example.org/${i}`));
  t(usage(3));
  ok(got[0]?.sources.length === 40 && got[0]?.searches === 3, "at most 40 pages kept", got[0]?.sources.length);
}
{
  const got = [];
  const t = webTap((w) => got.push(w));
  t(ann("https://example.org/a"));
  t({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { cost: 0.01 } });
  ok(got[0]?.searches === 1, "pages but no count in the usage: one search", got[0]);
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
