// RemoteAccount: what is left of an account's allowance for computers connected with `sagebrush remote` (byte counts per
// day, leases, connection slots).  Nothing asks it any more, and it writes nothing: the class stays while its objects'
// stored state does.  An alarm set by an earlier version ends without a new one.
import { DurableObject } from "cloudflare:workers";

export class RemoteAccount extends DurableObject {
  async fetch(): Promise<Response> { return Response.json({ error: "gone" }, { status: 410 }); }
  async alarm(): Promise<void> {}
}
