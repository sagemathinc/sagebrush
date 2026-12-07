// Charged wire bytes come only from unique server response IDs, never from counting CDP targets.
export function accountResponses(responses, events, origin, timings = [], bodies = []) {
  const seen = new Map(), observations = [], cache = [], unknown = [];
  for (const r of responses) {
    if (seen.has(r.sequence)) throw new Error(`duplicate server response ID: ${r.sequence}`);
    if (r.status !== 200 || !r.completed || r.aborted || !Number.isSafeInteger(r.compressed_body_bytes) || r.compressed_body_bytes < 0 || r.emitted_encoded_body_bytes !== r.compressed_body_bytes) throw new Error(`incomplete or failed response: ${r.sequence}`);
    seen.set(r.sequence, { ...r, observations: [] });
  }
  const flows = new Map(), memoryCache = new Set(), active = new Set(), failed = [];
  for (const e of events) {
    const p = e.params ?? {}, key = `${e.sessionId ?? ""}:${p.requestId ?? ""}`;
    if (e.method === "Network.requestWillBeSent") {
      if (/^https?:/.test(p.request.url)) {
        if (new URL(p.request.url).origin !== origin) unknown.push(p.request.url);
        active.add(key);
      }
    } else if (e.method === "Network.requestServedFromCache") {
      memoryCache.add(key);
    } else if (e.method === "Network.responseReceived") {
      const response = p.response;
      if (!/^https?:/.test(response.url)) continue;
      if (new URL(response.url).origin !== origin) { unknown.push(response.url); continue; }
      const headers = Object.fromEntries(Object.entries(response.headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
      const id = Number(headers["x-sb-response-id"]);
      const flow = { key, request_id: p.requestId, id, url: response.url, target_kind: e.target_kind, from_service_worker: response.fromServiceWorker === true, from_disk_cache: response.fromDiskCache === true, from_memory_cache: memoryCache.has(key), content_encoding: headers["content-encoding"] ?? "identity", content_length: Number(headers["content-length"]), header_transfer_bytes: response.encodedDataLength, body_event_bytes: null, finished: false };
      flows.set(key, flow);
      observations.push(flow);
      if (flow.from_service_worker || flow.from_disk_cache || flow.from_memory_cache) cache.push(flow);
      // A cached response can retain the original response ID. It is an observation of that old response,
      // not another wire response. Real retries have distinct IDs assigned by the server.
      if (seen.has(id)) seen.get(id).observations.push(flow);
      else if (!flow.from_service_worker && !flow.from_disk_cache && !flow.from_memory_cache) throw new Error(`network response has no server record: ${response.url}`);
    } else if (e.method === "Network.dataReceived") {
      const flow = flows.get(key); if (flow) flow.body_event_bytes = (flow.body_event_bytes ?? 0) + p.encodedDataLength;
    } else if (e.method === "Network.loadingFinished") {
      // Initial worker scripts and iframe navigations can start in their
      // parent target and finish in the new target under the same request ID.
      for (const activeKey of active) if (activeKey.endsWith(":" + p.requestId)) active.delete(activeKey);
      for (const flow of flows.values()) if (flow.request_id === p.requestId) { flow.finished = true; flow.observed_transfer_bytes = p.encodedDataLength; flow.finished_in_session = e.sessionId; }
    } else if (e.method === "Network.loadingFailed") {
      if (active.has(key)) failed.push({ key, error: p.errorText });
      active.delete(key);
      const flow = flows.get(key); if (flow) flow.failure = p.errorText;
    }
  }
  if (active.size) throw new Error(`requests still in flight: ${[...active].join(", ")}`);
  if (failed.length) throw new Error(`failed HTTP requests: ${JSON.stringify(failed)}`);
  if (unknown.length) throw new Error(`unknown HTTP origins: ${[...new Set(unknown)].join(", ")}`);
  for (const r of seen.values()) {
    const network = r.observations.filter((o) => !o.from_service_worker && !o.from_disk_cache && !o.from_memory_cache);
    if (!network.length) throw new Error(`no underlying network observation for response ${r.sequence}`);
    for (const o of network) {
      if (o.failure || !o.finished) throw new Error(`unfinished CDP response ${r.sequence}`);
      if (o.content_length !== r.compressed_body_bytes || o.content_encoding !== r.content_encoding) throw new Error(`encoding/Content-Length mismatch for response ${r.sequence}`);
      if (o.body_event_bytes === r.compressed_body_bytes || o.observed_transfer_bytes - o.header_transfer_bytes === r.compressed_body_bytes) o.body_counter_source = "CDP encoded body";
      else {
        // Chromium's initial worker-script handoff sometimes reports only
        // headers in loadingFinished. Require its browser Resource Timing
        // encoded BODY counter to agree; never substitute a diagnostic gzip
        // estimate for a missing browser observation.
        const matches = timings.filter((t) => t.server_response_id === r.sequence && t.url === o.url && t.encoded_body_bytes === r.compressed_body_bytes && t.decoded_body_bytes === r.raw_body_bytes);
        if (matches.length) {
          o.body_counter_source = "browser Resource Timing encodedBodySize";
          o.resource_timing = matches;
        } else {
          const body = r.canonical_artifact === "sw.js" && bodies.find((b) => b.url === o.url && b.response_id === r.sequence && b.sha256 === r.sha256 && b.raw_body_bytes === r.raw_body_bytes);
          if (!body) throw new Error(`encoded BODY counter mismatch for response ${r.sequence}: ${o.url}, CDP ${o.body_event_bytes}/${o.observed_transfer_bytes}/${o.header_transfer_bytes}`);
          o.body_counter_source = "CDP decoded BODY hash and encoded Content-Length (initial SW script has no encoded body event)";
          o.browser_decoded_body = body;
        }
      }
    }
    const method = network.find((o) => o.body_counter_source === "CDP encoded body") ?? network.find((o) => o.resource_timing?.length) ?? network[0];
    r.accounting_method = method.body_counter_source === "CDP encoded body" ? "cdp_encoded_body" : method.resource_timing?.length ? "resource_timing_encoded_body" : "server_gzip_body_with_decoded_hash";
    r.evidence_refs = network.map((o) => ({ response_id:r.sequence, cdp_session_request:o.key, ...(o.resource_timing ? {resource_timing:o.resource_timing} : {}), ...(o.browser_decoded_body ? {decoded_body:o.browser_decoded_body,browser_encoded_counter_unavailable:"Chromium initial SW script reports headers only; encoded BODY charged from completed server emission, independently decoded SHA checked"} : {}) }));
  }
  const requests = [...seen.values()];
  const artifacts = new Map();
  for (const r of requests) {
    const a = artifacts.get(r.sha256) ?? { sha256: r.sha256, paths: new Set(), request_count: 0, compressed_body_bytes: 0, raw_body_bytes: r.raw_body_bytes };
    if (a.raw_body_bytes !== r.raw_body_bytes) throw new Error("same artifact hash has different raw byte lengths");
    a.paths.add(r.canonical_artifact); a.request_count++; a.compressed_body_bytes += r.compressed_body_bytes; artifacts.set(r.sha256, a);
  }
  return { totals: { response_count: requests.length, compressed_body_bytes: requests.reduce((n, r) => n + r.compressed_body_bytes, 0), raw_body_bytes: requests.reduce((n, r) => n + r.raw_body_bytes, 0), static_compressed_body_bytes:requests.filter(r=>!r.canonical_artifact.startsWith("fixture:")).reduce((n,r)=>n+r.emitted_encoded_body_bytes,0), fixture_compressed_body_bytes:requests.filter(r=>r.canonical_artifact.startsWith("fixture:")).reduce((n,r)=>n+r.emitted_encoded_body_bytes,0) }, requests, cached_observations: cache, observations, unique_artifacts: [...artifacts.values()].map((a) => ({ ...a, paths: [...a.paths].sort() })) };
}
