export function plain(status: number, text: string, extra: Record<string, string> = {}) {
  return new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", ...extra } });
}
