// RemoteRelay: what is left of the relay between a page and a computer connected with `sagebrush remote`.  It forwards
// nothing and admits nobody.  The class stays while its objects' stored state does.
//
// A connection opened before this version can still be there: a deploy leaves a hibernating object's sockets open, and an
// object at work may finish on the old code (some minutes).  The first message this class gets, or the alarm set while a
// page was attached, closes every connection of the object.  Nothing they carry is read.
import { DurableObject } from "cloudflare:workers";

/** The relay's own code for a revoked computer: a runner that gets it stops for good. */
export const GONE = 4403;

export class RemoteRelay extends DurableObject {
  private closeAll(): void {
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.close(GONE, "revoked"); } catch { /* (closed already) */ }
    }
  }

  async fetch(req: Request): Promise<Response> {
    this.closeAll();
    // (an account's deletion marks its computers revoked first: ../remote/server.ts revokeRelays)
    if (new URL(req.url).pathname !== "/revoke") return Response.json({ error: "gone" }, { status: 410 });
    await this.ctx.storage.put("revoked", Date.now());
    await this.ctx.storage.deleteAlarm();
    return Response.json({ ok: true });
  }

  async webSocketMessage(): Promise<void> { this.closeAll(); }
  async webSocketClose(): Promise<void> { this.closeAll(); } // (which also answers the closing side's own close)
  async webSocketError(): Promise<void> { this.closeAll(); }
  async alarm(): Promise<void> { this.closeAll(); }
}
