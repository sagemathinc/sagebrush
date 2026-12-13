// The site's asset manifest, made at build time from the assets directory: every regular file's decoded path, sha256,
// size and content type (Cloudflare's rule: the type by extension, `; charset=utf-8` added to text/* types without
// one).  The metafiles (_headers, _redirects, .assetsignore) aren't assets.  A symlink, or anything but a regular file or
// a directory, fails the build: the served tree holds files only (assets.ts's confinement checks it again per request).
//   bun web/cloud/portable/asset-manifest.ts <assets dir> <out.json>
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AssetManifest } from "./assets.ts";

const META = new Set(["/_headers", "/_redirects", "/.assetsignore"]);

/** The content type Cloudflare records for a file: by extension; text/* gets `; charset=utf-8` unless it has a charset */
export function contentTypeOf(path: string): string | undefined {
  const t = Bun.file(path).type.split(";")[0].trim();
  if (!t || t === "application/octet-stream") return t === "application/octet-stream" && /\.[^/.]+$/.test(path) ? t : undefined;
  return t.startsWith("text/") ? `${t}; charset=utf-8` : t;
}

export async function buildAssetManifest(root: string): Promise<AssetManifest> {
  const out: AssetManifest = {};
  const walk = async (dir: string, rel: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name), path = `${rel}/${name}`;
      const st = lstatSync(full);
      if (st.isSymbolicLink()) throw new Error(`a symlink in the assets: ${path}`);
      if (st.isDirectory()) await walk(full, path);
      else if (st.isFile()) {
        if (META.has(path)) continue;
        const h = createHash("sha256");
        for await (const chunk of Bun.file(full).stream()) h.update(chunk);
        out[path] = { sha256: h.digest("hex"), size: st.size, contentType: contentTypeOf(full) };
      } else throw new Error(`not a file or a directory in the assets: ${path}`);
    }
  };
  await walk(root, "");
  return out;
}

if (import.meta.main) {
  const [root, file] = process.argv.slice(2);
  if (!root || !file) throw new Error("usage: asset-manifest.ts <assets dir> <out.json>");
  writeFileSync(file, JSON.stringify(await buildAssetManifest(root)));
}
