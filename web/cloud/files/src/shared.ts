// Sharing's files on this site's files host: web/share/files.ts, but only files of a version that may be shown
// (web/cloud/share/shown.ts), and nothing of an owner who is blocked (accounts.disabled); columns that Core's own schema
// doesn't have.
import { type FilesEnv, handleFiles, OWNER_PUBLIC } from "../../../share/files.ts";
import { type OwnFileEnv, serveOwnFile } from "../../share/own-file.ts";
import { type LinkEnv, MAY_SHOW, shownBinds } from "../../share/shown.ts";

export interface SharedFilesEnv extends FilesEnv, OwnFileEnv, LinkEnv {}

const LOCAL = `${OWNER_PUBLIC} AND ${MAY_SHOW("?3", "?4", "?5", "?6")}`;
const SHOWN = `${LOCAL} AND NOT EXISTS (SELECT 1 FROM accounts a WHERE a.account_id = c.owner AND a.disabled IS NOT NULL)`;

/** (a self-hosted site also disables an account while its password is being changed, which takes nothing down) */
export const sharedFiles = async (req: Request, env: SharedFilesEnv): Promise<Response> => (await serveOwnFile(req, env)) ?? handleFiles(req, env, env.AUTH_PROVIDER === "local" ? LOCAL : SHOWN, shownBinds(env));
