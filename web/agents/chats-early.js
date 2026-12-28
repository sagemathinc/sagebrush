// The Agents page's chats, read from IndexedDB as the page's HTML is parsed (an async classic script in its <head>),
// before its bundle has arrived (workspace/agent-chat/thread-store.ts takes them from window.__sbChatsEarly): the page's
// start then never waits for them (window.__sbChatsEarlyValue, once read: taken at once) (waiting, it drew its Files tree some 30 ms later on a loaded machine). The same
// database and stores thread-store.ts opens; the connection closed once read, and never kept by a page gone into the
// back/forward cache (an upgrade still running aborted). What other tabs write from here on (a chat deleted while the bundle
// is on its way) is heard from before the read, and kept for the store, which goes on with this same channel.
// Not for the old page (as page/ui-flag.ts decides; said here for first-paint.js too, window.__sbNext): it keeps its chats
// in localStorage, and opens no database.
(() => {
  const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1)), LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])$/;
  // (a whole pairing link of a host's, with its code: what workspace/hostlink/pair-url.ts readPairing takes, which this
  //  script, no module, can't import. test-hostlink.mjs and test-agents-pair-link.mjs hold the two together. A relay by an
  //  IPv6 address is dialed only on this page's own origin; any other is left out, and the link needs its port)
  const relayed = (r, port) => {
    const m = /^wss?:\/\/[^/]*(\/.*)?$/i.exec(r), path = (m?.[1] ?? "").replace(/\/+$/, "");
    if (!m || /[?#\\\x00-\x20\x7f]/.test(r) || (path && !path.slice(1).split("/").every((s) => /^[\w.~-]+$/.test(s) && s !== "." && s !== ".."))) return false;
    const u = new URL(r);
    if (u.username || u.password || u.pathname.replace(/\/+$/, "") !== path) return false;
    const may = u.protocol === "wss:" || LOCAL.test(u.hostname) || (u.hostname.endsWith(".localhost") && location.protocol === "http:" && location.host === u.host);
    if (!u.hostname.startsWith("[") || (may && u.host === location.host && u.protocol === (location.protocol === "https:" ? "wss:" : "ws:"))) return may;
    return port !== null && (may || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(u.hostname));
  };
  const link = () => {
    const is = (k, re) => re.test(h.get(k) ?? ""), port = h.get("port"), relay = h.get("relay");
    return !["host", "key", "relay"].some((k) => q.has(k)) && is("pair", /^[A-Z2-7]{26}$/) && is("host", /^[a-z2-7]{26}$/) && is("key", /^[\w-]{43}$/)
      && (port !== null || relay !== null) && (port === null || (/^\d{1,5}$/.test(port) && port >= 1 && port <= 65535)) && (relay === null || relayed(relay, port));
  };
  const linked = () => { try { return link(); } catch { return false; } }, kept = () => { try { return localStorage.getItem("sb-ui") === "classic"; } catch { return false; } };
  const ui = q.get("ui"), old = ui === "old" || ui === "classic", now = ui === "next" || ui === "new";
  window.__sbNext = !old && (now || !kept() || linked());
  if (!window.__sbNext) return;
  performance.mark("sb-chats-early");
  // (whose chats: workspace/agent-chat/chat-space.ts spaceNow, which this script can't import. Not certain here: none are read)
  let space;
  try {
    const get = (k) => localStorage.getItem(k), of = /^(\S+) \d+$/.exec(get("sagebrush-agents-chats-of") ?? "")?.[1], who = get("sagebrush-signed-in"), none = get("sagebrush-signed-in-count") === null;
    // (nor as a sign-in begun in this tab comes back: page-space.ts asks who it is first)
    // (a first visit: nothing said yet, and nobody was ever in)
    if ((of || none) && !sessionStorage.getItem("sb-sign-in-begun") && (who !== null || none)) space = of === "*" || (of ?? "-") === (who || "-") || (of === "?" && !who && none) ? "" : `@${who || "out"}`;
  } catch {}
  if (space === undefined) return;
  window.__sbChatSpace = space;
  try {
    const channel = new BroadcastChannel("sagebrush-agents-chats-v1" + space), heard = [];
    channel.onmessage = (e) => heard.push(e.data);
    window.__sbChatsEarlyChannel = { channel, heard };
  } catch {}
  window.__sbChatsEarlyAt = Date.now();
  window.__sbChatsEarly = new Promise((done) => {
    let left = false, req = null;
    const leave = (e) => {
      if (!e.persisted) return;
      left = true;
      try { if (req && req.readyState === "done" && req.transaction) req.transaction.abort(); } catch {}
    };
    addEventListener("pagehide", leave);
    let ended = false;
    const end = (v) => { if (ended) return; ended = true; removeEventListener("pagehide", leave); done(v); };
    try {
      req = indexedDB.open("sagebrush-agents-chats" + space, 1);
    } catch { return end(null); }
    // (kept from waiting for good behind a page that was left with this open unanswered: board/idb-open.ts's knocking, which
    // this script, no module, can't import; thread-store.ts, which gives up on its own open in 4 s, uses it)
    try {
      const r = req, c = new BroadcastChannel("sagebrush-idb-open:sagebrush-agents-chats" + space);
      const timer = setInterval(() => c.postMessage(0), 100), quiet = setTimeout(() => clearInterval(timer), 3950);
      for (const type of ["blocked", "upgradeneeded", "success", "error"]) r.addEventListener(type, () => {
        clearInterval(timer);
        clearTimeout(quiet);
        if (type === "success" || type === "error") c.close();
      });
    } catch {}
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("threads")) db.createObjectStore("threads", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
    };
    req.onerror = () => end(null);
    req.onblocked = () => end(null);
    req.onsuccess = () => {
      const db = req.result;
      if (left || ended) { db.close(); return end(null); }
      try {
        const tx = db.transaction("threads", "readonly"), q = tx.objectStore("threads").getAll();
        tx.oncomplete = () => { db.close(); if (!ended) window.__sbChatsEarlyValue = q.result; performance.mark("sb-chats-read"); end(q.result); };
        tx.onerror = tx.onabort = () => { db.close(); end(null); };
      } catch { db.close(); end(null); }
    };
  });
})();
