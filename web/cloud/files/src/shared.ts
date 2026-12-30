// Sharing's files on this site's files host: web/share/files.ts, but only files of a version that may be shown
// (web/cloud/share/shown.ts), and nothing of an owner who is blocked (accounts.disabled); columns that Core's own schema
// doesn't have.
import { type FilesEnv, handleFiles, OWNER_PUBLIC } from "../../../share/files.ts";
import { MAY_SHOW } from "../../share/shown.ts";

export interface SharedFilesEnv extends FilesEnv { AUTH_PROVIDER?: string }

const LOCAL = `${OWNER_PUBLIC} AND ${MAY_SHOW}`;
const SHOWN = `${LOCAL} AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.account_id = c.owner AND a.disabled IS NOT NULL)`;

/** (a self-hosted site also disables an account while its password is being changed, which takes nothing down) */
export const sharedFiles = (req: Request, env: SharedFilesEnv): Promise<Response> => handleFiles(req, env, env.AUTH_PROVIDER === "local" ? LOCAL : SHOWN);
