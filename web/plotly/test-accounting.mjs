// ci: checks.3 order=132
import test from "node:test";
import assert from "node:assert/strict";
import { accountResponses } from "./accounting.mjs";
const origin = "http://127.0.0.1:1234";
const response = (sequence, path = "sagebrush-plotly.js") => ({ sequence, path: "/" + path, canonical_artifact: path, status: 200, completed: true, aborted: false, sha256: "a".repeat(64), compressed_body_bytes: 100, emitted_encoded_body_bytes: 100, raw_body_bytes: 200, content_encoding: "gzip" });
const events = (id, sessionId = "worker", cache = false) => [
  { sessionId, target_kind: sessionId, method: "Network.responseReceived", params: { requestId: String(id), response: { url: origin + "/sagebrush-plotly.js", headers: { "X-SB-Response-ID": String(id), "Content-Length": "100", "Content-Encoding": "gzip" }, encodedDataLength: cache ? 0 : 50, fromServiceWorker: cache } } },
  { sessionId, method: "Network.dataReceived", params: { requestId: String(id), encodedDataLength: cache ? 0 : 100 } },
  { sessionId, method: "Network.loadingFinished", params: { requestId: String(id), encodedDataLength: cache ? 0 : 150 } },
];
test("page + service-worker observations of one response charge exactly once; cache has no new response", () => {
  const r = accountResponses([response(1)], [...events(1), ...events(1, "page", true), ...events(1, "page-again", true)], origin);
  assert.equal(r.totals.compressed_body_bytes, 100);
  assert.equal(r.totals.response_count, 1);
  assert.equal(r.cached_observations.length, 2);
  // Deliberately counting target observations would be wrong: this is the rejecting control.
  assert.notEqual(r.totals.compressed_body_bytes, r.observations.length * 100);
});
test("actual retries and aliases count every transfer, while identical bytes join only the artifact table", () => {
  const r = accountResponses([response(1), response(2, "engine/id/sagebrush-plotly.js")], [...events(1), ...events(2)], origin);
  assert.equal(r.totals.compressed_body_bytes, 200);
  assert.equal(r.unique_artifacts.length, 1);
  assert.equal(r.unique_artifacts[0].request_count, 2);
});
test("missing observations, incomplete replies and body-counter errors reject rather than turn into zero bytes", () => {
  assert.throws(() => accountResponses([response(1)], [], origin), /no underlying network observation/);
  assert.throws(() => accountResponses([{ ...response(1), completed: false }], events(1), origin), /incomplete or failed/);
  assert.throws(() => accountResponses([response(1)], events(1).slice(0, -1), origin), /unfinished/);
  assert.throws(() => accountResponses([{ ...response(1), compressed_body_bytes: 101, emitted_encoded_body_bytes: 101 }], events(1), origin), /Content-Length mismatch/);
  assert.throws(() => accountResponses([response(1), response(1)], events(1), origin), /duplicate server response/);
});


test("handoff ResourceTiming joins the exact response ID; missing and retry-mismatched counters reject", () => {
  const ev = events(1); ev[1].params.encodedDataLength = 0; ev[2].params.encodedDataLength = 50;
  const timing = {url:origin+"/sagebrush-plotly.js",server_response_id:1,encoded_body_bytes:100,decoded_body_bytes:200,target_kind:"page",session_id:"parent"};
  assert.equal(accountResponses([response(1)],ev,origin,[timing]).requests[0].accounting_method,"resource_timing_encoded_body");
  assert.throws(()=>accountResponses([response(1)],ev,origin,[{...timing,server_response_id:2}]),/counter mismatch/);
  const body = {url:timing.url,response_id:1,sha256:"a".repeat(64),raw_body_bytes:200};
  assert.throws(()=>accountResponses([response(1)],ev,origin,[],[body]),/counter mismatch/); // only the initial SW script may use this explicitly labelled fallback
  const swEvents = structuredClone(ev); swEvents[0].params.response.url = origin + "/sw.js";
  const swBody = {...body,url:origin+"/sw.js"};
  const matched = accountResponses([response(1,"sw.js")],swEvents,origin,[],[swBody]).requests[0];
  assert.equal(matched.accounting_method,"server_gzip_body_with_decoded_hash");
  assert.match(matched.evidence_refs[0].browser_encoded_counter_unavailable,/initial SW/);
  assert.throws(()=>accountResponses([response(1,"sw.js")],swEvents,origin,[],[{...swBody,sha256:"b".repeat(64)}]),/counter mismatch/);
  assert.throws(()=>accountResponses([{...response(1),emitted_encoded_body_bytes:50,aborted:true,completed:false}],ev,origin),/incomplete or failed/);
});
