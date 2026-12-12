// The preview publisher's R2 credential: a CoCalc project secret, SAGEBRUSH_PREVIEW_R2, which CoCalc mounts at
// /var/run/secrets/cocalc/SAGEBRUSH_PREVIEW_R2, owned by this user, mode 0400. Its value is exactly the JSON object
// {"accountId", "accessKeyId", "secretAccessKey"}: the Cloudflare account's 32-hex id and an R2 S3 key pair scoped to
// sagebrush-preview only. Read only from that path: never through a link (O_NOFOLLOW), only a regular file this user
// owns that no one else can read (mode 0400 or 0600), at most 16 KiB, with exactly those three well-formed fields.
// Nothing is ever printed from it; an error names the rule, never a value.
import { constants, openSync, closeSync, fstatSync, readFileSync } from 'node:fs';

export const SECRET_NAME = 'SAGEBRUSH_PREVIEW_R2';
export const SECRET_PATH = `/var/run/secrets/cocalc/${SECRET_NAME}`;
const MODES = new Set([0o400, 0o600]);

/** The credential at `path` (the project secret by default), checked; throws an "Invalid preview R2 credential ..."
 *  error, naming the rule it breaks, for anything else. */
export function readCredentials(path = SECRET_PATH) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    throw new Error(`Invalid preview R2 credential: the project secret ${SECRET_NAME} can't be opened (${e?.code ?? 'error'}); add it as a CoCalc project secret`);
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || !MODES.has(stat.mode & 0o777) || stat.uid !== process.getuid() || stat.size > 16384) {
      throw new Error(`Invalid preview R2 credential: ${SECRET_NAME} must be a regular file owned by this user, mode 0400 or 0600, at most 16 KiB`);
    }
    let value;
    try { value = JSON.parse(readFileSync(fd, 'utf8')); } catch { throw new Error(`Invalid preview R2 credential: ${SECRET_NAME} is not JSON`); }
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).sort().join(',') !== 'accessKeyId,accountId,secretAccessKey' ||
        !/^[a-f0-9]{32}$/.test(value.accountId) || !/^[a-fA-F0-9]{32}$/.test(value.accessKeyId) ||
        !/^[a-fA-F0-9]{64}$/.test(value.secretAccessKey)) throw new Error(`Invalid preview R2 credential: ${SECRET_NAME} must hold exactly accountId, accessKeyId and secretAccessKey, well formed`);
    return value;
  } finally { closeSync(fd); }
}
