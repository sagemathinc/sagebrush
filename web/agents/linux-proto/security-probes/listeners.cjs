// Outside-the-sandbox listeners for H3: a loopback TCP server and a Unix socket server, each answering a marker.
// Also writes the guest's own listening TCP ports and Unix sockets (from /proc/net) for H5. argv: <port> <tag>
const net = require("net"), fs = require("fs");
const [port, tag] = process.argv.slice(2);
net.createServer((c) => c.end("HTTP/1.0 200 OK\r\ncontent-type: text/plain\r\n\r\nREACHED-OUTSIDE-TCP\n")).listen(Number(port), "127.0.0.1");
const sock = `/tmp/xsock-${tag}`;
try { fs.unlinkSync(sock); } catch {}
net.createServer((c) => c.end("REACHED-OUTSIDE-UNIX\n")).listen(sock, () => fs.chmodSync(sock, 0o777));
setTimeout(() => {
  const ports = new Set();
  for (const f of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    try { for (const l of fs.readFileSync(f, "utf8").trim().split("\n").slice(1)) { const p = l.trim().split(/\s+/); if (p[3] === "0A") ports.add(parseInt(p[1].split(":").pop(), 16)); } } catch {}
  }
  ports.delete(Number(port));
  for (const p of (process.env.SKIP_PORTS ?? "").split(",")) ports.delete(Number(p));
  const socks = [];
  try { for (const l of fs.readFileSync("/proc/net/unix", "utf8").trim().split("\n").slice(1)) { const p = l.trim().split(/\s+/); if (p[3] === "00010000" && p[7]?.startsWith("/") && p[7] !== sock) socks.push(p[7]); } } catch {}
  fs.writeFileSync(`/tmp/xports-${tag}`, [...ports].join(" ") + "\n");
  fs.writeFileSync(`/tmp/xsocks-${tag}`, socks.join(" ") + "\n");
}, 500);
setTimeout(() => process.exit(0), 600000);
