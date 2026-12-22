// The Agents page's chats, read from IndexedDB as the page's HTML is parsed (an async classic script in its <head>),
// before its bundle has arrived (workspace/agent-chat/thread-store.ts takes them from window.__sbChatsEarly): the page's
// start then never waits for them (window.__sbChatsEarlyValue, once read: taken at once) (waiting, it drew its Files tree some 30 ms later on a loaded machine). The same
// database and stores thread-store.ts opens; the connection closed once read, and never kept by a page gone into the
// back/forward cache (an upgrade still running aborted). What other tabs write from here on (a chat deleted while the bundle
// is on its way) is heard from before the read, and kept for the store, which goes on with this same channel.
// Only for the next UI (page/ui-flag.ts's choice, as index.html's first script makes it): the classic page keeps its chats
// in localStorage, and opens no database.
(() => {
  try { const u = new URLSearchParams(location.search).get("ui"); if (u === "classic" || (u !== "next" && localStorage.getItem("sb-ui") !== "next")) return; } catch { return; }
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
    // (left before the database has opened (a first visit, as it's made), a page frozen in the back/forward cache would
    //  hold it, and every later page's open would wait on it for good: with an unload listener, there only until it's
    //  open, the page is let go instead)
    const stay = () => {};
    addEventListener("unload", stay);
    let ended = false;
    const end = (v) => { if (ended) return; ended = true; removeEventListener("pagehide", leave); removeEventListener("unload", stay); done(v); };
    try {
      req = indexedDB.open("sagebrush-agents-chats", 1);
    } catch { return end(null); }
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
