// The Agents page's chats, read from IndexedDB as the page's HTML is parsed (an async classic script in its <head>),
// before its bundle has arrived (workspace/agent-chat/thread-store.ts takes them from window.__sbChatsEarly): the page's
// start then never waits for them (window.__sbChatsEarlyValue, once read: taken at once) (waiting, it drew its Files tree some 30 ms later on a loaded machine). The same
// database and stores thread-store.ts opens; the connection closed once read, and never kept by a page gone into the
// back/forward cache (an upgrade still running aborted). What other tabs write from here on (a chat deleted while the bundle
// is on its way) is heard from before the read, and kept for the store, which goes on with this same channel.
// Only for the next UI (page/ui-flag.ts's choice, as index.html's first script makes it): the classic page keeps its chats
// in localStorage, and opens no database.
(() => {
  try {
    const u = new URLSearchParams(location.search).get("ui"), h = new URLSearchParams(location.hash.slice(1));
    if (u === "classic" || (u !== "next" && !(h.has("pair") && h.has("host")) && localStorage.getItem("sb-ui") !== "next")) return;
  } catch { return; }
  performance.mark("sb-chats-early");
  try {
    const channel = new BroadcastChannel("sagebrush-agents-chats-v1"), heard = [];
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
      req = indexedDB.open("sagebrush-agents-chats", 1);
    } catch { return end(null); }
    // (kept from waiting for good behind a page that was left with this open unanswered: board/idb-open.ts's knocking, which
    // this script, no module, can't import; thread-store.ts, which gives up on its own open in 4 s, uses it)
    try {
      const r = req, c = new BroadcastChannel("sagebrush-idb-open:sagebrush-agents-chats");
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
