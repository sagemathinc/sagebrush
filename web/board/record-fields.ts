export const SCHEMA = { primaryKeys: ["type", "page", "id"], stringCols: ["title", "text", "code", "detail", "label", "intro"] };

// A file may use the same field names as TimeTravel. Keep those fields
// beside the record, never in its key or its place in the tree. Older records
// without the extra fields need no translation.
export const EXTRA = "__boardFields";
const reserved = {
  doc: ["type", "page", "id", "paged"],
  item: ["type", "page", "parent", "pos"],
  page: ["type", "page", "anon", "pos"],
  edge: ["type", "page", "id", "pos"],
};

export function recordFields(data: any, kind: keyof typeof reserved) {
  const extra: [string, unknown][] = [];
  for (const key of Object.keys(data)) {
    if (key === EXTRA || reserved[kind].includes(key) || data[key] === null || (SCHEMA.stringCols.includes(key) && Array.isArray(data[key]))) {
      extra.push([key, data[key]]);
    }
  }
  if (!extra.length) return data;
  const copy = { ...data };
  for (const [key] of extra) delete copy[key];
  copy[EXTRA] = { version: 1, fields: extra };
  return copy;
}
function extraFields(data: any): [string, unknown][] | undefined {
  const extra = data[EXTRA]?.version === 1 && data[EXTRA].fields;
  if (!Array.isArray(extra) || !extra.length || !extra.every((e: any) => Array.isArray(e) && e.length === 2 && typeof e[0] === "string")) return;
  return extra;
}
export function fileFields(data: any) {
  const extra = extraFields(data);
  if (!extra) return data;
  const { [EXTRA]: _, ...rest } = data;
  return { ...rest, ...Object.fromEntries(extra) };
}

type Fields = Record<string, unknown>;

// Compare ordinary file fields alongside the record's own fields. Compare
// names that would mask a record field separately, in the second map.
export function openRecord(record: Fields): [plain: Fields, file: Fields] {
  const extra = extraFields(record);
  if (!extra) return [record, {}];
  const names = reserved[record.type as keyof typeof reserved];
  if (!Array.isArray(names)) return [record, {}];
  const { [EXTRA]: _, ...plain } = record;
  const separate = (k: string) => k === EXTRA || names.includes(k);
  return [
    { ...plain, ...Object.fromEntries(extra.filter(([k]) => !separate(k))) },
    Object.fromEntries(extra.filter(([k]) => separate(k))),
  ];
}

// Only repack records that used the history encoding. Callers can also
// merge raw records, where a null is already an ordinary field value.
export function mergeRecord(base: Fields | undefined, a: Fields, b: Fields,
    merge: (base: Fields, a: Fields, b: Fields, file: boolean) => Fields): Fields {
  const [before, baseFile] = openRecord(base ?? {});
  const [left, aFile] = openRecord(a), [right, bFile] = openRecord(b);
  const plain = merge(before, left, right, false);
  if ((!base || base === before) && a === left && b === right) return plain;
  const file = merge(baseFile, aFile, bFile, true);
  const kind = a.type as keyof typeof reserved;
  // Keep the tree's fields (and the edit channel's copy of tools) as is.
  const data = { ...plain }, core: Fields = {};
  for (const k of [...reserved[kind], ...(kind === "doc" ? ["tools"] : [])]) {
    if (Object.prototype.hasOwnProperty.call(data, k)) core[k] = data[k];
    delete data[k];
  }
  return { ...core, ...recordFields({ ...data, ...file }, kind) };
}
