// The isolated output renderer's channel (OUT-ISO plan r3, phase 1): one closed,
// versioned schema shared by the host (web/notebook/output-frames.js) and the
// renderer shell (web/output-shell/shell.js).  Every message is a JSON string on a
// MessagePort, and its length is checked BEFORE it is parsed (the hardening review's ruling:
// the message cap is on serialized size, before allocation or parse).  Unknown
// types and fields, wrong types, oversized values and non-finite numbers are
// refused: decode returns null, and the receiver ignores the message.
//
// host -> frame:  render {generation, area, outputs: [{id, kind, body}]}, theme {theme}, dispose {}
// frame -> host:  ready {}, committed {generation, area, ids, height}, height {generation, height}, error {generation, reason}
//
// The limits below (in the limits census, test/limit-sites.json) are phase-1
// measurement candidates, not approved defaults (the correctness review, Nov 7): they are frozen,
// with their provenance, from the 50/200-area measurements before rich rendering
// is enabled.  messageChars: one message, serialized (its UTF-16 length, checked
// before JSON.parse); outputsPerRender: the outputs of one cell area; heightPx: a
// reported height (larger is refused).
export const VERSION = 1;
// mathChars: a "math" output's TeX, in UTF-16 code units, as every length here (issue #3601; auth's cap): longer is
// never sent as math, the host shows its text form.
export const LIMITS = Object.freeze({ messageChars: 4 * 1024 * 1024, outputsPerRender: 64, idChars: 64, heightPx: 32768, reasonChars: 200, mathChars: 64 * 1024 });
// (a render's output kinds: what the shell knows how to draw; "math" is TeX, typeset by KaTeX in a math frame only)
export const KINDS = Object.freeze(["html", "svg", "text", "math"]);
export const THEMES = Object.freeze(["light", "dark", "contrast"]);

const SHAPES = {
  "to-frame": {
    render: { generation: "gen", area: "id", outputs: "outputs" },
    theme: { theme: "theme" },
    dispose: {},
  },
  "to-host": {
    ready: {},
    committed: { generation: "gen", area: "id", ids: "ids", height: "height" },
    height: { generation: "gen", height: "height" },
    error: { generation: "gen", reason: "reason" },
  },
};

const isId = (v) => typeof v === "string" && v.length > 0 && v.length <= LIMITS.idChars && /^[A-Za-z0-9_.:-]+$/.test(v);
const CHECK = {
  gen: (v) => Number.isSafeInteger(v) && v >= 0,
  id: isId,
  ids: (v) => Array.isArray(v) && v.length <= LIMITS.outputsPerRender && v.every(isId) && new Set(v).size === v.length,
  height: (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= LIMITS.heightPx,
  reason: (v) => typeof v === "string" && v.length <= LIMITS.reasonChars,
  theme: (v) => THEMES.includes(v),
  outputs: (v) => Array.isArray(v) && v.length <= LIMITS.outputsPerRender && new Set(v.map((o) => o?.id)).size === v.length &&
    v.every((o) => o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).length === 3 && isId(o.id) && KINDS.includes(o.kind) && typeof o.body === "string" && (o.kind !== "math" || o.body.length <= LIMITS.mathChars)),
};

/** A message for `dir` ("to-frame" | "to-host"), as the string to post; throws if the schema doesn't allow it. */
export function encode(dir, type, fields = {}) {
  const m = { v: VERSION, type, ...fields };
  if (!valid(dir, m)) throw new Error(`not a valid ${dir} ${type} message`);
  const s = JSON.stringify(m);
  if (s.length > LIMITS.messageChars) throw new Error(`a ${type} message over ${LIMITS.messageChars} characters`);
  return s;
}

/** The message `data` carries for `dir`, or null: not a string within the cap, not JSON, or not in the schema. */
export function decode(dir, data) {
  if (typeof data !== "string" || data.length > LIMITS.messageChars) return null; // (before any parse)
  let m;
  try { m = JSON.parse(data); } catch { return null; }
  return valid(dir, m) ? m : null;
}

function valid(dir, m) {
  if (!m || typeof m !== "object" || Array.isArray(m) || m.v !== VERSION) return false;
  const shape = Object.hasOwn(SHAPES, dir) && Object.hasOwn(SHAPES[dir], m.type) ? SHAPES[dir][m.type] : null;
  if (!shape) return false;
  const keys = Object.keys(m).filter((k) => k !== "v" && k !== "type");
  if (keys.length !== Object.keys(shape).length) return false;
  return keys.every((k) => Object.hasOwn(shape, k) && CHECK[shape[k]](m[k]));
}
