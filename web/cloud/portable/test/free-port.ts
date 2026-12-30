// Tests only: a port to start a server on a little later.  Port 0 won't do for that: the kernel's own pick is from the
// range it also gives to outgoing connections (32768 up on Linux), so between the pick and the server's start another
// process could take it.  These are below that range, and beside those of the S3 test server (s3-server.ts: 20000 to
// 22759, and 10000 above them).
//   bun web/cloud/portable/test/free-port.ts [how many]      (for a shell script: one a line)
const given = new Set<number>();

/** A loopback port that is free now, and that this process wasn't given before */
export function freePort(): number {
  for (let i = 0; i < 1000; i++) {
    const port = 23_000 + Math.floor(Math.random() * 7000);
    if (given.has(port)) continue;
    try {
      Bun.listen({ hostname: "127.0.0.1", port, socket: { data() {} } }).stop(true);
    } catch {
      continue;
    }
    given.add(port);
    return port;
  }
  throw new Error("no free port from 23000 to 29999");
}

if (import.meta.main) for (let i = Number(process.argv[2] ?? 1); i > 0; i--) console.log(freePort());
