/*!
 * atlas-agent-ui — the shared ATLAS agent page (docs/AGENT_PAGE_STANDARD.md, docs/AGENT_UI_KIT.md).
 * One file, no dependencies, no build. Copy unchanged into every portal; portal specifics come from
 * GET <base>/boot. Every string from the server is rendered as text (never as HTML).
 */
(function (global) {
  "use strict";
  var VERSION = "1.9.0";
  // The section addresses every portal serves (boot.features.pages): <agent page>/<slug>.
  var ID_TO_SLUG = { waiting: "waiting", inbox: "inbox", missions: "missions", automations: "workflows", activity: "activity", history: "history", memory: "memory", noticed: "noticed", catalogue: "capabilities" };
  var SLUG_TO_ID = { waiting: "waiting", inbox: "inbox", missions: "missions", workflows: "automations", automations: "automations", activity: "activity", history: "history", memory: "memory", noticed: "noticed", capabilities: "catalogue", catalogue: "catalogue" };

  // ------------------------------------------------------------------ helpers
  function h(tag, attrs) {
    var el = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on" && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? "" : String(v));
    });
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  // v1.9: one set of line icons (stroke = currentColor), so every portal draws the same, crisp menu.
  var ICON_PATHS = {
    chat: "M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z",
    waiting: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
    inbox: "M3 13h5l2 3h4l2-3h5M5 5h14l2 8v6H3v-6z",
    missions: "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zM12 12h.01",
    automations: "M13 2 4 14h7l-1 8 9-12h-7z",
    activity: "M22 12h-4l-3 9L9 3l-3 9H2",
    history: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2",
    memory: "M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1",
    noticed: "M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z",
    catalogue: "M4 7h16v13H4zM9 7V4h6v3M4 12h16",
    plus: "M12 5v14M5 12h14",
    refresh: "M21 12a9 9 0 0 1-15.5 6.3L3 16M3 12a9 9 0 0 1 15.5-6.3L21 8M21 3v5h-5M3 21v-5h5",
    settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
    link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
    menu: "M4 6h16M4 12h16M4 18h16",
    external: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
    close: "M18 6 6 18M6 6l12 12",
    attach: "M21 11.5 12.5 20a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8",
    mic: "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3",
    send: "M22 2 11 13M22 2l-7 20-4-9-9-4z",
    report: "M3 3v18h18M8 17v-5M13 17V8M18 17v-9",
    agent: "M12 8V4M8 4h8M5 8h14v11H5zM9 13h.01M15 13h.01M9 16h6",
  };
  function icon(name, cls) {
    var NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "16"); svg.setAttribute("height", "16");
    svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "1.9");
    svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round"); svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false"); svg.setAttribute("class", "aui-svg" + (cls ? " " + cls : ""));
    var path = document.createElementNS(NS, "path"); path.setAttribute("d", ICON_PATHS[name] || ICON_PATHS.chat); svg.appendChild(path);
    return svg;
  }
  // v1.9: use the portal's own font; only a page that sets none (the browser's serif default) gets the system stack.
  var SYS_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';
  function portalFont(el) {
    try {
      var ff = (global.getComputedStyle(el.parentNode || document.body).fontFamily || "").trim();
      if (!ff || /^["']?(times new roman|times|serif)["']?(\s*,|$)/i.test(ff)) el.style.fontFamily = SYS_FONT;
    } catch (e) { el.style.fontFamily = SYS_FONT; }
  }
  function btnLabel(name, text) { return [icon(name), h("span", { class: "aui-btn-label", text: text })]; }
  function add(el, kid) {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) return kid.forEach(function (k) { add(el, k); });
    el.appendChild(typeof kid === "string" || typeof kid === "number" ? document.createTextNode(String(kid)) : kid);
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  function safeUrl(u) {
    u = String(u || "").trim();
    return /^(https?:\/\/|\/(?!\/)|\?|#)/i.test(u) ? u : null;
  }
  function plural(n, one, many) { return n + " " + (n === 1 ? one : many || one + "s"); }
  function when(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d)) return "";
    try {
      return d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
    } catch (e) { return d.toLocaleString(); }
  }
  function istHour() {
    try { return Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(new Date())); }
    catch (e) { return new Date().getHours(); }
  }
  function greeting(first) {
    var hr = istHour();
    var part = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
    return part + (first ? ", " + first : "") + "!";
  }
  function csvOf(columns, rows) {
    var q = function (v) { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return [columns.map(q).join(",")].concat(rows.map(function (r) { return r.map(q).join(","); })).join("\n");
  }
  function download(name, text, type) {
    var a = h("a", { href: URL.createObjectURL(new Blob([text], { type: type || "text/csv" })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }

  /** Light markdown → DOM: **bold**, *italic*, `code`, [label](url), "- " / "1. " lists, line breaks. Text only. */
  function md(text) {
    var frag = document.createDocumentFragment();
    var lines = String(text || "").replace(/\r/g, "").split("\n");
    var list = null, listTag = null, para = null;
    function inline(parent, s) {
      var re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\))/g, last = 0, m;
      while ((m = re.exec(s))) {
        if (m.index > last) add(parent, s.slice(last, m.index));
        if (m[2]) add(parent, h("strong", { text: m[2] }));
        else if (m[3]) add(parent, h("em", { text: m[3] }));
        else if (m[4]) add(parent, h("code", { text: m[4] }));
        else {
          var u = safeUrl(m[6]);
          add(parent, u ? h("a", { href: u, target: /^https?:/i.test(u) ? "_blank" : null, rel: "noopener noreferrer", text: m[5] }) : m[5]);
        }
        last = re.lastIndex;
      }
      if (last < s.length) add(parent, s.slice(last));
    }
    lines.forEach(function (line) {
      var b = /^\s*[-•*]\s+(.*)$/.exec(line), n = /^\s*\d+[.)]\s+(.*)$/.exec(line);
      if (b || n) {
        var tag = b ? "ul" : "ol";
        if (!list || listTag !== tag) { list = h(tag); listTag = tag; frag.appendChild(list); }
        para = null;
        var li = h("li"); inline(li, (b || n)[1]); list.appendChild(li);
        return;
      }
      list = null;
      if (!line.trim()) { para = null; return; }
      var hd = /^#{1,4}\s+(.*)$/.exec(line);
      if (hd) { para = null; var p0 = h("p", { class: "aui-h" }); inline(p0, hd[1]); frag.appendChild(p0); return; }
      if (!para) { para = h("p"); frag.appendChild(para); } else para.appendChild(h("br"));
      inline(para, line);
    });
    return frag;
  }

  function client(base, csrf) {
    function req(method, path, body) {
      var opts = { method: method, credentials: "same-origin", headers: { Accept: "application/json", "X-Requested-With": "AtlasAgentUI" } };
      if (csrf && method !== "GET") opts.headers["X-CSRF-Token"] = csrf;
      if (body instanceof FormData) opts.body = body;
      else if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
      return fetch(base.replace(/\/+$/, "") + path, opts).then(function (r) {
        return r.text().then(function (t) {
          var data = null;
          try { data = t ? JSON.parse(t) : {}; } catch (e) { data = { error: t.slice(0, 200) }; }
          if (!r.ok) { var err = new Error((data && data.error) || "Something went wrong (" + r.status + ")."); err.status = r.status; throw err; }
          return data;
        });
      });
    }
    function blob(path, body) {
      var o = { method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "AtlasAgentUI" } };
      if (csrf) o.headers["X-CSRF-Token"] = csrf;
      if (body instanceof FormData) o.body = body; else { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body || {}); }
      return fetch(base.replace(/\/+$/, "") + path, o).then(function (r) { if (!r.ok) throw new Error("Voice failed (" + r.status + ")."); return r; });
    }
    return {
      blob: blob,
      get: function (p) { return req("GET", p); },
      post: function (p, b) { return req("POST", p, b === undefined ? {} : b); },
      put: function (p, b) { return req("PUT", p, b); },
      patch: function (p, b) { return req("PATCH", p, b); },
      del: function (p) { return req("DELETE", p); },
    };
  }
  var qs = function (o) {
    var s = Object.keys(o).filter(function (k) { return o[k] != null && o[k] !== ""; }).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(o[k]); }).join("&");
    return s ? "?" + s : "";
  };
  var enc = encodeURIComponent;

  var CATEGORY = { note: "Note", task: "Task", reminder: "Reminder", assign: "Assign", update: "Update", stage: "Stage change", message: "Message", payment: "Payment", delete: "Delete", bulk: "Bulk change", config: "Settings", other: "Change" };
  var STATUS = { proposed: "Waiting", running: "Running", done: "Done", partial: "Partly done", failed: "Did not work", cancelled: "Said no", declined: "Said no", rejected: "Said no", expired: "Expired" };
  var SPEECH = [["en-IN", "English (India)"], ["hi-IN", "हिन्दी"], ["en-US", "English (US)"], ["mr-IN", "मराठी"], ["gu-IN", "ગુજરાતી"], ["ta-IN", "தமிழ்"], ["te-IN", "తెలుగు"], ["bn-IN", "বাংলা"]];
  var RATES = [0.75, 1, 1.25, 1.5, 2];
  var SCHEDULES = [["hourly", "Every hour"], ["daily 07:00", "Every day at 07:00"], ["daily 09:00", "Every day at 09:00"], ["weekdays 09:00", "Weekdays (Mon–Fri) at 09:00"], ["weekly mon 09:00", "Every Monday at 09:00"], ["monthly 1 09:00", "1st of every month at 09:00"]];

  // ------------------------------------------------------------------ the app
  function mount(root, opts) {
    opts = opts || {};
    if (!opts.base) throw new Error("AtlasAgentUI.mount: opts.base is required");
    var api = client(opts.base, opts.csrf);
    var S = { boot: null, chatId: null, title: "", messages: [], files: [], report: false, talk: false, listening: false, speaking: false, readOnly: false, history: { scope: "mine", kind: "all", q: "", user: "" } };
    var R = {}; // DOM refs
    var N = function () { return (S.boot && S.boot.agent.name) || "Agent"; };
    // What the person opened or hid (rail, each section, suggestions, What I noticed), kept per page.
    var LKEY = "atlas-agent-ui:layout:" + opts.base;
    var L = (function () { try { return JSON.parse(global.localStorage.getItem(LKEY)) || {}; } catch (e) { return {}; } })();
    L.secs = L.secs || {};
    function saveLayout() { try { global.localStorage.setItem(LKEY, JSON.stringify(L)); } catch (e) { /* private mode */ } }
    function narrow() { return opts.embed || (global.matchMedia && global.matchMedia("(max-width: 900px)").matches); }
    function toggleRail() {
      if (narrow()) { root.classList.toggle("aui-rail-open"); return; }
      L.railHidden = !L.railHidden; saveLayout(); paintLayout();
    }
    function paintLayout() {
      root.classList.toggle("aui-rail-hidden", !!L.railHidden && !narrow());
      if (R.railBtn) { var shown = narrow() ? root.classList.contains("aui-rail-open") : !L.railHidden; R.railBtn.setAttribute("aria-expanded", String(shown)); R.railBtn.title = shown ? "Hide side panel" : "Show side panel"; R.railBtn.setAttribute("aria-label", R.railBtn.title); }
      if (R.suggest) { R.suggest.hidden = !!L.suggestHidden; R.suggestBtn.textContent = L.suggestHidden ? "Show suggestions ▸" : "Hide suggestions ▾"; R.suggestBtn.setAttribute("aria-expanded", String(!L.suggestHidden)); }
      if (R.noticed) R.noticed.classList.toggle("aui-collapsed", !!L.noticedHidden);
    }
    // The page fills the window below wherever the portal puts it, so the composer is always on screen.
    function fit() {
      if (opts.embed || opts.fit === false || !root.isConnected) return;
      var top = root.getBoundingClientRect().top + (global.scrollY || 0);
      root.style.minHeight = "420px";
      root.style.height = Math.max(420, global.innerHeight - top - (opts.fitBottom == null ? 12 : opts.fitBottom)) + "px";
    }

    clear(root);
    root.classList.add("aui");
    if (opts.embed) root.classList.add("aui-embed");
    portalFont(root);
    root.appendChild(h("div", { class: "aui-loading", text: "Loading…" }));

    // ---------------- toast + modal
    function toast(msg, tone) {
      var t = h("div", { class: "aui-toast aui-" + (tone || "info"), role: "status", text: msg });
      root.appendChild(t);
      setTimeout(function () { t.remove(); }, 4500);
    }
    function fail(err) { toast(err && err.message ? err.message : String(err), "error"); }
    function modal(o) {
      return new Promise(function (resolve) {
        var note = o.note ? h("textarea", { class: "aui-input", rows: 3, maxlength: 500, placeholder: o.notePlaceholder || "", "aria-label": o.noteLabel || "Note" }) : null;
        var input = o.input ? h("input", { class: "aui-input", value: o.value || "", maxlength: 200, "aria-label": o.inputLabel || o.title }) : null;
        function close(v) { back.remove(); document.removeEventListener("keydown", esc); resolve(v); }
        function esc(e) { if (e.key === "Escape") close(null); }
        var ok = h("button", { class: "aui-btn aui-primary" + (o.danger ? " aui-danger" : ""), type: "button", text: o.ok || "OK", onclick: function () { close({ note: note ? note.value.trim() : "", value: input ? input.value.trim() : "" }); } });
        var back = h("div", { class: "aui-modal-back", onclick: function (e) { if (e.target === back) close(null); } },
          h("div", { class: "aui-modal", role: "dialog", "aria-modal": "true", "aria-label": o.title },
            h("h3", { text: o.title }),
            o.text ? h("p", { class: "aui-muted", text: o.text }) : null,
            o.noteLabel ? h("label", { class: "aui-label", text: o.noteLabel }) : null,
            note, input,
            h("div", { class: "aui-row aui-end" }, h("button", { class: "aui-btn", type: "button", text: "Cancel", onclick: function () { close(null); } }), ok)));
        root.appendChild(back);
        document.addEventListener("keydown", esc);
        (note || input || ok).focus();
      });
    }

    // ---------------- section pages
    // Every section (Waiting, Inbox, Missions, Workflows, Activity, History, Memory, What I can do,
    // What I noticed) opens as a full page in place of the chat, picked from the one menu bar (R.nav).
    function drawer(title, build, id) {
      closeDrawer(true);
      var body = h("div", { class: "aui-drawer-body aui-page-body" });
      var pg = h("section", { class: "aui-page", role: "region", "aria-label": title },
        h("div", { class: "aui-page-head" },
          h("button", { class: "aui-btn aui-sm", type: "button", text: "← Back to chat", onclick: function () { closeDrawer(); } }),
          h("h2", { text: title })),
        body);
      R.drawer = pg; S.view = id || "";
      R.center.appendChild(pg);
      root.classList.add("aui-viewing");
      paintNav(); setUrl(S.view);
      build(body);
      if (pg.scrollTo) pg.scrollTo(0, 0);
    }
    function closeDrawer(keep) {
      if (R.drawer) { R.drawer.remove(); R.drawer = null; }
      if (keep) return;
      S.view = ""; root.classList.remove("aui-viewing", "aui-rail-open"); paintNav(); setUrl("");
    }
    // Section addresses. With boot.features.pages the portal serves every section at its own path
    // (<agent page>/workflows, /missions, …); otherwise the section rides in ?open=<id>.
    function usePaths() { return !opts.embed && !!((S.boot && S.boot.features) || {}).pages; }
    function pageRoot() {
      var p = (global.location && global.location.pathname || "/").replace(/\/+$/, "");
      var m = p.match(/\/([a-z-]+)$/);
      if (m && SLUG_TO_ID.hasOwnProperty(m[1])) p = p.slice(0, -m[0].length);
      return p || "/";
    }
    function viewFromPath() {
      var m = (global.location && global.location.pathname || "").replace(/\/+$/, "").match(/\/([a-z-]+)$/);
      return m && SLUG_TO_ID.hasOwnProperty(m[1]) ? SLUG_TO_ID[m[1]] : "";
    }
    function hrefFor(view) {
      if (usePaths()) return pageRoot().replace(/\/$/, "") + (view ? "/" + ID_TO_SLUG[view] : "") || "/";
      return view ? "?open=" + view : "?";
    }
    function setUrl(view) {
      if (opts.embed || !global.history || !global.history.replaceState) return;
      try {
        var u = new URL(global.location.href);
        u.searchParams.delete("focus");
        if (usePaths()) { u.searchParams.delete("open"); u.pathname = hrefFor(view); }
        else if (view) u.searchParams.set("open", view); else u.searchParams.delete("open");
        global.history.replaceState(global.history.state, "", u.pathname + u.search + u.hash);
      } catch (e) { /* old browser */ }
    }
    // The menu bar: the same items, in the same order, on every agent page.
    function navItems() {
      var b = S.boot, f = b.features || {};
      return [
        ["chat", "chat", "Chat", function () { closeDrawer(); }],
        ["waiting", "waiting", "Waiting for you", function () { openWaiting(); }, R.wait],
        f.inbox ? ["inbox", "inbox", "Inbox", openInbox, R.inbox] : null,
        ["missions", "missions", "Missions", openMissions, R.miss],
        f.automations ? ["automations", "automations", "Workflows", openAutomations, R.auto] : null,
        ["activity", "activity", "Activity", openActivity, R.act],
        ["history", "history", "History", openHistory, null],
        ["memory", "memory", "Memory", openMemory, R.mem],
        ["noticed", "noticed", "What I noticed", function () { openNoticed(false); }],
        (b.catalogue || []).length ? ["catalogue", "catalogue", "What I can do", openCatalogue] : null,
      ].filter(Boolean);
    }
    function buildNav() {
      R.nav = h("nav", { class: "aui-nav", "aria-label": N() + " sections" });
      R.navBtns = {};
      navItems().forEach(function (it) {
        var a = h("a", { class: "aui-nav-item", href: hrefFor(it[0] === "chat" ? "" : it[0]), "data-nav": it[0], title: it[2], onclick: function (e) {
          if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return; // new tab keeps working
          e.preventDefault(); it[3]();
        } }, h("span", { class: "aui-nav-icon", "aria-hidden": "true" }, icon(it[1])), h("span", { class: "aui-nav-label", text: it[2] }));
        if (it[4] && it[4].count) a.appendChild(it[4].count); // the count the section refresh writes
        R.navBtns[it[0]] = a;
        R.nav.appendChild(a);
      });
      paintNav();
      return R.nav;
    }
    function paintNav() {
      if (!R.navBtns) return;
      var cur = S.view || "chat";
      Object.keys(R.navBtns).forEach(function (k) {
        var on = k === cur;
        R.navBtns[k].classList.toggle("aui-on", on);
        if (on) R.navBtns[k].setAttribute("aria-current", "page"); else R.navBtns[k].removeAttribute("aria-current");
      });
    }

    // ---------------- proposals (shared card)
    function proposalCard(p, o) {
      o = o || {};
      var badges = h("div", { class: "aui-badges" },
        h("span", { class: "aui-badge", text: CATEGORY[p.category] || "Change" }),
        p.audience === "external" ? h("span", { class: "aui-badge aui-warn", text: "Reaches people outside staff" }) : p.audience === "unknown" ? h("span", { class: "aui-badge", text: "Audience not stated" }) : null,
        p.count != null ? h("span", { class: "aui-badge", text: plural(p.count, "record") }) : null,
        h("span", { class: "aui-badge" + (p.reversible ? " aui-ok" : ""), text: p.reversible ? "Can be undone" : "Can't be undone" }),
        p.agentOriginated ? h("span", { class: "aui-badge", text: N() + " prepared this" }) : null,
        p.status && p.status !== "proposed" ? h("span", { class: "aui-badge aui-st-" + p.status, text: STATUS[p.status] || p.status }) : null);
      var changes = (p.preview && p.preview.changes) || [];
      var lines = (p.preview && p.preview.lines) || [];
      var card = h("div", { class: "aui-proposal", "data-id": p.id },
        h("div", { class: "aui-proposal-title", text: p.title || "Proposed change" }),
        badges,
        p.summary ? h("p", { text: p.summary }) : null,
        p.evidence ? h("p", { class: "aui-muted" }, h("strong", { text: "Why: " }), p.evidence) : null,
        changes.length ? h("table", { class: "aui-table aui-small" },
          h("thead", {}, h("tr", {}, ["Record", "Field", "Now", "After"].map(function (c) { return h("th", { text: c }); }))),
          h("tbody", {}, changes.map(function (c) { return h("tr", {}, h("td", { text: c.record }), h("td", { text: c.field }), h("td", { class: "aui-muted", text: c.from || "—" }), h("td", { text: c.to })); }))) : null,
        lines.length ? h("ul", { class: "aui-lines" }, lines.map(function (l) { return h("li", { text: l }); })) : null,
        h("div", { class: "aui-row aui-muted aui-small" },
          p.requestedBy && !p.agentOriginated ? h("span", { text: "Asked by " + (p.requestedBy.name || p.requestedBy.email || "") }) : null,
          p.createdAt ? h("span", { text: when(p.createdAt) }) : null,
          p.expiresAt && p.status === "proposed" ? h("span", { text: "Expires " + when(p.expiresAt) }) : null,
          safeUrl(p.url) ? h("a", { href: safeUrl(p.url), text: "Open" }) : null),
        (p.decision && p.decision.note) || p.note ? h("p", { class: "aui-muted" }, "“" + ((p.decision && p.decision.note) || p.note) + "”") : null);
      if (p.status === "proposed" && p.canDecide !== false && o.onDecide) {
        card.appendChild(h("div", { class: "aui-row" },
          h("button", { class: "aui-btn aui-primary", type: "button", text: o.approveLabel || "Confirm", onclick: function () { o.onDecide(p, true, card); } }),
          h("button", { class: "aui-btn", type: "button", text: o.rejectLabel || "Cancel", onclick: function () { o.onDecide(p, false, card); } })));
      } else if (p.status === "proposed" && p.canDecide === false) {
        card.appendChild(h("p", { class: "aui-muted aui-small", text: "Waiting for someone who may decide it." }));
      }
      return card;
    }
    function decideProposal(p, approve, card, viaInbox) {
      var go = function (note) {
        var path = viaInbox ? "/waiting/" + enc(p.id) + (approve ? "/approve" : "/reject") : "/proposals/" + enc(p.id) + (approve ? "/confirm" : "/cancel");
        card.classList.add("aui-busy");
        return api.post(path, viaInbox ? { note: note || "" } : note ? { note: note } : {}).then(function (r) {
          var np = r.proposal || Object.assign({}, p, { status: approve ? "done" : "cancelled" });
          var fresh = proposalCard(np, {});
          card.replaceWith(fresh);
          if (r.result && r.result.summary) toast(r.result.summary, r.result.status === "failed" ? "error" : "ok");
          else toast(approve ? "Done." : N() + " won't do it.", "ok");
          refreshWaiting(); refreshActivity(); refreshUsage();
        }).catch(function (e) { card.classList.remove("aui-busy"); fail(e); });
      };
      if (approve) return go("");
      return modal({ title: "Say no to “" + (p.title || "this change") + "”?", text: "Nothing is changed. " + N() + " is told why, so it doesn't propose the same thing again.", noteLabel: "Why? (" + N() + " learns from this)", note: true, ok: "Say no", danger: true }).then(function (r) { if (r) go(r.note); });
    }

    // ---------------- header
    function buildHeader() {
      var b = S.boot, a = b.agent;
      R.status = h("span", { class: "aui-status", role: "status" });
      R.usage = h("span", { class: "aui-usage" });
      var links = b.links || {};
      return h("header", { class: "aui-head" },
        (R.railBtn = h("button", { class: "aui-icon aui-rail-toggle", type: "button", "aria-label": "Hide side panel", "aria-expanded": "true", title: "Side panel", onclick: toggleRail }, icon("menu"))),
        h("img", { class: "aui-avatar", src: a.avatar || "", alt: "" }),
        h("div", { class: "aui-who" },
          h("div", { class: "aui-name-row" }, h("span", { class: "aui-name", text: a.name })),
          // v1.9: the agent's full name is its tagline everywhere (AILA — ATLAS Intelligent Lead Assistant).
          (a.meaning || a.tagline) ? h("div", { class: "aui-tagline", title: a.tagline && a.meaning ? a.tagline : null, text: a.meaning || a.tagline }) : null),
        R.status, R.usage,
        h("div", { class: "aui-head-actions" },
          h("button", { class: "aui-btn", type: "button", title: "New chat", "aria-label": "New chat", onclick: newChat }, btnLabel("plus", "New chat")),
          h("button", { class: "aui-btn", type: "button", title: "Re-read " + (a.portal || "the portal") + " and update What I noticed", "aria-label": "Re-read", onclick: reRead }, btnLabel("refresh", "Re-read")),
          safeUrl(links.connect) ? h("a", { class: "aui-btn aui-head-extra", href: safeUrl(links.connect), title: "Connect AI tools", "aria-label": "Connect AI tools" }, btnLabel("link", "Connect AI tools")) : null,
          b.user.isAdmin && safeUrl(links.settings) ? h("a", { class: "aui-btn aui-head-extra", href: safeUrl(links.settings), title: "Settings", "aria-label": "Settings" }, btnLabel("settings", "Settings")) : null,
          (opts.headerActions || []).filter(function (x) { return x && x.label && typeof x.onClick === "function"; }).map(function (x) { return h("button", { class: "aui-btn", type: "button", text: String(x.label), onclick: function () { x.onClick(); } }); })));
    }
    function paintStatus(st) {
      var s = (st && st.state) || "ready";
      R.status.className = "aui-status aui-status-" + s;
      R.status.textContent = "● " + ({ ready: "Ready", basic: "Basic mode", offline: "Offline" }[s] || s);
      R.status.title = (st && st.note) || R.status.textContent.replace("● ", "");
    }
    function paintUsage(u) {
      if (!u) return;
      var q = u.questions || {}, c = u.changes || {};
      var parts = [];
      if (q.limit == null && c.limit == null) parts.push("No daily limit");
      else {
        if (q.limit != null) parts.push((q.used || 0) + " of " + q.limit + " questions today");
        if (c.limit != null) parts.push((c.used || 0) + " of " + c.limit + " changes");
      }
      R.usage.textContent = parts.join(" · ");
      R.usage.classList.toggle("aui-warn", q.limit != null && q.used >= q.limit);
    }
    function refreshUsage() { api.get("/status").then(function (r) { paintStatus(r.status); paintUsage(r.usage); }).catch(function () { paintStatus({ state: "offline", note: "Can't reach " + N() + "." }); }); }

    function openCatalogue() {
      drawer("What I can do", function (body) {
        var f = "all", q = "";
        var list = h("ul", { class: "aui-list" });
        function paint() {
          clear(list);
          (S.boot.catalogue || []).filter(function (c) { return (f === "all" || c.kind === f) && (!q || (c.name + " " + (c.text || "")).toLowerCase().indexOf(q) >= 0); }).forEach(function (c) {
            list.appendChild(h("li", { class: "aui-item" }, h("div", {}, h("strong", { text: c.name }), " ", h("span", { class: "aui-badge" + (c.kind === "change" ? " aui-warn" : ""), text: c.kind === "change" ? "Changes things" : "Just looks" })), c.text ? h("div", { class: "aui-muted aui-small", text: c.text }) : null));
          });
        }
        body.appendChild(h("div", { class: "aui-row" },
          seg([["all", "All"], ["look", "Just look"], ["change", "Change things"]], f, function (v) { f = v; paint(); }),
          h("input", { class: "aui-input", type: "search", placeholder: "Search…", "aria-label": "Search what I can do", oninput: function (e) { q = e.target.value.toLowerCase(); paint(); } })));
        body.appendChild(list);
        paint();
      }, "catalogue");
    }

    // ---------------- segmented control
    function seg(options, value, onChange, label) {
      var wrap = h("div", { class: "aui-seg", role: "radiogroup", "aria-label": label || "" });
      options.forEach(function (o) {
        var b = h("button", { type: "button", role: "radio", "aria-checked": String(o[0] === value), class: o[0] === value ? "aui-on" : "", text: o[1], disabled: o[2] ? true : null, title: o[3] || null,
          onclick: function () {
            if (b.disabled) return;
            Array.prototype.forEach.call(wrap.children, function (c) { c.classList.remove("aui-on"); c.setAttribute("aria-checked", "false"); });
            b.classList.add("aui-on"); b.setAttribute("aria-checked", "true");
            onChange(o[0]);
          } });
        b.dataset.value = o[0];
        wrap.appendChild(b);
      });
      return wrap;
    }

    // ---------------- left rail
    function section(id, title, opts2) {
      var count = h("span", { class: "aui-count" });
      var body = h("div", { class: "aui-sec-body" });
      var fold = h("button", { class: "aui-fold", type: "button" });
      function paint() { var shut = !!L.secs[id]; sec.classList.toggle("aui-collapsed", shut); body.hidden = shut; fold.textContent = shut ? "▸" : "▾"; fold.setAttribute("aria-expanded", String(!shut)); fold.setAttribute("aria-label", (shut ? "Show " : "Hide ") + title); fold.title = shut ? "Show" : "Hide"; }
      fold.onclick = function () { L.secs[id] = !L.secs[id]; saveLayout(); paint(); };
      var sec = h("section", { class: "aui-sec", "data-sec": id },
        h("div", { class: "aui-sec-head" },
          fold,
          h("button", { class: "aui-sec-title", type: "button", text: title, onclick: opts2.open }), count,
          opts2.extra || null,
          h("button", { class: "aui-link", type: "button", text: "Open", onclick: opts2.open })),
        body);
      paint();
      return { el: sec, count: count, body: body };
    }
    function buildRail() {
      var b = S.boot, f = b.features || {};
      var rail = h("aside", { class: "aui-rail", "aria-label": N() + " side panel" });
      // History
      R.hist = section("history", "History", { open: openHistory });
      R.histList = h("ul", { class: "aui-list aui-compact" });
      R.hist.body.appendChild(h("div", { class: "aui-stack" },
        f.allUsers && b.user.isAdmin ? seg([["mine", "Mine"], ["all", "All users"]], "mine", function (v) { S.history.scope = v; loadHistory(); }, "Whose chats") : null,
        seg([["all", "All"], ["agent", "Agent"], ["chat", "Chat"]], "all", function (v) { S.history.kind = v; loadHistory(); }, "Kind of chat"),
        h("input", { class: "aui-input", type: "search", placeholder: "Search conversations…", "aria-label": "Search conversations", oninput: debounce(function (e) { S.history.q = e.target.value; loadHistory(); }, 300) }),
        R.histList));
      rail.appendChild(R.hist.el);
      // Waiting for you
      R.wait = section("waiting", "Waiting for you", { open: openWaiting });
      /* in the menu bar */
      // Inbox
      if (f.inbox) { R.inbox = section("inbox", "Inbox", { open: openInbox }); /* in the menu bar */ }
      // Missions
      R.miss = section("missions", "Missions", { open: openMissions });
      /* in the menu bar */
      // Workflows
      if (f.automations) { R.auto = section("automations", "Workflows", { open: openAutomations }); /* in the menu bar */ }
      // What X did
      R.act = section("activity", "What " + N() + " did", { open: openActivity, extra: h("button", { class: "aui-link", type: "button", text: "Refresh", onclick: function () { refreshActivity(); } }) });
      /* in the menu bar */
      // Memory
      R.mem = section("memory", "What I remember", { open: openMemory });
      R.mem.body.appendChild(h("p", { class: "aui-muted aui-small", text: "What you taught " + N() + ", and its memory of the data." }));
      /* in the menu bar */
      return rail;
    }
    // One search / filter / sort bar for every section page (the same controls on every agent).
    // cfg: { id, label, text(item) → searchable string, filters: [[key, label, pred]], sorts: [[key, label, cmp]], onChange }
    // The choice is kept per section (layout prefs). apply(items) returns the visible items, in order.
    function listTools(cfg) {
      L.tools = L.tools || {};
      var st = L.tools[cfg.id] = Object.assign({ q: "", f: (cfg.filters || [])[0] ? cfg.filters[0][0] : "", s: (cfg.sorts || [])[0] ? cfg.sorts[0][0] : "" }, L.tools[cfg.id] || {});
      if (cfg.filters && !cfg.filters.some(function (x) { return x[0] === st.f; })) st.f = cfg.filters[0][0];
      if (cfg.sorts && !cfg.sorts.some(function (x) { return x[0] === st.s; })) st.s = cfg.sorts[0][0];
      var count = h("span", { class: "aui-muted aui-small aui-tools-count", role: "status" });
      var bar = h("div", { class: "aui-tools" },
        cfg.text ? h("input", { class: "aui-input aui-tools-q", type: "search", value: st.q, placeholder: "Search " + (cfg.label || "") + "…", "aria-label": "Search " + (cfg.label || ""), oninput: debounce(function (e) { st.q = e.target.value; saveLayout(); cfg.onChange(); }, 200) }) : null,
        (cfg.filters || []).length > 1 ? seg(cfg.filters.map(function (x) { return [x[0], x[1]]; }), st.f, function (v) { st.f = v; saveLayout(); cfg.onChange(); }, "Show") : null,
        (cfg.sorts || []).length > 1 ? h("label", { class: "aui-tools-sort aui-small" }, "Sort ", h("select", { class: "aui-input", "aria-label": "Sort " + (cfg.label || ""), onchange: function (e) { st.s = e.target.value; saveLayout(); cfg.onChange(); } }, cfg.sorts.map(function (x) { return h("option", { value: x[0], text: x[1], selected: x[0] === st.s ? true : null }); }))) : null,
        count);
      function apply(items) {
        var q = st.q.trim().toLowerCase();
        var f = (cfg.filters || []).filter(function (x) { return x[0] === st.f; })[0];
        var so = (cfg.sorts || []).filter(function (x) { return x[0] === st.s; })[0];
        var out = (items || []).filter(function (it) { return (!f || !f[2] || f[2](it)) && (!q || String(cfg.text ? cfg.text(it) : "").toLowerCase().indexOf(q) >= 0); });
        if (so && so[2]) out = out.slice().sort(so[2]);
        count.textContent = (items || []).length ? out.length + " of " + (items || []).length : "";
        return out;
      }
      return { el: bar, apply: apply, state: st };
    }
    function byTime(key, dir) { return function (a, b) { var x = Date.parse(a[key]) || 0, y = Date.parse(b[key]) || 0; return dir * (y - x); }; }
    function byText(key) { return function (a, b) { return String(a[key] || "").localeCompare(String(b[key] || "")); }; }
    function noMatch(list, items, shown) { if (items.length && !shown.length) emptyLine(list, "Nothing matches the search or filter."); }
    function debounce(fn, ms) { var t; return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; }
    function emptyLine(el, text) { clear(el).appendChild(h("li", { class: "aui-muted aui-small", text: text })); }

    function loadHistory() {
      return api.get("/history" + qs({ scope: S.history.scope, kind: S.history.kind, q: S.history.q, user: S.history.user })).then(function (r) {
        var items = r.items || [];
        R.hist.count.textContent = items.length ? String(items.length) : "";
        if (!items.length) return emptyLine(R.histList, S.history.q ? "No conversation matches." : "Your conversations appear here.");
        clear(R.histList);
        items.slice(0, 8).forEach(function (c) { R.histList.appendChild(historyRow(c, false)); });
      }).catch(function (e) { emptyLine(R.histList, e.message); });
    }
    function historyRow(c, full) {
      var row = h("li", { class: "aui-item aui-hist" + (c.id === S.chatId ? " aui-current" : "") },
        h("button", { class: "aui-hist-open", type: "button", onclick: function () { openChat(c.id); closeDrawer(); } },
          h("span", { class: "aui-hist-title", text: (c.pinned ? "📌 " : "") + (c.title || "Untitled chat") }),
          h("span", { class: "aui-muted aui-small", text: [c.kind === "agent" ? "Agent" : c.kind === "chat" ? "Chat" : c.kind, c.count ? plural(c.count, "message") : "", when(c.at), c.user && c.user.name ? c.user.name : ""].filter(Boolean).join(" · ") })));
      if (full && !c.user) {
        row.appendChild(h("div", { class: "aui-row aui-small" },
          h("button", { class: "aui-link", type: "button", text: "Rename", onclick: function () { modal({ title: "Rename chat", input: true, value: c.title, ok: "Save" }).then(function (r) { if (r && r.value) api.patch("/history/" + enc(c.id), { title: r.value }).then(function () { loadHistory(); openHistory(); }).catch(fail); }); } }),
          h("button", { class: "aui-link", type: "button", text: c.pinned ? "Unpin" : "Pin", onclick: function () { api.patch("/history/" + enc(c.id), { pinned: !c.pinned }).then(function () { loadHistory(); openHistory(); }).catch(fail); } }),
          h("button", { class: "aui-link aui-danger-text", type: "button", text: "Delete", onclick: function () { modal({ title: "Delete this chat?", text: "It is removed for good.", ok: "Delete", danger: true }).then(function (r) { if (r) api.del("/history/" + enc(c.id)).then(function () { if (c.id === S.chatId) newChat(); loadHistory(); openHistory(); }).catch(fail); }); } })));
      }
      return row;
    }
    function openHistory() {
      drawer("History", function (body) {
        var list = h("ul", { class: "aui-list" });
        body.appendChild(h("p", { class: "aui-muted aui-small", text: S.boot.retentionDays ? "Chats are kept " + S.boot.retentionDays + " days." : "" }));
        body.appendChild(list);
        api.get("/history" + qs({ scope: S.history.scope, kind: S.history.kind, q: S.history.q, user: S.history.user })).then(function (r) {
          if (r.users && r.users.length && S.history.scope === "all") {
            var sel = h("select", { class: "aui-input", "aria-label": "Person", onchange: function (e) { S.history.user = e.target.value; loadHistory(); openHistory(); } }, h("option", { value: "", text: "Every user" }), r.users.map(function (u) { return h("option", { value: u.id, text: u.name, selected: String(u.id) === String(S.history.user) ? true : null }); }));
            body.insertBefore(sel, list);
          }
          var all = r.items || [];
          var tools = listTools({ id: "history", label: "conversations", text: function (c) { return [c.title, c.user && c.user.name].join(" "); },
            filters: [["all", "All"], ["agent", "Agent", function (c) { return c.kind === "agent"; }], ["chat", "Chat", function (c) { return c.kind === "chat"; }], ["pinned", "Pinned", function (c) { return !!c.pinned; }]],
            sorts: [["new", "Newest first", byTime("at", 1)], ["old", "Oldest first", byTime("at", -1)], ["title", "Title A–Z", byText("title")]],
            onChange: paintList });
          body.insertBefore(tools.el, list);
          function paintList() {
            clear(list);
            if (!all.length) return emptyLine(list, "No conversations yet.");
            var shown = tools.apply(all);
            shown.forEach(function (c) { list.appendChild(historyRow(c, true)); });
            noMatch(list, all, shown);
          }
          paintList();
        }).catch(function (e) { emptyLine(list, e.message); });
      }, "history");
    }

    function refreshWaiting() {
      return api.get("/waiting?status=waiting").then(function (r) {
        var items = r.items || [];
        R.wait.count.textContent = String(items.length);
        R.wait.count.classList.toggle("aui-hot", items.length > 0);
        var ul = h("ul", { class: "aui-list aui-compact" });
        if (!items.length) ul.appendChild(h("li", { class: "aui-muted aui-small", text: "Nothing waiting for approval." }));
        items.slice(0, 3).forEach(function (p) { ul.appendChild(h("li", { class: "aui-item" }, h("button", { class: "aui-hist-open", type: "button", onclick: openWaiting }, h("span", { class: "aui-hist-title", text: p.title }), h("span", { class: "aui-muted aui-small", text: (CATEGORY[p.category] || "Change") + " · " + when(p.createdAt) })))); });
        clear(R.wait.body).appendChild(ul);
      }).catch(function (e) { clear(R.wait.body).appendChild(h("p", { class: "aui-muted aui-small", text: e.message })); });
    }
    function openWaiting(focusId) {
      if (typeof focusId !== "string") focusId = null;
      drawer("Waiting for you", function (body) {
        var status = "waiting", q = "";
        var list = h("div", { class: "aui-stack" });
        function paint() {
          clear(list).appendChild(h("p", { class: "aui-muted", text: "Loading…" }));
          api.get("/waiting" + qs({ status: status, q: q })).then(function (r) {
            clear(list);
            if (!(r.items || []).length) { tools.apply([]); return list.appendChild(h("p", { class: "aui-muted", text: status === "waiting" ? "Nothing is waiting for you. When " + N() + " prepares a change that needs a person, it appears here first." : "Nothing decided yet." })); }
            var shown = tools.apply(r.items);
            if (!shown.length) list.appendChild(h("p", { class: "aui-muted", text: "Nothing matches the filter." }));
            shown.forEach(function (p) { var c = proposalCard(p, { approveLabel: "Approve", rejectLabel: "Say no", onDecide: function (pp, ok, card) { decideProposal(pp, ok, card, true); } }); if (focusId && String(p.id) === focusId) { c.classList.add("aui-focus"); setTimeout(function () { if (c.scrollIntoView) c.scrollIntoView({ block: "center" }); }, 0); } list.appendChild(c); });
          }).catch(function (e) { clear(list).appendChild(h("p", { class: "aui-error", text: e.message })); });
        }
        var tools = listTools({ id: "waiting", label: "approvals",
          filters: [["all", "Every kind"]].concat(Object.keys(CATEGORY).map(function (k) { return [k, CATEGORY[k], function (p) { return p.category === k; }]; })),
          sorts: [["new", "Newest first", byTime("createdAt", 1)], ["old", "Oldest first", byTime("createdAt", -1)], ["count", "Most records", function (a, b) { return (b.count || 0) - (a.count || 0); }], ["title", "Title A–Z", byText("title")]],
          onChange: paint });
        body.appendChild(h("div", { class: "aui-row" }, seg([["waiting", "Waiting for you"], ["decided", "Already decided"]], status, function (v) { status = v; paint(); }),
          h("input", { class: "aui-input", type: "search", placeholder: "Search…", "aria-label": "Search approvals", oninput: debounce(function (e) { q = e.target.value; paint(); }, 300) })));
        body.appendChild(tools.el);
        body.appendChild(list);
        paint();
      }, "waiting");
    }

    function refreshInbox() {
      if (!R.inbox) return;
      return api.get("/inbox?status=todo").then(function (r) {
        R.inbox.count.textContent = r.unread ? String(r.unread) : "";
        R.inbox.count.classList.toggle("aui-hot", r.unread > 0);
        var ul = h("ul", { class: "aui-list aui-compact" });
        if (!(r.items || []).length) ul.appendChild(h("li", { class: "aui-muted aui-small", text: "Nothing new." }));
        (r.items || []).slice(0, 3).forEach(function (m) { ul.appendChild(h("li", { class: "aui-item" + (m.read ? "" : " aui-unread") }, h("button", { class: "aui-hist-open", type: "button", onclick: openInbox }, h("span", { class: "aui-hist-title", text: m.title }), h("span", { class: "aui-muted aui-small", text: when(m.at) })))); });
        clear(R.inbox.body).appendChild(ul);
      }).catch(function () {});
    }
    function openInbox() {
      drawer("Inbox", function (body) {
        var status = "todo";
        var list = h("ul", { class: "aui-list" });
        function paint() {
          api.get("/inbox" + qs({ status: status })).then(function (r) {
            clear(list);
            if (!(r.items || []).length) { tools.apply([]); return emptyLine(list, "Nothing here."); }
            var shown = tools.apply(r.items);
            noMatch(list, r.items, shown);
            shown.forEach(function (m) {
              list.appendChild(h("li", { class: "aui-item" + (m.read ? "" : " aui-unread") },
                h("strong", { text: m.title }), h("div", { class: "aui-muted aui-small", text: when(m.at) }),
                m.text ? h("div", { class: "aui-md" }, md(m.text)) : null,
                h("div", { class: "aui-row aui-small" }, safeUrl(m.url) ? h("a", { href: safeUrl(m.url), text: "Open" }) : null,
                  !m.read ? h("button", { class: "aui-link", type: "button", text: "Mark read", onclick: function () { api.post("/inbox/" + enc(m.id) + "/read").then(function () { paint(); refreshInbox(); }).catch(fail); } }) : null)));
            });
          }).catch(function (e) { emptyLine(list, e.message); });
        }
        var tools = listTools({ id: "inbox", label: "inbox", text: function (m) { return m.title + " " + (m.text || ""); },
          filters: [["all", "All"], ["unread", "Unread", function (m) { return !m.read; }], ["read", "Read", function (m) { return !!m.read; }]],
          sorts: [["new", "Newest first", byTime("at", 1)], ["old", "Oldest first", byTime("at", -1)], ["title", "Title A–Z", byText("title")]],
          onChange: paint });
        body.appendChild(seg([["todo", "To do"], ["done", "Done"], ["all", "Everything"]], status, function (v) { status = v; paint(); }));
        body.appendChild(tools.el);
        body.appendChild(list);
        paint();
      }, "inbox");
    }

    function missionRow(m, full) {
      var row = h("li", { class: "aui-item aui-mission" },
        h("div", { class: "aui-row" }, h("span", { class: "aui-pill" + (m.on ? " aui-ok" : ""), text: m.on ? "On" : "Off" }), h("strong", { text: m.name })),
        h("div", { class: "aui-muted aui-small", text: [m.scheduleText || m.schedule, m.mayPrepare ? "may prepare changes" : "reports only", m.onlyWhenAlert ? "only when something new" : m.onlyWhenAlert === false ? "sends every run" : "", m.nextAt && m.on ? "next " + when(m.nextAt) : "", m.lastRun && m.lastRun.at ? "last " + when(m.lastRun.at) + (m.lastRun.status ? " (" + m.lastRun.status + ")" : "") : ""].filter(Boolean).join(" · ") }),
        full && m.lastRun && m.lastRun.summary ? h("div", { class: "aui-small aui-md" }, md(m.lastRun.summary)) : null,
        h("div", { class: "aui-row aui-small" },
          h("button", { class: "aui-btn aui-sm", type: "button", text: "Run now", onclick: function (e) { var b = e.target; b.disabled = true; api.post("/missions/" + enc(m.id) + "/run").then(function (r) { toast((r.result && r.result.summary) || "“" + m.name + "” ran.", "ok"); refreshMissions(); refreshInbox(); refreshWaiting(); refreshActivity(); }).catch(fail).then(function () { b.disabled = false; }); } }),
          m.canEdit !== false ? h("button", { class: "aui-btn aui-sm", type: "button", text: m.on ? "Pause" : "Resume", onclick: function () { api.post("/missions/" + enc(m.id) + (m.on ? "/off" : "/on")).then(function () { refreshMissions(); if (full) openMissions(); }).catch(fail); } }) : null,
          full && m.canEdit !== false ? h("button", { class: "aui-link", type: "button", text: "Edit", onclick: function () { missionForm(m); } }) : null,
          full && m.canEdit !== false ? h("button", { class: "aui-link aui-danger-text", type: "button", text: "Delete", onclick: function () { modal({ title: "Delete “" + m.name + "”?", ok: "Delete", danger: true }).then(function (r) { if (r) api.del("/missions/" + enc(m.id)).then(function () { refreshMissions(); openMissions(); }).catch(fail); }); } }) : null));
      return row;
    }
    function refreshMissions() {
      return api.get("/missions").then(function (r) {
        S.missions = r;
        var items = r.items || [];
        R.miss.count.textContent = items.length ? items.filter(function (m) { return m.on; }).length + "/" + items.length : "";
        var ul = h("ul", { class: "aui-list aui-compact" });
        if (!items.length) ul.appendChild(h("li", { class: "aui-muted aui-small", text: "No missions yet. ＋ New starts one from a template." }));
        items.slice(0, 4).forEach(function (m) { ul.appendChild(missionRow(m, false)); });
        clear(R.miss.body).appendChild(ul);
      }).catch(function (e) { clear(R.miss.body).appendChild(h("p", { class: "aui-muted aui-small", text: e.message })); });
    }
    function openMissions() {
      drawer("Missions", function (body) {
        body.appendChild(h("p", { class: "aui-muted aui-small", text: "Questions " + N() + " answers for you on a schedule (India time). A mission that may prepare changes puts them in Waiting for you — nothing changes until a person approves." }));
        if (!S.missions || S.missions.canCreate !== false) body.appendChild(h("button", { class: "aui-btn aui-primary", type: "button", text: "＋ New mission", onclick: function () { missionForm(null); } }));
        var list = h("ul", { class: "aui-list" });
        body.appendChild(list);
        api.get("/missions").then(function (r) {
          var all = r.items || [];
          var tools = listTools({ id: "missions", label: "missions", text: function (m) { return [m.name, m.prompt, m.scheduleText || m.schedule].join(" "); },
            filters: [["all", "All"], ["on", "On", function (m) { return !!m.on; }], ["off", "Off", function (m) { return !m.on; }], ["prep", "May prepare changes", function (m) { return !!m.mayPrepare; }], ["fail", "Last run failed", function (m) { return !!(m.lastRun && /fail|error/i.test(m.lastRun.status || "")); }]],
            sorts: [["name", "Name A–Z", byText("name")], ["next", "Next run", function (a, b) { return (Date.parse(a.nextAt) || Infinity) - (Date.parse(b.nextAt) || Infinity); }], ["last", "Last run", function (a, b) { return (Date.parse((b.lastRun || {}).at) || 0) - (Date.parse((a.lastRun || {}).at) || 0); }], ["on", "On first", function (a, b) { return (b.on ? 1 : 0) - (a.on ? 1 : 0); }]],
            onChange: paintList });
          body.insertBefore(tools.el, list);
          function paintList() {
            clear(list);
            if (!all.length) return emptyLine(list, "No missions yet.");
            var shown = tools.apply(all);
            shown.forEach(function (m) { list.appendChild(missionRow(m, true)); });
            noMatch(list, all, shown);
          }
          paintList();
          if ((r.templates || []).length && r.canCreate !== false) {
            body.appendChild(h("h4", { text: "Start from a template" }));
            var tl = h("ul", { class: "aui-list" });
            r.templates.forEach(function (t) { tl.appendChild(h("li", { class: "aui-item" }, h("strong", { text: t.name }), t.text ? h("div", { class: "aui-muted aui-small", text: t.text }) : null, h("button", { class: "aui-btn aui-sm", type: "button", text: "Add", onclick: function () { api.post("/missions", { templateId: t.id }).then(function () { toast("Mission added.", "ok"); refreshMissions(); openMissions(); }).catch(fail); } }))); });
            body.appendChild(tl);
          }
        }).catch(function (e) { emptyLine(list, e.message); });
      }, "missions");
    }
    // boot.schedules: [{ value, text }] — only the schedules this portal supports; default SCHEDULES.
    function schedules() {
      var own = (S.boot.schedules || []).filter(function (x) { return x && x.value; }).map(function (x) { return [String(x.value), String(x.text || x.value)]; });
      return own.length ? own : SCHEDULES;
    }
    function missionForm(m) {
      drawer(m ? "Edit mission" : "New mission", function (body) {
        var name = h("input", { class: "aui-input", maxlength: 120, value: m ? m.name : "", "aria-label": "Name" });
        var prompt = h("textarea", { class: "aui-input", rows: 4, maxlength: (S.boot.limits && S.boot.limits.missionChars) || 4000, "aria-label": "What should " + N() + " do?", placeholder: "e.g. Every morning, list leads untouched for 24 hours by counsellor" });
        prompt.value = m ? m.prompt || "" : "";
        var list = schedules(), cur = m ? m.schedule : (list.some(function (s) { return s[0] === "daily 07:00"; }) ? "daily 07:00" : list[0][0]);
        var sched = h("select", { class: "aui-input", "aria-label": "When" }, list.map(function (s) { return h("option", { value: s[0], text: s[1], selected: s[0] === cur ? true : null }); }));
        if (m && !list.some(function (s) { return s[0] === cur; })) sched.appendChild(h("option", { value: cur, text: m.scheduleText || cur, selected: true }));
        var may = h("input", { type: "checkbox", checked: m && m.mayPrepare ? true : null });
        var quiet = h("input", { type: "checkbox", checked: !m || m.onlyWhenAlert !== false ? true : null });
        body.appendChild(h("div", { class: "aui-stack" },
          h("label", { class: "aui-label", text: "Name" }), name,
          h("label", { class: "aui-label", text: "What should " + N() + " do?" }), prompt,
          h("label", { class: "aui-label", text: "When (India time)" }), sched,
          h("label", { class: "aui-check" }, may, " May prepare changes (they wait in Waiting for you)"),
          h("label", { class: "aui-check" }, quiet, " Only send when something new is found (a run that finds nothing sends nothing)"),
          h("div", { class: "aui-row aui-end" },
            h("button", { class: "aui-btn", type: "button", text: "Cancel", onclick: openMissions }),
            h("button", { class: "aui-btn aui-primary", type: "button", text: "Save", onclick: function () {
              var data = { name: name.value.trim(), prompt: prompt.value.trim(), schedule: sched.value, mayPrepare: may.checked, onlyWhenAlert: quiet.checked };
              if (!data.name || !data.prompt) return toast("Give it a name and say what it should do.", "error");
              (m ? api.patch("/missions/" + enc(m.id), data) : api.post("/missions", data)).then(function () { toast("Saved.", "ok"); refreshMissions(); openMissions(); }).catch(fail);
            } }))));
        name.focus();
      }, "missions");
    }

    function refreshAutomations() {
      if (!R.auto) return;
      return api.get("/automations").then(function (r) {
        R.auto.count.textContent = (r.active || 0) + "/" + (r.total || 0);
        var ul = h("ul", { class: "aui-list aui-compact" });
        if (!(r.items || []).length) ul.appendChild(h("li", { class: "aui-muted aui-small", text: "Nothing runs by itself yet." }));
        (r.items || []).slice(0, 3).forEach(function (a) { ul.appendChild(h("li", { class: "aui-item" }, h("span", { class: "aui-pill" + (a.on ? " aui-ok" : ""), text: a.on ? "On" : "Off" }), " ", a.name)); });
        clear(R.auto.body).appendChild(ul);
      }).catch(function () {});
    }
    function openAutomations() {
      drawer("Workflows", function (body) {
        var list = h("ul", { class: "aui-list" });
        body.appendChild(h("div", { class: "aui-row" },
          h("button", { class: "aui-btn aui-primary", type: "button", text: "＋ New workflow", onclick: function () { workflowForm(); } }),
          safeUrl((S.boot.links || {}).workflows) ? h("a", { class: "aui-btn", href: safeUrl(S.boot.links.workflows), text: "Open the workflow builder" }) : null));
        body.appendChild(list);
        api.get("/automations").then(function (r) {
          var countLine = h("p", { class: "aui-muted", text: (r.active || 0) + " of " + (r.total || 0) + " automations are on." });
          body.insertBefore(countLine, list);
          var all = r.items || [];
          var tools = listTools({ id: "automations", label: "workflows", text: function (a) { return [a.name, a.trigger, a.text].join(" "); },
            filters: [["all", "All"], ["on", "On", function (a) { return !!a.on; }], ["off", "Off", function (a) { return !a.on; }]],
            sorts: [["name", "Name A–Z", byText("name")], ["on", "On first", function (a, b) { return (b.on ? 1 : 0) - (a.on ? 1 : 0); }], ["trigger", "Trigger", byText("trigger")]],
            onChange: paintList });
          body.insertBefore(tools.el, list);
          function paintList() {
            clear(list);
            if (!all.length) return emptyLine(list, "No workflows yet. ＋ New workflow describes one in your own words; " + N() + " prepares it as a draft for you to approve.");
            var shown = tools.apply(all);
            shown.forEach(function (a) {
              // canToggle: the portal lets this person switch it here (POST /automations/:id/on|off).
              var sw = a.canToggle ? h("button", { class: "aui-btn aui-sm" + (a.on ? "" : " aui-primary"), type: "button", text: a.on ? "Switch off" : "Switch on", "aria-label": (a.on ? "Switch off " : "Switch on ") + a.name, onclick: function (e) {
                var b = e.target, want = !a.on; b.disabled = true;
                api.post("/automations/" + enc(a.id) + (want ? "/on" : "/off")).then(function (r) {
                  a.on = r && r.item && typeof r.item.on === "boolean" ? r.item.on : want;
                  var on = all.filter(function (x) { return x.on; }).length;
                  if (countLine) countLine.textContent = on + " of " + all.length + " automations are on.";
                  toast("“" + a.name + "” is " + (a.on ? "on" : "off") + ".", "ok");
                  paintList(); refreshAutomations(); refreshMissions(); refreshActivity();
                }).catch(function (err) { b.disabled = false; fail(err); });
              } }) : null;
              list.appendChild(h("li", { class: "aui-item" }, h("div", { class: "aui-row" }, h("span", { class: "aui-pill" + (a.on ? " aui-ok" : ""), text: a.on ? "On" : "Off" }), h("strong", { text: a.name })), a.trigger ? h("div", { class: "aui-muted aui-small", text: a.trigger }) : null, a.text ? h("div", { class: "aui-small", text: a.text }) : null,
                (sw || safeUrl(a.url)) ? h("div", { class: "aui-row aui-small" }, sw, safeUrl(a.url) ? h("a", { class: "aui-small", href: safeUrl(a.url), text: "Open" }) : null) : null));
            });
            noMatch(list, all, shown);
          }
          paintList();
          if ((r.advice || []).length) {
            body.appendChild(h("h4", { text: "What your data calls for" }));
            var al = h("ul", { class: "aui-list" });
            r.advice.forEach(function (a) { al.appendChild(h("li", { class: "aui-item" }, h("strong", { text: a.title }), a.text ? h("div", { class: "aui-muted aui-small", text: a.text }) : null, a.prompt ? h("div", { class: "aui-row aui-small" }, h("button", { class: "aui-btn aui-sm aui-primary", type: "button", text: "Make this a workflow", onclick: function () { workflowForm({ steps: a.title + ". " + a.prompt }); } }), h("button", { class: "aui-btn aui-sm", type: "button", text: "Ask " + N(), onclick: function () { closeDrawer(); send(a.prompt); } })) : null)); });
            body.appendChild(al);
          }
        }).catch(function (e) { emptyLine(list, e.message); });
      }, "automations");
    }
    // ＋ New workflow: the person describes it; the agent prepares a DRAFT and the proposal is shown
    // right here to approve (nothing is created until a person approves). Uses the same /ask contract
    // as the chat, so every portal supports it; boot.features.createWorkflow lets a portal take the
    // form directly (POST /automations).
    function workflowForm(pre) {
      pre = pre || {};
      drawer("New workflow", function (body) {
        var what = h("textarea", { class: "aui-input", rows: 6, maxlength: 3000, "aria-label": "Describe the workflow", placeholder: "In a few simple words, e.g. “When a POC is assigned for a test or mock interview, tell the student and copy Sagar” or “Every morning, remind counsellors about leads nobody opened”" });
        what.value = pre.steps || "";
        var quiet = h("input", { type: "checkbox", checked: true });
        var out = h("div", { class: "aui-stack" });
        var save = h("button", { class: "aui-btn aui-primary", type: "button", text: "Prepare draft", onclick: function () {
          var d = { description: what.value.trim(), onlyWhenAlert: quiet.checked };
          if (!d.description) return toast("Say in your own words what it should do.", "error");
          save.disabled = true; clear(out).appendChild(h("p", { class: "aui-muted", text: N() + " is working it out and preparing the draft…" }));
          var msg = "Create a DRAFT workflow (switched off until approved) from my description below. Work out everything yourself from what you know of " + (S.boot.agent.portal || "the portal") +
            ": a clear name, what triggers it (an event, or a schedule that scans for it), the exact conditions, the records it looks at, who is told or what is changed, and the wording. " +
            (d.onlyWhenAlert ? "It must act ONLY when it finds something new that matches since its last run: a run that finds nothing does nothing and sends nothing (no 'nothing found' report). " : "") +
            "If something important is unclear, make the sensible choice and say what you assumed. Description: " + d.description;
          var req = (S.boot.features || {}).createWorkflow ? api.post("/automations", d) : api.post("/ask", { message: msg, mode: "agent", act: "ask", replyLang: "auto" });
          req.then(function (r) {
            clear(out);
            if (r.answer && r.answer.text) out.appendChild(h("div", { class: "aui-md aui-small" }, md(r.answer.text)));
            (r.proposals || []).forEach(function (pp) { out.appendChild(proposalCard(pp, { approveLabel: "Approve", rejectLabel: "Say no", onDecide: function (p, ok, card) { decideProposal(p, ok, card, false); if (ok) setTimeout(function () { refreshAutomations(); refreshMissions(); }, 800); } })); });
            if (r.item || r.automation) { toast("Draft saved.", "ok"); refreshAutomations(); }
            if (!(r.proposals || []).length && !r.item && !r.automation && !(r.answer && r.answer.text)) out.appendChild(h("p", { class: "aui-muted", text: "Done." }));
            refreshWaiting(); refreshActivity();
          }).catch(function (e) { clear(out).appendChild(h("p", { class: "aui-error", text: e.message })); }).then(function () { save.disabled = false; });
        } });
        body.appendChild(h("div", { class: "aui-stack" },
          h("p", { class: "aui-muted aui-small", text: "Describe it in a few simple words. " + N() + " works out the trigger, the conditions, who is told and the wording, prepares a draft (switched off) and shows it here — nothing is created until you approve it." }),
          h("label", { class: "aui-label", text: "What should happen?" }), what,
          h("label", { class: "aui-check" }, quiet, " Only act when something new is found (a run that finds nothing sends nothing)"),
          h("div", { class: "aui-row aui-end" }, h("button", { class: "aui-btn", type: "button", text: "Cancel", onclick: openAutomations }), save),
          out));
        what.focus();
      }, "automations");
    }

    function activityRow(a) {
      return h("li", { class: "aui-item" }, h("div", { class: "aui-row" }, h("span", { class: "aui-badge aui-st-" + a.status, text: STATUS[a.status] || a.status }), h("span", { text: a.title })),
        h("div", { class: "aui-muted aui-small", text: [when(a.at), a.user && a.user.name].filter(Boolean).join(" · ") }), safeUrl(a.url) ? h("a", { class: "aui-small", href: safeUrl(a.url), text: "Open" }) : null);
    }
    function refreshActivity() {
      return api.get("/activity").then(function (r) {
        var ul = h("ul", { class: "aui-list aui-compact" });
        if (!(r.items || []).length) ul.appendChild(h("li", { class: "aui-muted aui-small", text: "Nothing yet." }));
        (r.items || []).slice(0, 4).forEach(function (a) { ul.appendChild(activityRow(a)); });
        clear(R.act.body).appendChild(ul);
      }).catch(function (e) { clear(R.act.body).appendChild(h("p", { class: "aui-muted aui-small", text: e.message })); });
    }
    function openActivity() {
      drawer("What " + N() + " did", function (body) {
        var all = false, q = "";
        var tiles = h("div", { class: "aui-tiles" });
        var list = h("ul", { class: "aui-list" });
        var top = h("div", { class: "aui-row" }, h("input", { class: "aui-input", type: "search", placeholder: "Search…", "aria-label": "Search activity", oninput: debounce(function (e) { q = e.target.value; paint(); }, 300) }),
          h("button", { class: "aui-btn", type: "button", text: "Refresh", onclick: function () { paint(); } }));
        function paint() {
          api.get("/activity" + qs({ all: all ? 1 : 0, q: q })).then(function (r) {
            var t = r.tiles || {};
            clear(tiles);
            [["done", "Done"], ["waiting", "Waiting"], ["failed", "Did not work"], ["declined", "Said no"]].forEach(function (x) { tiles.appendChild(h("div", { class: "aui-tile aui-st-" + x[0] }, h("strong", { text: String(t[x[0]] || 0) }), h("span", { text: x[1] }))); });
            if (r.canSeeAll && !top.querySelector(".aui-check")) {
              var cb = h("input", { type: "checkbox", onchange: function (e) { all = e.target.checked; paint(); } });
              top.appendChild(h("label", { class: "aui-check" }, cb, " Show everyone"));
            }
            clear(list);
            if (!(r.items || []).length) { tools.apply([]); return emptyLine(list, "Nothing yet."); }
            var shown = tools.apply(r.items);
            shown.forEach(function (a) { list.appendChild(activityRow(a)); });
            noMatch(list, r.items, shown);
          }).catch(function (e) { emptyLine(list, e.message); });
        }
        var tools = listTools({ id: "activity", label: "",
          filters: [["all", "All"], ["done", "Done", function (a) { return a.status === "done"; }], ["waiting", "Waiting", function (a) { return a.status === "waiting"; }], ["failed", "Did not work", function (a) { return a.status === "failed"; }], ["declined", "Said no", function (a) { return a.status === "declined" || a.status === "cancelled"; }]],
          sorts: [["new", "Newest first", byTime("at", 1)], ["old", "Oldest first", byTime("at", -1)]],
          onChange: paint });
        body.appendChild(tiles); body.appendChild(top); body.appendChild(tools.el); body.appendChild(list);
        paint();
      }, "activity");
    }

    function openMemory() {
      drawer("What I remember", function (body) {
        var refocus = false;
        function paint() {
          clear(body).appendChild(h("p", { class: "aui-muted", text: "Loading…" }));
          api.get("/memory").then(function (r) {
            clear(body);
            var mq = (L.tools && L.tools.memory && L.tools.memory.q) || "";
            var search = h("input", { class: "aui-input", type: "search", value: mq, placeholder: "Search what I remember…", "aria-label": "Search memory", oninput: debounce(function (e) { L.tools = L.tools || {}; L.tools.memory = { q: e.target.value }; saveLayout(); refocus = true; paint(); }, 300) });
            body.appendChild(search);
            if (refocus) { refocus = false; search.focus(); try { search.setSelectionRange(mq.length, mq.length); } catch (e2) {} }
            function block(title, items, scope, canAdd) {
              var all = items;
              items = items.filter(function (m) { return !mq || String(m.text || "").toLowerCase().indexOf(mq.toLowerCase()) >= 0; });
              body.appendChild(h("h4", { text: title }));
              var ul = h("ul", { class: "aui-list" });
              if (all.length && !items.length) ul.appendChild(h("li", { class: "aui-muted aui-small", text: "Nothing matches the search." }));
              else if (!items.length) ul.appendChild(h("li", { class: "aui-muted aui-small", text: scope === "me" ? "Nothing yet. Tell " + N() + " “remember that …” or add it here." : "No rules yet." }));
              items.forEach(function (m) { ul.appendChild(h("li", { class: "aui-item aui-row" }, h("span", { class: "aui-grow", text: m.text }), h("button", { class: "aui-link aui-danger-text", type: "button", text: "Forget", onclick: function () { api.del("/memory/" + enc(m.id)).then(paint).catch(fail); } }))); });
              body.appendChild(ul);
              if (canAdd) {
                var inp = h("input", { class: "aui-input", maxlength: 500, placeholder: scope === "me" ? "Teach me something about you or your work…" : "A rule for everyone…", "aria-label": "Teach " + N() });
                body.appendChild(h("form", { class: "aui-row", onsubmit: function (e) { e.preventDefault(); if (!inp.value.trim()) return; api.post("/memory", { text: inp.value.trim(), scope: scope }).then(paint).catch(fail); } }, inp, h("button", { class: "aui-btn", type: "submit", text: "Remember" })));
              }
            }
            block("About you", r.me || [], "me", true);
            if (r.org) block("Rules for everyone", r.org, "org", S.boot.user.isAdmin && (S.boot.features || {}).orgMemory !== false);
            if (r.data) {
              body.appendChild(h("h4", { text: "My memory of the " + (S.boot.agent.portal || "portal") + " data" }));
              body.appendChild(h("p", { class: "aui-muted aui-small", text: r.data.asOf ? "As of " + when(r.data.asOf) : "Not built yet." }));
              if (r.data.canRebuild) body.appendChild(h("button", { class: "aui-btn", type: "button", text: "Rebuild memory", onclick: function (e) { e.target.disabled = true; api.post("/memory/rebuild").then(function () { toast("Rebuilding — it takes a few minutes.", "ok"); }).catch(fail); } }));
            }
          }).catch(function (e) { clear(body).appendChild(h("p", { class: "aui-error", text: e.message })); });
        }
        paint();
      }, "memory");
    }

    // ---------------- main: welcome + noticed + log
    function buildMain() {
      var b = S.boot;
      R.log = h("div", { class: "aui-log", "aria-live": "polite" });
      R.noticed = h("section", { class: "aui-noticed", "aria-label": "What I noticed" });
      R.welcome = h("div", { class: "aui-welcome" },
        h("h2", { class: "aui-greet", text: greeting(b.user.firstName) + " I'm " + b.agent.name + "." }),
        h("p", { class: "aui-muted", text: "Ask in your own words — or tell me what to do. " + (b.modes.act === "do" ? "Just do it is on: safe changes go ahead; anything risky still asks you." : "I ask you before I change anything.") }),
        ((b.cards || []).length || (b.starters || []).length) ? (R.suggestBtn = h("button", { class: "aui-link aui-suggest-toggle", type: "button", onclick: function () { L.suggestHidden = !L.suggestHidden; saveLayout(); paintLayout(); } })) : null,
        (R.suggest = h("div", { class: "aui-suggest" },
        (b.cards || []).length ? h("div", { class: "aui-cards" }, b.cards.map(function (c) { return h("button", { class: "aui-card", type: "button", onclick: function () { if (c.prompt) send(c.prompt); else { if (c.fill) R.input.value = String(c.fill); R.input.focus(); } } }, h("span", { class: "aui-card-icon", text: c.icon || "✦" }), h("strong", { text: c.title }), h("span", { class: "aui-muted aui-small", text: c.text || "" })); })) : null,
        (b.starters || []).length ? h("div", { class: "aui-chips" }, b.starters.map(function (s) { return h("button", { class: "aui-chip", type: "button", text: s, onclick: function () { send(s); } }); })) : null)),
        R.noticed);
      R.main = h("main", { class: "aui-main" }, R.welcome, R.log);
      R.main.addEventListener("dragover", function (e) { e.preventDefault(); R.main.classList.add("aui-drop"); });
      R.main.addEventListener("dragleave", function () { R.main.classList.remove("aui-drop"); });
      R.main.addEventListener("drop", function (e) { e.preventDefault(); R.main.classList.remove("aui-drop"); addFiles(e.dataTransfer.files); });
      return R.main;
    }
    function openNoticed(refresh) { drawer("What I noticed", function (body) { var box = h("div", { class: "aui-noticed aui-noticed-drawer" }); body.appendChild(box); loadNoticed(refresh, box); }, "noticed"); }
    function reRead() { if (R.welcome.hidden) openNoticed(true); else loadNoticed(true); }
    function loadNoticed(refresh, target) {
      var T = target || R.noticed;
      clear(T).appendChild(h("p", { class: "aui-muted aui-small", text: refresh ? "Re-reading…" : "Looking…" }));
      return api.get("/noticed" + (refresh ? "?refresh=1" : "")).then(function (r) {
        clear(T);
        T.appendChild(h("div", { class: "aui-row aui-noticed-head" },
          target ? null : h("button", { class: "aui-fold", type: "button", "aria-label": L.noticedHidden ? "Show What I noticed" : "Hide What I noticed", "aria-expanded": String(!L.noticedHidden), text: L.noticedHidden ? "▸" : "▾", onclick: function (e) { L.noticedHidden = !L.noticedHidden; saveLayout(); paintLayout(); e.target.textContent = L.noticedHidden ? "▸" : "▾"; e.target.setAttribute("aria-expanded", String(!L.noticedHidden)); e.target.setAttribute("aria-label", (L.noticedHidden ? "Show" : "Hide") + " What I noticed"); } }),
          h("h3", { text: "What I noticed" }), h("span", { class: "aui-muted aui-small aui-grow", text: r.asOf ? "as of " + when(r.asOf) : "" }),
          h("button", { class: "aui-link", type: "button", text: "↻ Re-read", onclick: function () { loadNoticed(true, T); } })));
        if (!(r.items || []).length) return T.appendChild(h("p", { class: "aui-muted aui-small", text: "Nothing needs attention right now." }));
        var ul = h("ul", { class: "aui-list" });
        r.items.slice(0, 6).forEach(function (n) {
          ul.appendChild(h("li", { class: "aui-noticed-item aui-sev-" + (n.severity || "info") },
            h("strong", { text: n.title }), n.text ? h("div", { class: "aui-muted aui-small", text: n.text }) : null,
            h("div", { class: "aui-row aui-small" },
              n.ask ? h("button", { class: "aui-link", type: "button", text: "Ask →", onclick: function () { send(n.ask); } }) : null,
              n.fix ? h("button", { class: "aui-btn aui-sm aui-primary", type: "button", text: "Prepare fix →", onclick: function (e) {
                var btn = e.target; btn.disabled = true;
                api.post("/noticed/" + enc(n.id) + "/fix").then(function (res) {
                  var ps = (res.proposals || []).concat(res.proposal && !(res.proposals || []).length ? [res.proposal] : []);
                  toast(ps.length > 1 ? "Prepared " + ps.length + " changes — they're in Waiting for you." : "Prepared — it's in Waiting for you.", "ok"); refreshWaiting();
                  if (ps.length) { if (target) closeDrawer(); hideWelcome(); var msg = h("div", { class: "aui-msg aui-agent" }); ps.forEach(function (pp) { msg.appendChild(proposalCard(pp, { onDecide: function (p, ok, card) { decideProposal(p, ok, card, false); } })); }); R.log.appendChild(msg); scrollDown(); }
                })
                  .catch(fail).then(function () { btn.disabled = false; });
              } }) : null)));
        });
        T.appendChild(ul);
      }).catch(function (e) { clear(T).appendChild(h("p", { class: "aui-muted aui-small", text: e.message })); });
    }
    function hideWelcome() { R.welcome.hidden = true; }
    function scrollDown() { R.main.scrollTop = R.main.scrollHeight; }

    function renderUser(text, files) {
      var m = h("div", { class: "aui-msg aui-user" }, h("div", { class: "aui-bubble", text: text }));
      if (files && files.length) m.appendChild(h("div", { class: "aui-muted aui-small", text: "📎 " + files.map(function (f) { return f.name; }).join(", ") }));
      R.log.appendChild(m);
    }
    function renderAnswer(ans, proposals, index) {
      ans = ans || {};
      var box = h("div", { class: "aui-msg aui-agent" });
      var bubble = h("div", { class: "aui-bubble aui-md" });
      bubble.appendChild(md(ans.text || ""));
      box.appendChild(bubble);
      (ans.tables || []).forEach(function (t) {
        var cols = t.columns || [], rows = t.rows || [];
        var tbl = h("table", { class: "aui-table" }, h("thead", {}, h("tr", {}, cols.map(function (c) { return h("th", { text: c }); }))),
          h("tbody", {}, rows.slice(0, 200).map(function (r) { return h("tr", {}, r.map(function (v) { return h("td", { text: v == null ? "" : String(v) }); })); })));
        box.appendChild(h("div", { class: "aui-table-wrap" },
          h("div", { class: "aui-row aui-small" }, t.title ? h("strong", { class: "aui-grow", text: t.title }) : h("span", { class: "aui-grow" }), h("span", { class: "aui-muted", text: plural(rows.length, "row") }),
            h("button", { class: "aui-link", type: "button", text: "Copy", onclick: function () { navigator.clipboard && navigator.clipboard.writeText(csvOf(cols, rows).replace(/,/g, "\t")).then(function () { toast("Copied.", "ok"); }); } }),
            safeUrl(t.csv) ? h("a", { href: safeUrl(t.csv), text: "Download CSV" }) : h("button", { class: "aui-link", type: "button", text: "Download CSV", onclick: function () { download((t.title || "table") + ".csv", csvOf(cols, rows)); } })),
          tbl));
      });
      if ((ans.links || []).length) box.appendChild(h("ul", { class: "aui-links" }, ans.links.map(function (l) { var u = safeUrl(l.url); return h("li", {}, u ? h("a", { href: u, text: l.label }) : l.label, l.status ? h("span", { class: "aui-badge", text: l.status }) : null); })));
      if ((ans.chips || []).length) box.appendChild(h("div", { class: "aui-chips" }, ans.chips.map(function (c) { var label = typeof c === "string" ? c : c && c.label, say = typeof c === "string" ? c : c && (c.send || c.label); return label ? h("button", { class: "aui-chip", type: "button", text: String(label), onclick: function () { send(String(say)); } }) : null; })));
      if (ans.switchToAgent) box.appendChild(h("button", { class: "aui-btn aui-primary aui-sm", type: "button", text: "Switch to Agent mode and do it", onclick: function () { setMode("agent"); send(S.lastQuestion); } }));
      (proposals || []).forEach(function (p) { box.appendChild(proposalCard(p, { onDecide: function (pp, ok, card) { decideProposal(pp, ok, card, false); } })); });
      if (!S.readOnly && index != null) {
        var fb = h("div", { class: "aui-feedback" },
          h("button", { class: "aui-icon", type: "button", "aria-label": "Helpful", text: "👍", onclick: function () { feedback(index, true, "", fb); } }),
          h("button", { class: "aui-icon", type: "button", "aria-label": "Not helpful", text: "👎", onclick: function () { modal({ title: "What should " + N() + " have said?", note: true, noteLabel: "Your correction (it learns from this)", ok: "Send" }).then(function (r) { if (r) feedback(index, false, r.note, fb); }); } }));
        box.appendChild(fb);
      }
      R.log.appendChild(box);
      return box;
    }
    function feedback(index, up, correction, el) {
      api.post("/feedback", { chatId: S.chatId, index: index, up: up, correction: correction || undefined }).then(function () { clear(el).appendChild(h("span", { class: "aui-muted aui-small", text: "Thanks — noted." })); }).catch(fail);
    }

    // ---------------- composer
    function buildComposer() {
      var b = S.boot, m = b.modes;
      R.modeSeg = seg([["chat", "Chat"], ["agent", "Agent"]], m.mode, setMode, "Mode");
      R.actSeg = seg([["ask", "Ask me first"], ["do", "Just do it", !m.canDo, m.canDo ? null : "Your role doesn't allow Just do it — ask an admin"]], m.act, function (v) { setPref({ act: v }); paintHint(); }, "Before it acts");
      R.reply = h("select", { class: "aui-input aui-inline", "aria-label": "Replies in", onchange: function (e) { setPref({ replyLang: e.target.value }); } }, (m.languages || [{ code: "auto", label: "Auto (like me)" }]).map(function (l) { return h("option", { value: l.code, text: l.label, selected: l.code === m.replyLang ? true : null }); }));
      R.reportBtn = (b.features || {}).report ? h("button", { class: "aui-btn aui-sm", type: "button", "aria-pressed": "false", title: "Report", onclick: function () { S.report = !S.report; R.reportBtn.classList.toggle("aui-on", S.report); R.reportBtn.setAttribute("aria-pressed", String(S.report)); R.input.placeholder = S.report ? "Describe the report — e.g. Lead funnel by source, last 30 days" : placeholder(); } }, btnLabel("report", "Report")) : null;
      R.transcript = h("a", { class: "aui-btn aui-sm", hidden: true, text: "Transcript" });
      R.files = h("div", { class: "aui-files" });
      R.fileInput = h("input", { type: "file", multiple: true, hidden: true, accept: (b.limits && b.limits.accept) || null, onchange: function (e) { addFiles(e.target.files); e.target.value = ""; } });
      R.input = h("textarea", { class: "aui-textarea", rows: 1, maxlength: (b.limits && b.limits.maxChars) || 4000, placeholder: placeholder(), "aria-label": "Message " + N(),
        onkeydown: function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } },
        oninput: function () { R.input.style.height = "auto"; R.input.style.height = Math.min(R.input.scrollHeight, 180) + "px"; },
        onpaste: function (e) { var fl = e.clipboardData && e.clipboardData.files; if (fl && fl.length) { e.preventDefault(); addFiles(fl); } } });
      R.mic = h("button", { class: "aui-icon aui-mic", type: "button", "aria-label": "Speak", title: "Click to speak, or hold to talk (Space)" }, icon("mic"));
      wireMic(R.mic);
      R.sendBtn = h("button", { class: "aui-send", type: "button", "aria-label": "Send (Enter)", title: "Send (Enter)", onclick: function () { send(); } }, icon("send"));
      R.talkSeg = seg([["text", "Text"], ["talk", "Talk"]], "text", function (v) { S.talk = v === "talk"; if (!S.talk) stopSpeaking(); }, "Voice");
      R.speech = h("select", { class: "aui-input aui-inline", "aria-label": "Speech language", onchange: function (e) { setPref({ speechLang: e.target.value }); } }, SPEECH.map(function (s) { return h("option", { value: s[0], text: s[1], selected: s[0] === (m.speechLang || "en-IN") ? true : null }); }));
      R.rate = h("select", { class: "aui-input aui-inline", "aria-label": "How fast I speak", onchange: function (e) { setPref({ rate: Number(e.target.value) }); } }, RATES.map(function (r) { return h("option", { value: String(r), text: r + "×", selected: r === (m.rate || 1) ? true : null }); }));
      R.voiceState = h("span", { class: "aui-pill", text: "Idle" });
      R.hint = h("div", { class: "aui-hint" });
      var comp = h("div", { class: "aui-composer" },
        h("div", { class: "aui-row aui-wrap" }, R.modeSeg, R.actSeg, h("label", { class: "aui-small aui-muted aui-reply-lbl" }, h("span", { class: "aui-reply-word", text: "Replies in " }), R.reply), h("span", { class: "aui-grow" }), R.reportBtn, R.transcript),
        R.files,
        h("div", { class: "aui-input-row" }, h("button", { class: "aui-icon", type: "button", "aria-label": "Attach files", title: "Attach, paste or drop files", onclick: function () { R.fileInput.click(); } }, icon("attach")), R.fileInput, R.mic, R.input, R.sendBtn),
        h("div", { class: "aui-row aui-wrap aui-small" }, R.talkSeg, R.speech, R.rate, R.voiceState),
        R.hint);
      paintHint();
      return comp;
    }
    function placeholder() { return S.boot.modes.mode === "chat" ? "Ask " + N() + " anything…" : "Ask, or tell me what to do…"; }
    function paintHint() {
      var act = R.actSeg.querySelector(".aui-on");
      var doIt = act && act.dataset.value === "do";
      R.hint.textContent = R.hint.title = "Enter to send · Shift+Enter for a new line · " + (S.boot.modes.mode === "chat" ? "Chat mode: I only answer, I never change anything" : doIt ? "Just do it: safe changes go ahead, risky ones still ask you" : "Ask me first: I ask before changing anything") + " · " + N() + " can be wrong — check figures that matter · I only see what you can open.";
    }
    function setPref(p) {
      return api.put("/prefs", p).then(function (r) { if (r && r.modes) Object.assign(S.boot.modes, r.modes); }).catch(function (e) {
        fail(e);
        if (p.act) { var want = S.boot.modes.act; Array.prototype.forEach.call(R.actSeg.children, function (c) { var on = c.dataset.value === want; c.classList.toggle("aui-on", on); c.setAttribute("aria-checked", String(on)); }); paintHint(); }
      });
    }
    function setMode(v) {
      S.boot.modes.mode = v;
      Array.prototype.forEach.call(R.modeSeg.children, function (c) { var on = c.dataset.value === v; c.classList.toggle("aui-on", on); c.setAttribute("aria-checked", String(on)); });
      R.input.placeholder = placeholder();
      paintHint();
      setPref({ mode: v });
    }
    function addFiles(list) {
      var max = (S.boot.limits && S.boot.limits.maxFiles) || 5;
      Array.prototype.forEach.call(list || [], function (f) {
        if (S.files.length >= max) return toast("At most " + max + " files at a time.", "error");
        S.files.push(f);
      });
      paintFiles();
    }
    function paintFiles() {
      clear(R.files);
      S.files.forEach(function (f, i) { R.files.appendChild(h("span", { class: "aui-file" }, icon("attach"), " " + f.name, h("button", { class: "aui-icon", type: "button", "aria-label": "Remove " + f.name, title: "Remove", onclick: function () { S.files.splice(i, 1); paintFiles(); } }, icon("close")))); });
    }

    function send(text) {
      if (R.drawer) closeDrawer();
      if (S.busy) return;
      if (S.readOnly) return toast("This is someone else's chat — start a New chat to ask.", "error");
      var msg = (text != null ? String(text) : R.input.value).trim();
      if (!msg && !S.files.length) return;
      if (!msg) msg = "Please look at the attached file.";
      S.lastQuestion = msg;
      hideWelcome();
      var files = S.files.slice();
      renderUser(msg, files);
      R.input.value = ""; R.input.style.height = "auto"; S.files = []; paintFiles();
      var act = R.actSeg.querySelector(".aui-on");
      var payload = { message: msg, chatId: S.chatId || undefined, mode: S.boot.modes.mode, act: act ? act.dataset.value : "ask", replyLang: R.reply.value, report: S.report || undefined };
      var body = payload;
      if (files.length) { body = new FormData(); Object.keys(payload).forEach(function (k) { if (payload[k] !== undefined) body.append(k, String(payload[k])); }); files.forEach(function (f) { body.append("files[]", f, f.name); }); }
      var thinking = h("div", { class: "aui-msg aui-agent aui-thinking" }, h("div", { class: "aui-bubble", text: N() + " is working…" }));
      R.log.appendChild(thinking); scrollDown();
      S.busy = true; R.sendBtn.disabled = true; voiceState("Thinking");
      api.post("/ask", body).then(function (r) {
        thinking.remove();
        var first = !S.chatId;
        S.chatId = r.chatId || S.chatId;
        S.messages.push({ role: "user", text: msg }, { role: "agent", answer: r.answer });
        renderAnswer(r.answer, r.proposals, S.messages.length - 1);
        if (r.usage) paintUsage(r.usage);
        paintTranscript();
        if (first) loadHistory();
        if ((r.proposals || []).length) refreshWaiting();
        if (S.talk && r.answer && r.answer.text) speak(r.answer.text); else voiceState("Idle");
      }).catch(function (e) {
        thinking.remove();
        R.log.appendChild(h("div", { class: "aui-msg aui-agent" }, h("div", { class: "aui-bubble aui-error", text: e.message })));
        voiceState("Idle");
      }).then(function () { S.busy = false; R.sendBtn.disabled = false; scrollDown(); R.input.focus(); });
    }
    function paintTranscript() {
      if (S.chatId) { R.transcript.hidden = false; R.transcript.href = opts.base.replace(/\/+$/, "") + "/transcript/" + enc(S.chatId); }
      else R.transcript.hidden = true;
    }
    function newChat() {
      if (R.drawer) closeDrawer();
      stopSpeaking();
      S.chatId = null; S.messages = []; S.readOnly = false;
      clear(R.log); R.welcome.hidden = false; root.classList.remove("aui-readonly");
      paintTranscript(); loadHistory(); R.input.focus();
    }
    function openChat(id) {
      if (R.drawer) closeDrawer();
      api.get("/history/" + enc(id)).then(function (c) {
        stopSpeaking();
        S.chatId = c.id; S.messages = c.messages || []; S.readOnly = Boolean(c.readOnly);
        root.classList.toggle("aui-readonly", S.readOnly);
        clear(R.log); hideWelcome();
        if (S.readOnly) R.log.appendChild(h("div", { class: "aui-banner" }, "You are reading someone else's chat. ", h("button", { class: "aui-link", type: "button", text: "Back to my chat", onclick: newChat })));
        S.messages.forEach(function (m, i) { if (m.role === "user") renderUser(m.text); else renderAnswer(m.answer || { text: m.text }, m.proposals, i); });
        paintTranscript(); loadHistory(); scrollDown();
        root.classList.remove("aui-rail-open");
      }).catch(fail);
    }

    // ---------------- voice
    var Rec = global.SpeechRecognition || global.webkitSpeechRecognition;
    var rec = null, holdTimer = null, held = false;
    function voiceState(s) { if (R.voiceState) { R.voiceState.textContent = s; R.voiceState.className = "aui-pill aui-voice-" + s.toLowerCase(); } }
    var serverVoice = function () { return !!(S.boot && S.boot.voice && S.boot.voice.server); };
    var mediaRec = null, audioEl = null;
    function listenServer() {
      if (mediaRec) { try { mediaRec.stop(); } catch (e) {} return; }
      if (!global.navigator || !navigator.mediaDevices || !global.MediaRecorder) return toast("Voice input isn't available in this browser.", "error");
      stopSpeaking();
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        var chunks = [];
        mediaRec = new MediaRecorder(stream);
        mediaRec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
        mediaRec.onstop = function () {
          stream.getTracks().forEach(function (t) { t.stop(); });
          mediaRec = null; S.listening = false; R.mic.classList.remove("aui-on");
          if (!chunks.length) return voiceState("Idle");
          voiceState("Thinking");
          var fd = new FormData(); fd.append("audio", new Blob(chunks, { type: chunks[0].type || "audio/webm" }), "speech.webm"); fd.append("lang", R.speech.value);
          api.blob("/voice/transcribe", fd).then(function (r) { return r.json(); }).then(function (d) { voiceState("Idle"); if (d && d.text && d.text.trim()) send(d.text.trim()); })
            .catch(function (e) { voiceState("Idle"); fail(e); });
        };
        mediaRec.start(); S.listening = true; R.mic.classList.add("aui-on"); voiceState("Listening");
      }).catch(function () { toast("Allow the microphone to talk to " + N() + ".", "error"); });
    }
    function listen() {
      if (serverVoice()) return listenServer();
      if (!Rec) return toast("Voice input needs Chrome or Edge.", "error");
      if (S.listening) return stopListening();
      stopSpeaking();
      rec = new Rec();
      rec.lang = R.speech.value; rec.interimResults = true; rec.continuous = false;
      var finalText = "";
      rec.onresult = function (e) {
        var interim = "";
        for (var i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else interim += e.results[i][0].transcript; }
        R.input.value = (finalText + interim).trim();
      };
      rec.onend = function () { S.listening = false; R.mic.classList.remove("aui-on"); voiceState("Idle"); if (finalText.trim()) send(finalText.trim()); };
      rec.onerror = function () { S.listening = false; R.mic.classList.remove("aui-on"); voiceState("Idle"); };
      rec.start(); S.listening = true; R.mic.classList.add("aui-on"); voiceState("Listening");
    }
    function stopListening() { if (mediaRec) { try { mediaRec.stop(); } catch (e) {} return; } if (rec) try { rec.stop(); } catch (e) {} }
    function wireMic(btn) {
      btn.addEventListener("pointerdown", function () { held = false; holdTimer = setTimeout(function () { held = true; listen(); }, 400); });
      btn.addEventListener("pointerup", function () { clearTimeout(holdTimer); if (held) stopListening(); else listen(); });
      btn.addEventListener("pointerleave", function () { clearTimeout(holdTimer); if (held) stopListening(); });
    }
    function speak(text) {
      var plain = String(text).replace(/\*\*|`|\[([^\]]+)\]\([^)]+\)/g, "$1").slice(0, 1500);
      if (serverVoice()) {
        stopSpeaking(); S.speaking = true; voiceState("Speaking");
        return api.blob("/voice/speak", { text: plain, lang: R.speech.value, rate: Number(R.rate.value) || 1 }).then(function (r) { return r.blob(); }).then(function (bl) {
          if (!S.speaking) return;
          var url = URL.createObjectURL(bl); audioEl = new Audio(url);
          audioEl.onended = audioEl.onerror = function () { URL.revokeObjectURL(url); audioEl = null; S.speaking = false; voiceState("Idle"); };
          return audioEl.play();
        }).catch(function () { S.speaking = false; voiceState("Idle"); });
      }
      if (!global.speechSynthesis) return voiceState("Idle");
      var u = new SpeechSynthesisUtterance(plain);
      u.lang = R.speech.value; u.rate = Number(R.rate.value) || 1;
      u.onend = u.onerror = function () { S.speaking = false; voiceState("Idle"); };
      S.speaking = true; voiceState("Speaking");
      global.speechSynthesis.cancel(); global.speechSynthesis.speak(u);
    }
    function stopSpeaking() { if (audioEl) { try { audioEl.pause(); } catch (e) {} audioEl = null; } if (global.speechSynthesis && S.speaking) global.speechSynthesis.cancel(); S.speaking = false; voiceState("Idle"); }
    function onKey(e) {
      var t = e.target, typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (e.key === "Escape") { if (R.drawer) return closeDrawer(); stopListening(); stopSpeaking(); return; }
      if (e.code === "Space" && !typing && !e.repeat && !document.querySelector(".aui-modal-back") && root.isConnected) { e.preventDefault(); if (S.speaking) stopSpeaking(); listen(); }
    }

    // ---------------- boot
    return api.get("/boot").then(function (b) {
      S.boot = b;
      b.modes = Object.assign({ mode: "agent", act: "ask", canDo: false, replyLang: "auto", speechLang: "en-IN", rate: 1 }, b.modes || {});
      if (!b.modes.canDo) b.modes.act = "ask";
      b.user = b.user || {}; b.agent = b.agent || { name: "Agent" };
      clear(root);
      if (b.agent.color) root.style.setProperty("--aui-color", b.agent.color);
      root.appendChild(buildHeader());
      if (b.notice && b.notice.text) root.appendChild(h("div", { class: "aui-notice aui-notice-" + (b.notice.tone === "warn" || b.notice.tone === "error" ? b.notice.tone : "info"), role: "status", text: String(b.notice.text) }));
      var rail = buildRail();
      root.appendChild(buildNav());
      root.appendChild(h("div", { class: "aui-body" }, rail, (R.center = h("div", { class: "aui-center" }, buildMain(), buildComposer()))));
      paintStatus(b.status); paintUsage(b.usage);
      paintLayout(); fit();
      var onResize = function () { fit(); paintLayout(); };
      global.addEventListener("resize", onResize);
      if (global.requestAnimationFrame) global.requestAnimationFrame(fit);
      loadHistory(); refreshWaiting(); refreshInbox(); refreshMissions(); refreshAutomations(); refreshActivity(); loadNoticed(false);
      document.addEventListener("keydown", onKey);
      var poll = setInterval(function () { if (!document.hidden) { refreshUsage(); refreshWaiting(); refreshInbox(); } }, 60000);
      var params = new URLSearchParams(location.search);
      if (params.get("chat")) openChat(params.get("chat"));
      var OPENERS = { catalogue: openCatalogue, waiting: function () { openWaiting(params.get("focus")); }, noticed: function () { openNoticed(false); }, inbox: openInbox, missions: openMissions, memory: openMemory, history: openHistory, activity: openActivity, automations: openAutomations };
      var which = params.get("open") || viewFromPath();
      if (which && OPENERS.hasOwnProperty(which) && (which !== "inbox" || (b.features || {}).inbox !== false) && (which !== "automations" || (b.features || {}).automations !== false)) OPENERS[which]();
      if (params.get("talk") === "1" && R.talkSeg) { var tb = R.talkSeg.querySelector('[data-value="talk"]'); if (tb) tb.click(); }
      // A link may only fill the box (?q=); sending is the person's choice. Page code may send with opts.ask.
      if (params.get("q") && !opts.ask) { R.input.value = params.get("q").slice(0, (b.limits && b.limits.maxChars) || 4000); R.input.focus(); }
      if (opts.ask) send(String(opts.ask));
      return {
        send: send, newChat: newChat, openChat: openChat, openWaiting: openWaiting,
        listen: listen, openNoticed: openNoticed,
        openInbox: openInbox, openMissions: openMissions, openMemory: openMemory, openHistory: openHistory, openActivity: openActivity, openAutomations: openAutomations,
        fit: fit,
        destroy: function () { clearInterval(poll); document.removeEventListener("keydown", onKey); global.removeEventListener("resize", onResize); stopSpeaking(); clear(root); },
      };
    }).catch(function (e) {
      clear(root).appendChild(h("div", { class: "aui-fatal" }, h("strong", { text: "The agent page could not load." }), h("p", { text: e.message })));
      throw e;
    });
  }

  /**
   * Launcher for every other page of the portal: opens the agent page (?embed=1) as a slide-over.
   *  - A floating round button (the agent's avatar) the person can DRAG anywhere on the screen; the
   *    spot is remembered per person on this device and kept on screen when the window shrinks.
   *    A press that barely moves is a click; the click that ends a drag never opens the agent.
   *  - Optionally ALSO a pill in the portal's header (o.header: a selector or element; o.headerBefore:
   *    a selector inside it to sit before). Both open the same slide-over.
   *  o.floating === false leaves only the header pill.
   */
  function launcher(o) {
    o = o || {};
    if (launcher.current) return launcher.current;
    var panel = null, pill = null, name = o.name || "Agent";
    var POS_KEY = "aui-launcher-pos:" + String(o.user || "") + ":" + String(o.name || o.href || "agent");
    var DRAG_MIN = 4, swallowUntil = 0;
    function lsGet() { try { return JSON.parse(localStorage.getItem(POS_KEY) || "null"); } catch (e) { return null; } }
    function lsSet(v) { try { if (v) localStorage.setItem(POS_KEY, JSON.stringify(v)); else localStorage.removeItem(POS_KEY); } catch (e) { /* private mode */ } }
    function face() { return o.avatar ? h("img", { src: o.avatar, alt: "", draggable: "false" }) : document.createTextNode((o.name || "AI").slice(0, 2)); }

    var btn = h("button", { class: "aui-launcher", type: "button", "aria-label": "Ask " + name + " (drag to move)", title: "Ask " + name + " — drag to move", style: o.color ? { background: o.color } : null }, face());

    var openedFrom = "button";
    function placePanel() {
      if (!panel) return;
      var vw = global.innerWidth || 1200, vh = global.innerHeight || 800;
      if (openedFrom === "pill" && pill && pill.isConnected) {
        // Opened from the header: drop down under the pill, never over it.
        var pr = pill.getBoundingClientRect(), top = Math.round(pr.bottom + 8);
        panel.style.top = top + "px"; panel.style.bottom = "auto";
        panel.style.height = Math.max(240, Math.min(720, vh - top - 16)) + "px";
        panel.style.left = ""; panel.style.right = "";
        return;
      }
      panel.style.top = ""; panel.style.bottom = ""; panel.style.height = "";
      var r = btn.getBoundingClientRect();
      // Open on the side of the screen the button sits on, so it never hides the button.
      if (o.floating !== false && btn.isConnected && r.left + r.width / 2 < vw / 2) { panel.style.left = "16px"; panel.style.right = "auto"; }
      else { panel.style.left = ""; panel.style.right = ""; }
    }
    function close() { if (panel) { panel.remove(); panel = null; } sync(); }
    function toggle(from) {
      if (panel) { close(); return; }
      openedFrom = from === "pill" ? "pill" : "button";
      var url = o.href + (o.href.indexOf("?") >= 0 ? "&" : "?") + "embed=1";
      panel = h("div", { class: "aui-slide" }, h("div", { class: "aui-slide-head" }, h("a", { href: o.href, class: "aui-icon aui-slide-btn", title: "Open full page", "aria-label": "Open full page" }, icon("external")), h("button", { class: "aui-icon aui-slide-btn", type: "button", "aria-label": "Close", title: "Close", onclick: close }, icon("close"))),
        h("iframe", { src: url, title: name }));
      document.body.appendChild(panel);
      placePanel();
      sync();
    }
    function sync() {
      var on = !!panel;
      btn.classList.toggle("aui-on", on); btn.setAttribute("aria-expanded", on ? "true" : "false");
      if (pill) { pill.classList.toggle("aui-on", on); pill.setAttribute("aria-expanded", on ? "true" : "false"); }
    }

    // ---- dragging the floating button
    function clampTo(x, y) {
      var vw = global.innerWidth || 1200, vh = global.innerHeight || 800, w = btn.offsetWidth || 56, hh = btn.offsetHeight || 56;
      return { x: Math.max(4, Math.min(x, vw - w - 4)), y: Math.max(4, Math.min(y, vh - hh - 4)) };
    }
    function applyPos() {
      var p = lsGet();
      if (!p || typeof p.x !== "number" || typeof p.y !== "number") { btn.style.left = ""; btn.style.top = ""; btn.style.right = ""; btn.style.bottom = ""; return; }
      var c = clampTo(p.x, p.y);   // display only: the stored spot is the person's choice
      btn.style.left = c.x + "px"; btn.style.top = c.y + "px"; btn.style.right = "auto"; btn.style.bottom = "auto";
    }
    var press = null;
    btn.addEventListener("pointerdown", function (e) {
      if (e.button != null && e.button !== 0) return;
      var r = btn.getBoundingClientRect();
      press = { id: e.pointerId, sx: e.clientX, sy: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, moving: false };
    });
    function onMove(e) {
      if (!press || (e.pointerId != null && press.id != null && e.pointerId !== press.id)) return;
      if (!press.moving) {
        if (Math.abs(e.clientX - press.sx) < DRAG_MIN && Math.abs(e.clientY - press.sy) < DRAG_MIN) return;
        press.moving = true;
        btn.classList.add("aui-dragging");
        try { if (press.id != null && btn.setPointerCapture) btn.setPointerCapture(press.id); } catch (err) { /* not capturable */ }
      }
      e.preventDefault();
      var c = clampTo(e.clientX - press.dx, e.clientY - press.dy);
      btn.style.left = c.x + "px"; btn.style.top = c.y + "px"; btn.style.right = "auto"; btn.style.bottom = "auto";
      press.last = c;
    }
    function onUp() {
      if (!press) return;
      if (press.moving) {
        btn.classList.remove("aui-dragging");
        if (press.last) lsSet(press.last);
        swallowUntil = Date.now() + 700;   // the click that ends a drag must not open the agent
        placePanel();
      }
      press = null;
    }
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
    btn.addEventListener("click", function (e) {
      if (Date.now() < swallowUntil) { swallowUntil = 0; e.preventDefault(); return; }
      toggle();
    });
    function onResize() { applyPos(); placePanel(); }
    global.addEventListener("resize", onResize);

    // ---- the header pill
    function placePill() {
      if (!o.header || pill) return;
      var host = typeof o.header === "string" ? document.querySelector(o.header) : o.header;
      if (!host) return;
      pill = h("button", { class: "aui-pill", type: "button", "aria-label": "Ask " + name, title: "Ask " + name, style: o.color ? { background: o.color } : null },
        h("span", { class: "aui-pill-face" }, face()), h("span", { class: "aui-pill-name", text: name }));
      pill.addEventListener("click", function () { toggle("pill"); });
      var before = o.headerBefore ? host.querySelector(o.headerBefore) : null;
      if (before && before.parentNode) before.parentNode.insertBefore(pill, before);
      else host.insertBefore(pill, host.firstChild);
      portalFont(pill);
      sync();
    }
    placePill();
    if (o.header && !pill) document.addEventListener("DOMContentLoaded", placePill);

    // o.key: a letter; Alt+<key> opens or closes the slide-over, Esc closes it.
    var key = typeof o.key === "string" && /^[a-z]$/i.test(o.key) ? o.key.toLowerCase() : null;
    function onKey(e) {
      if (key && e.altKey && !e.ctrlKey && !e.metaKey && e.code === "Key" + key.toUpperCase()) { e.preventDefault(); toggle(); }
      else if (e.key === "Escape" && panel) close();
    }
    document.addEventListener("keydown", onKey);
    if (o.floating !== false) { document.body.appendChild(btn); applyPos(); }
    sync();
    // For single-page apps: destroy() removes the buttons, the slide-over and every listener.
    launcher.current = {
      open: function () { if (!panel) toggle(); },
      close: close,
      toggle: toggle,
      resetPosition: function () { lsSet(null); applyPos(); placePanel(); },
      destroy: function () {
        document.removeEventListener("keydown", onKey); document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp); document.removeEventListener("pointercancel", onUp);
        document.removeEventListener("DOMContentLoaded", placePill); global.removeEventListener("resize", onResize);
        if (panel) panel.remove(); panel = null; btn.remove(); if (pill) pill.remove(); pill = null; launcher.current = null;
      },
    };
    return launcher.current;
  }

  global.AtlasAgentUI = { version: VERSION, mount: mount, launcher: launcher, _md: md };
})(window);
