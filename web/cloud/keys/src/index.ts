// The keys Worker's shared entry (../keys.ts); src/dev.ts and src/prod.ts wrap it.
import { handleKeys, type KeysEnv } from "../keys.ts";

export function keysWorker() {
  return {
    async fetch(request: Request, env: KeysEnv): Promise<Response> {
      return handleKeys(request, env);
    },
  };
}
