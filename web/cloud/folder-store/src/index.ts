// The store of the folders that people's computers save (web/cloud/hostdrive, host/docs/drive.md), beside the site: sb-store
// (web/cloud/store) with a bucket of its own.  It has no address on the internet, and its fetch is a 404.  The site reaches it
// by two service bindings, each to one of these:
//   Site    the site's own calls, as the store's admin: volumes, budgets, access, and the objects it reads for a person.
//           That this is the admin is said here, by the entrypoint, and by nothing a request or a setting could say or leave out.
//   Hosts   what the site passes on from computers, <site>/sb-store/s3/…: the S3 side alone, signed with the short-lived
//           access that the site gave out.  Nothing else is reached this way, whatever signature it has.
import { WorkerEntrypoint } from "cloudflare:workers";
import { serve, type WorkerEnv } from "../../store/worker.ts";

export { VolumeLedger } from "../../store/ledger-do.ts";

const no = () => new Response(null, { status: 404, headers: { "cache-control": "no-store" } });

export class Site extends WorkerEntrypoint<WorkerEnv> {
  override fetch(req: Request): Promise<Response> { return serve(req, this.env, this.ctx, { admin: true }); }
}

/** The mount path, as the store itself takes it from its settings, and its S3 side. */
const s3Side = (w: WorkerEnv, url: string) => new URL(url).pathname.startsWith(`${String(w.BASE_PATH ?? "").replace(/\/+$/, "")}/s3/`);

export class Hosts extends WorkerEntrypoint<WorkerEnv> {
  // (the path as the store will read it: the URL is parsed once more there, by the same rules)
  override async fetch(req: Request): Promise<Response> { return s3Side(this.env, req.url) ? serve(req, this.env, this.ctx) : no(); }
}

export default { fetch: no };
