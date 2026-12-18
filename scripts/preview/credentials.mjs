// The preview publisher's R2 credential: the CoCalc project secret `sagebrush-preview`, which CoCalc mounts at
// /var/run/secrets/cocalc/sagebrush-preview, owned by this user, mode 0400. Its value is KEY=value lines; the
// publisher reads exactly three of them:
//   access_key_id      the R2 S3 access key id (32 hex)
//   secret_access_key  its secret (64 hex)
//   s3_endpoint        https://<account id: 32 hex>.r2.cloudflarestorage.com, which gives the account id
// Any other key (the secret may carry a Cloudflare API token too) is skipped at parse time: its value is never kept in
// an object, a log or an error. A key given twice is refused; a missing one is named, never a value.
// The file is read only from that path: never through a link (O_NOFOLLOW), only a regular file this user owns that no
// one else can read (mode 0400 or 0600), at most 16 KiB. Nothing is ever printed from it; an error names the rule.
import { constants, openSync, closeSync, fstatSync, readFileSync } from 'node:fs';

export const SECRET_NAME = 'sagebrush-preview';
export const SECRET_PATH = `/var/run/secrets/cocalc/${SECRET_NAME}`;
const MODES = new Set([0o400, 0o600]);
const WANTED = ['access_key_id', 'secret_access_key', 's3_endpoint'];
const fail = (rule) => new Error(`Invalid preview R2 credential: ${SECRET_NAME} ${rule}`);

/** The credential's KEY=value text, parsed: the three wanted values only. Blank lines and `#` comments are skipped;
 *  any other line must be KEY=value (a value may be wrapped in matching quotes). */
export function parseCredentials(text) {
  const seen = new Set();
  const got = Object.create(null);
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === '' || line.startsWith('#')) continue;
    const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m) throw fail(`line ${i + 1} is not KEY=value`);
    const key = m[1];
    if (seen.has(key)) throw fail(`gives ${key} twice`);
    seen.add(key);
    // (only the wanted keys' values are kept; any other value, a token among them, is dropped here)
    if (!WANTED.includes(key)) continue;
    let value = m[2];
    const q = /^(["'])(.*)\1$/.exec(value);
    if (q) value = q[2];
    got[key] = value;
  }
  for (const key of WANTED) if (!(key in got)) throw fail(`has no ${key}`);
  if (!/^[a-fA-F0-9]{32}$/.test(got.access_key_id)) throw fail('access_key_id must be 32 hex');
  if (!/^[a-fA-F0-9]{64}$/.test(got.secret_access_key)) throw fail('secret_access_key must be 64 hex');
  const host = /^https:\/\/([a-f0-9]{32})\.r2\.cloudflarestorage\.com\/?$/.exec(got.s3_endpoint);
  if (!host) throw fail('s3_endpoint must be https://<32 hex>.r2.cloudflarestorage.com');
  return { accountId: host[1], accessKeyId: got.access_key_id, secretAccessKey: got.secret_access_key };
}

/** The credential at `path` (the project secret by default), checked and parsed; throws an "Invalid preview R2
 *  credential ..." error naming the rule it breaks, for anything else. */
export function readCredentials(path = SECRET_PATH) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    throw fail(`can't be opened (${e?.code ?? 'error'}); add it as a CoCalc project secret`);
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || !MODES.has(stat.mode & 0o777) || stat.uid !== process.getuid() || stat.size > 16384) {
      throw fail('must be a regular file owned by this user, mode 0400 or 0600, at most 16 KiB');
    }
    return parseCredentials(readFileSync(fd, 'utf8'));
  } finally { closeSync(fd); }
}
