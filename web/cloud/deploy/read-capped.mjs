// A fetch Response's body, at most `max` bytes: refused at once when its Content-Length says more, otherwise read chunk
// by chunk and cancelled as soon as the bytes read would pass the bound, so an endless or huge body is never buffered
// whole.  Used for master's source manifests (core-wasm.mjs, auto-dev/pins.mjs).
//   readCapped(res, max) -> { ok: true, bytes: Buffer } | { ok: false, reason }
export async function readCapped(res, max) {
  const declared = res.headers?.get?.("content-length");
  if (declared !== null && declared !== undefined && declared !== "" && Number(declared) > max) {
    await res.body?.cancel?.().catch(() => {});
    return { ok: false, reason: `more than ${max} bytes (Content-Length ${declared})` };
  }
  if (!res.body || typeof res.body.getReader !== "function") return { ok: false, reason: "no body to read" };
  const reader = res.body.getReader(), parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) {
      await reader.cancel().catch(() => {});
      return { ok: false, reason: `more than ${max} bytes` };
    }
    parts.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
  }
  return { ok: true, bytes: Buffer.concat(parts) };
}
