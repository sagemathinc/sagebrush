// The signed release manifest a host checks before it downloads a version (src/release/upgrade.ts): manifest.json, each
// platform's executable with its sha256 and size, and manifest.sig, an Ed25519 signature over manifest.json's exact
// bytes by the release key. Run by the release workflow after the executables are built, before they're published:
//   bun host/release/manifest.ts --version 0.1.N --out DIR linux-x64=DIR/sagebrush-host-linux-x64 ...
// The private key (PKCS#8 PEM) is read from the file SB_RELEASE_KEY_FILE names, and nowhere else; it's never printed.
// A key whose public half isn't the one built into the host (src/release/key.ts) is refused, unless --test-key (tests).
// A version not newer than the manifest already in DIR is refused: hosts never go back.
import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { RELEASE_PUBLIC_KEY } from "../src/release/key.ts";
import { FORMAT, VERSION_RE, compareVersions, signManifest, verifyManifest, type FileEntry, type Manifest } from "../src/release/upgrade.ts";

const argv = process.argv.slice(2);
const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const die = (s: string): never => { console.error(`release manifest: ${s}`); process.exit(1); };
const version = arg("--version") ?? die("--version 0.1.N");
const out = arg("--out") ?? die("--out DIR");
if (!VERSION_RE.test(version)) die(`not a version: ${version}`);
const pairs = argv.filter((a, i) => a.includes("=") && !a.startsWith("--") && !["--version", "--out"].includes(argv[i - 1]));
if (!pairs.length) die("no PLATFORM=FILE given");

const keyFile = process.env.SB_RELEASE_KEY_FILE || die("SB_RELEASE_KEY_FILE names no key file");
if (!existsSync(keyFile)) die("the release key file isn't there");
if (process.platform !== "win32" && (statSync(keyFile).mode & 0o077) !== 0) die("the release key file is readable by others: chmod 600 it");
const priv = createPrivateKey(readFileSync(keyFile));
const pubRaw = Buffer.from(createPublicKey(priv).export({ format: "jwk" }).x!, "base64url").toString("base64");
if (pubRaw !== RELEASE_PUBLIC_KEY && !argv.includes("--test-key")) die("the key isn't the release key built into the host (src/release/key.ts)");

let published: unknown;
try { published = JSON.parse(readFileSync(join(out, "manifest.json"), "utf8")).version; } catch {}
if (typeof published === "string" && !(compareVersions(version, published) > 0)) die(`${version} isn't newer than the published ${published}`);
const files: Manifest["files"] = {};
for (const p of pairs) {
  const plat = p.slice(0, p.indexOf("=")), file = p.slice(p.indexOf("=") + 1);
  if (!/^[a-z0-9]{1,20}-[a-z0-9]{1,20}$/.test(plat)) die(`not a platform: ${plat}`);
  if (!existsSync(file)) die(`no ${file}`);
  const bytes = readFileSync(file);
  files[plat] = { name: basename(file), sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.length } satisfies FileEntry;
}
const manifest: Manifest = { format: FORMAT, version, created: new Date().toISOString(), files };
const bytes = Buffer.from(JSON.stringify(manifest, null, 1) + "\n");
const sig = signManifest(bytes, priv);
// (checked as a host will check it, before anything is written)
const v = verifyManifest(bytes, sig, pubRaw, "0.0.0");
if (!v.ok) die(`the manifest doesn't verify: ${v.why}`);
for (const [name, data] of [["manifest.json", bytes], ["manifest.sig", sig + "\n"]] as const) {
  writeFileSync(join(out, `${name}.tmp`), data);
  renameSync(join(out, `${name}.tmp`), join(out, name));
}
// (each executable's .sha256 beside it, for install.sh)
for (const e of Object.values(files)) writeFileSync(join(out, `${e.name}.sha256`), `${e.sha256}  ${e.name}\n`);
console.log(`manifest ${version}: ${Object.keys(files).join(", ")}`);
