// Shared by every page: helpers, header and footer, the age gate, the database and comments.
(() => {
  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
    return n;
  };
  const short = (n) =>
    n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, "") + "M"
    : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 1 : 2).replace(/\.?0+$/, "") + "k"
    : String(n);
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const ago = (iso) => {
    const s = (Date.now() - Date.parse(iso)) / 1000;
    if (s < 60) return "just now";
    for (const [n, u] of [[86400 * 365, "y"], [86400 * 30, "mo"], [86400, "d"], [3600, "h"], [60, "m"]])
      if (s >= n) return Math.floor(s / n) + u + " ago";
  };
  const date = (iso) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  const page = document.body.dataset.page || "home";
  const home = page === "home" ? "" : "./";

  // ---- header & footer ----
  const PROFILE = "https://janitorai.com/profiles/a25e6a53-ca72-4114-a4d4-0da67e5acbf5";
  const top = document.getElementById("top");
  if (top) {
    const link = (href, text, key) => {
      const a = el("a", { href, textContent: text });
      if (key === page) a.setAttribute("aria-current", "page");
      return a;
    };
    top.className = "top";
    top.append(
      el("a", { className: "mark", href: home || "#", textContent: "SWEEPERCOM" }),
      el("nav", {},
        link(home + "#files", "Files", "files"),
        link("worlds.html", "Worlds", "worlds"),
        link("posts.html", "Posts", "posts"),
        el("a", { href: PROFILE, target: "_blank", rel: "noopener", textContent: "Janitor ↗" })));
  }
  const foot = document.getElementById("foot");
  if (foot) {
    foot.append(
      el("span", {}, "Sweepercom", el("span", { id: "updated" })),
      el("span", { className: "dim" }, "Not affiliated with any actual cleaning company. ",
        el("a", { href: "admin.html", className: "dim", textContent: "·" })));
  }

  // ---- age gate ----
  if (localStorage.getItem("sweepercom-18") !== "yes" && page !== "admin") {
    const yes = el("button", { className: "btn primary", textContent: "I'm 18+, let me in" });
    const gate = el("div", { className: "gate" },
      el("div", { className: "gate-box", role: "dialog", ariaModal: "true" },
        el("p", { className: "mono red", textContent: "RESTRICTED FLOOR" }),
        el("h2", { textContent: "Adults only past this point." }),
        el("p", {}, "These bots are written for adults. Most are tagged ", el("b", { textContent: "dead dove" }),
          ": violence, abuse, dark themes, sometimes explicit. Read the notes on each file before you open it."),
        el("div", { className: "gate-actions" }, yes,
          el("a", { className: "btn", href: "https://www.google.com", textContent: "Leave" }))));
    document.body.append(gate);
    document.body.style.overflow = "hidden";
    yes.addEventListener("click", () => {
      localStorage.setItem("sweepercom-18", "yes");
      gate.remove();
      document.body.style.overflow = "";
    });
    yes.focus();
  }

  // ---- data ----
  let botsPromise;
  const loadBots = () => (botsPromise ||= fetch("data/bots.json").then((r) => r.json()).then((data) => {
    const byAge = [...data.bots].sort((a, b) => a.published.localeCompare(b.published));
    byAge.forEach((b, i) => (b.no = String(i + 1).padStart(3, "0")));
    for (const b of data.bots) {
      b.tagKeys = new Set(b.tags.map((t) => norm(t.name)));
      b.hay = [b.title, b.character, b.blurb, b.notes, ...b.tags.map((t) => t.name)].join(" ").toLowerCase();
    }
    const up = document.getElementById("updated");
    if (up) up.textContent = " · files synced " + data.updated;
    return data;
  }));
  const loadWorlds = () => fetch("data/worlds.json").then((r) => r.json());

  function tile(b) {
    const fresh = Date.now() - Date.parse(b.published) < 30 * 864e5;
    const a = el("a", { className: "tile", href: home + "#file/" + b.slug },
      el("img", { src: b.avatar, alt: "", loading: "lazy", width: 640, height: 935 }),
      el("span", { className: "no", textContent: "FILE " + b.no }),
      fresh ? el("span", { className: "badge", textContent: "NEW" })
        : b.card ? el("span", { className: "badge dl", textContent: "CARD ↓", title: "Card download available" }) : null,
      el("div", { className: "meta" },
        el("h3", { textContent: b.title }),
        el("div", { className: "sub" },
          el("span", { textContent: b.character || "" }),
          el("span", { textContent: short(b.chats) + " chats" }))));
    a.setAttribute("aria-label", `${b.title}${b.character ? ", " + b.character : ""}, ${b.chats} chats`);
    return a;
  }

  // ---- database (Supabase), only when config.js has it ----
  const cfg = window.SITE_CONFIG || {};
  let dbPromise;
  const db = () => {
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return Promise.resolve(null);
    return (dbPromise ||= import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm")
      .then(({ createClient }) => createClient(cfg.supabaseUrl, cfg.supabaseAnonKey))
      .catch(() => null));
  };
  let adminPromise;
  const isAdmin = async () => {
    const sb = await db();
    if (!sb) return false;
    const { data: { session } } = await sb.auth.getSession();
    if (!session || session.user.is_anonymous) return false;
    return (adminPromise ||= sb.rpc("is_admin").then(({ data }) => !!data));
  };
  let mdPromise;
  const markdown = () => (mdPromise ||= Promise.all([
    import("https://cdn.jsdelivr.net/npm/marked@12/+esm"),
    import("https://cdn.jsdelivr.net/npm/dompurify@3/+esm"),
  ]).then(([m, p]) => (text) => p.default.sanitize(m.marked.parse(text || ""), { ADD_ATTR: ["target"] })));

  // ---- comments: any page can host a thread, e.g. "post:hello", "bot:the-rank-test", "world:morcadia" ----
  async function comments(box, thread) {
    box.replaceChildren();
    const sb = await db();
    if (!sb) { box.hidden = true; return; }
    box.hidden = false;
    const admin = await isAdmin();
    const head = el("h3", { className: "c-head", textContent: "Comments" });
    const list = el("div", { className: "c-list" });
    const status = el("p", { className: "c-status dim" });
    const name = el("input", { placeholder: "Name", maxLength: 40, value: localStorage.getItem("sweepercom-name") || "", required: true });
    const body = el("textarea", { placeholder: "Say something…", maxLength: 2000, rows: 3, required: true });
    const send = el("button", { className: "btn primary", type: "submit", textContent: "Post comment" });
    const replying = el("p", { className: "c-replying dim", hidden: true });
    let parent = null;
    const form = el("form", { className: "c-form" }, replying, el("div", { className: "c-row" }, name), body,
      el("div", { className: "c-row" }, send, status));
    if (admin) name.replaceWith(el("span", { className: "c-me", textContent: "Posting as Sweepercom ★" }));
    box.append(head, list, form);

    const { data: { session } } = await sb.auth.getSession();
    const me = session?.user?.id;

    async function load() {
      const { data, error } = await sb.from("comments").select("id,parent,name,body,created_at,is_owner,hidden,user_id")
        .eq("thread", thread).order("created_at");
      if (error) { status.textContent = "Comments are unavailable right now."; return; }
      head.textContent = `Comments (${data.length})`;
      const kids = new Map();
      for (const c of data) if (c.parent) kids.set(c.parent, [...(kids.get(c.parent) || []), c]);
      const render = (c) => {
        const actions = el("span", { className: "c-actions" });
        if (!c.parent) actions.append(el("button", { type: "button", textContent: "Reply", onclick: () => {
          parent = c.id; replying.hidden = false; replying.replaceChildren("Replying to " + c.name + " · ",
            el("button", { type: "button", textContent: "cancel", onclick: () => { parent = null; replying.hidden = true; } }));
          body.focus();
        } }));
        if (admin) actions.append(el("button", { type: "button", textContent: c.hidden ? "Unhide" : "Hide",
          onclick: async () => { await sb.from("comments").update({ hidden: !c.hidden }).eq("id", c.id); load(); } }));
        if (admin || c.user_id === me) actions.append(el("button", { type: "button", textContent: "Delete",
          onclick: async () => { if (confirm("Delete this comment?")) { await sb.from("comments").delete().eq("id", c.id); load(); } } }));
        return el("article", { className: "c" + (c.hidden ? " c-hidden" : "") + (c.is_owner ? " c-owner" : "") },
          el("header", {}, el("b", { textContent: c.is_owner ? "Sweepercom ★" : c.name }),
            el("time", { dateTime: c.created_at, title: new Date(c.created_at).toLocaleString(), textContent: ago(c.created_at) }), actions),
          el("p", { textContent: c.body }),
          (kids.get(c.id) || []).length ? el("div", { className: "c-kids" }, kids.get(c.id).map(render)) : null);
      };
      list.replaceChildren(...data.filter((c) => !c.parent).map(render));
      if (!data.length) list.append(el("p", { className: "dim", textContent: "No comments yet. Be the first." }));
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const who = admin ? "Sweepercom" : name.value.trim();
      const text = body.value.trim();
      if (!who || !text) return;
      send.disabled = true;
      status.textContent = "Posting…";
      let { data: { session } } = await sb.auth.getSession();
      if (!session) {
        const res = await sb.auth.signInAnonymously();
        if (res.error) { status.textContent = "Couldn't sign you in to comment: " + res.error.message; send.disabled = false; return; }
      }
      const { error } = await sb.from("comments").insert({ thread, parent, name: who, body: text });
      send.disabled = false;
      if (error) { status.textContent = error.message.includes("Slow down") ? "Slow down: 5 comments per 10 minutes." : "Couldn't post: " + error.message; return; }
      if (!admin) localStorage.setItem("sweepercom-name", who);
      body.value = ""; parent = null; replying.hidden = true; status.textContent = "";
      load();
    });
    load();
  }

  window.SW = { el, short, norm, ago, date, home, page, loadBots, loadWorlds, tile, db, isAdmin, markdown, comments };
})();
