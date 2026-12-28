// Sharing's files on this site's files host: web/share/files.ts, and nothing of an owner who is blocked
// (accounts.disabled, a column Core's own schema doesn't have).
import { type FilesEnv, handleFiles, OWNER_PUBLIC } from "../../../share/files.ts";

export interface SharedFilesEnv extends FilesEnv { AUTH_PROVIDER?: string }

const SHOWN = `${OWNER_PUBLIC} AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.account_id = c.owner AND a.disabled IS NOT NULL)`;

/** (a self-hosted site also disables an account while its password is being changed, which takes nothing down) */
export const sharedFiles = (req: Request, env: SharedFilesEnv): Promise<Response> => handleFiles(req, env, env.AUTH_PROVIDER === "local" ? OWNER_PUBLIC : SHOWN);
