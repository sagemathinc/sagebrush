// A request body read to at most `max` bytes, whatever its Content-Length says (absent, chunked or wrong): the stream
// is read chunk by chunk and cancelled the moment it passes `max`: the helper keeps at most `max` bytes (one incoming
// chunk may itself be larger; it is dropped, not kept) and never reads on past it.  For sign-in's
// forms and the control socket's commands only; the sync server's own upload limit is untouched.
export async function readBounded(req: Request, max: number): Promise<Uint8Array | null> {
  const len = req.headers.get("content-length");
  if (len !== null && !(/^\d+$/.test(len) && Number(len) <= max)) return null;
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > max) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) (out.set(p, o), (o += p.byteLength));
  return out;
}
