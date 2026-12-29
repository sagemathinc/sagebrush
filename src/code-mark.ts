// Which code a notebook cell's result is from, as a short mark: a page that keeps a reader's changes keeps it of a result
// whose code was changed after it, so that opening the notebook again tells so (web/share-client/view.ts, web/notebook).
//
// The mark: the 32-bit FNV-1a hash of the code's UTF-8 bytes, as 8 lowercase hex digits; line ends (CR LF, CR) count as LF,
// nothing else is changed.  codeMark("print(1)\n") is "0929a97c".
export function codeMark(code: string): string {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(code.replace(/\r\n?/g, "\n"))) h = Math.imul(h ^ b, 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}
