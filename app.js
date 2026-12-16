// The home page: stats, the case-file gallery, the file dialog, and strips for worlds and posts.
(() => {
  const { el, short, norm, tile } = SW;
  const $ = (s) => document.querySelector(s);
  const state = { bots: [], q: "", sort: "new", tags: new Set() };

  SW.loadBots()
    .then((data) => {
      const c = data.creator;
      $("#stats").append(
        ...[["Bots", c.bots], ["Chats", c.chats], ["Messages", c.messages], ["Followers", c.followers]].map(([k, v]) =>
          el("div", {}, el("dt", { textContent: k }), el("dd", { textContent: short(v), title: v.toLocaleString() })))
      );
      state.bots = data.bots;
      buildChips();
      render();
      route();
    })
    .catch(() => {
      $("#grid").append(el("p", { className: "empty", textContent: "Couldn't load the files. Try a refresh." }));
    });

  // ---- worlds strip ----
  SW.loadWorlds().then(({ worlds }) => {
    $("#worlds-row").append(...worlds.map((w) =>
      el("a", { className: "world-card", href: "worlds.html?w=" + w.id },
        el("img", { src: w.banner, alt: "", loading: "lazy" }),
        el("div", {}, el("h3", { textContent: w.name }), el("p", { textContent: w.tagline }),
          el("span", { className: "mono dim", textContent: `${w.bots.length} bots · ${w.lorebooks.length} lorebook${w.lorebooks.length > 1 ? "s" : ""}` })))));
  });

  // ---- hangouts: Discord servers and friends' projects ----
  fetch("data/servers.json").then((r) => r.json()).then(({ servers = [], links = [] }) => {
    $("#servers-row").append(...servers.filter((s) => !s.dead).map((s, i) =>
      el("a", { className: "server" + (i === 0 ? " main" : ""), href: "https://discord.gg/" + s.invite, target: "_blank", rel: "noopener" },
        el("img", { src: s.icon || "assets/sweepercom.webp", alt: "", loading: "lazy", width: 64, height: 64 }),
        el("div", {},
          el("p", { className: "mono red", textContent: s.role }),
          el("h3", { textContent: s.name }),
          el("p", { className: "dim", textContent: s.blurb }),
          el("span", { className: "mono dim" }, s.members ? s.members.toLocaleString() + " members · " : "", el("b", { textContent: "Join ↗" }))))));
    $("#friends-row").append(...links.map((l) =>
      el("div", { className: "friend" },
        el("a", { href: l.url, target: "_blank", rel: "noopener" }, el("img", { src: l.image, alt: "", loading: "lazy" })),
        el("div", {},
          el("p", { className: "mono dim", textContent: l.by }),
          el("h3", {}, el("a", { href: l.url, target: "_blank", rel: "noopener", textContent: l.name + " ↗" })),
          el("p", { className: "dim", textContent: l.blurb }),
          l.bot ? el("a", { className: "mono red", href: "#file/" + l.bot, textContent: l.botLabel + " →" }) : null),
        l.download ? buddyCard(l.download) : null)));
    state.buddies = links.filter((l) => l.download && l.bot);
    if (dlg.open) route(); // a bot file opened before this loaded gets its buddy button
  }).catch(() => ($("#hangouts").hidden = true));
  function buddyCard(d) {
    return el("div", { className: "buddy-dl" },
      el("img", { src: d.preview, alt: d.name + ", animated", loading: "lazy", width: 120, height: 120 }),
      el("div", {},
        el("p", { className: "mono red", textContent: "DESKTOP BUDDY" }),
        el("h4", { textContent: d.name }),
        el("p", { className: "dim", textContent: d.blurb }),
        el("a", { className: "btn primary", href: d.file, download: d.file.split("/").pop(), textContent: `Download ${d.name} ↓` }),
        el("p", { className: "mono dim small", textContent: `.buddy · ${d.size} · ${d.how}` })));
  }

  // ---- latest posts strip (only when the database is set up) ----
  SW.db().then(async (sb) => {
    if (!sb) return;
    const { data } = await sb.from("posts").select("slug,title,kind,cover,created_at,body").eq("published", true)
      .order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(3);
    if (!data?.length) return;
    $("#posts-strip").hidden = false;
    $("#posts-row").append(...data.map(postCard));
  });
  function postCard(p) {
    return el("a", { className: "post-card", href: "posts.html?p=" + encodeURIComponent(p.slug) },
      p.cover ? el("img", { src: p.cover, alt: "", loading: "lazy" }) : null,
      el("div", {}, el("span", { className: "mono red", textContent: p.kind }),
        el("h3", { textContent: p.title }), el("time", { className: "dim", textContent: SW.date(p.created_at) })));
  }

  // ---- tag chips: every standard tag, plus custom tags (worlds, events) used on 2+ bots ----
  function buildChips() {
    const counts = new Map();
    for (const b of state.bots)
      for (const t of b.tags) {
        const k = norm(t.name);
        const cur = counts.get(k) || { name: t.name, emoji: t.emoji, custom: !!t.custom, n: 0 };
        if (!t.custom) Object.assign(cur, { name: t.name, emoji: t.emoji, custom: false });
        cur.n++;
        counts.set(k, cur);
      }
    const list = [...counts.entries()]
      .filter(([, t]) => !t.custom || t.n >= 2)
      .filter(([, t]) => t.n < state.bots.length) // a tag every bot has filters nothing
      .sort((a, b) => a[1].custom - b[1].custom || b[1].n - a[1].n);
    const box = $("#chips");
    const clear = el("button", { className: "chip clear", type: "button", textContent: "Clear filters", hidden: true });
    for (const [key, t] of list) {
      const chip = el("button", { className: "chip", type: "button" },
        (t.emoji ? t.emoji + " " : t.custom ? "#" : "") + t.name, el("small", { textContent: t.n }));
      chip.setAttribute("aria-pressed", "false");
      chip.addEventListener("click", () => {
        state.tags.has(key) ? state.tags.delete(key) : state.tags.add(key);
        chip.setAttribute("aria-pressed", String(state.tags.has(key)));
        clear.hidden = !state.tags.size;
        render();
      });
      box.append(chip);
    }
    clear.addEventListener("click", () => {
      state.tags.clear();
      box.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", "false"));
      clear.hidden = true;
      render();
    });
    box.append(clear);
  }

  $("#q").addEventListener("input", (e) => { state.q = e.target.value.trim().toLowerCase(); render(); });
  $("#sort").addEventListener("change", (e) => { state.sort = e.target.value; render(); });

  function render() {
    const words = state.q.split(/\s+/).filter(Boolean);
    const list = state.bots.filter((b) =>
      [...state.tags].every((t) => b.tagKeys.has(t)) && words.every((w) => b.hay.includes(w)));
    const sorts = {
      new: (a, b) => b.published.localeCompare(a.published),
      old: (a, b) => a.published.localeCompare(b.published),
      chats: (a, b) => b.chats - a.chats,
      messages: (a, b) => b.messages - a.messages,
    };
    list.sort(sorts[state.sort]);
    $("#count").textContent = `${list.length} / ${state.bots.length} files`;
    const grid = $("#grid");
    grid.replaceChildren(...list.map(tile));
    if (!list.length) grid.append(el("p", { className: "empty", textContent: "No files match. Loosen the filters." }));
  }

  // ---- file dialog, opened from #file/<slug> ----
  const dlg = $("#file");
  function open(b) {
    $("#f-img").src = b.avatar;
    $("#f-img").alt = b.character || b.title;
    $("#f-no").textContent = `FILE ${b.no} · ${b.published}`;
    $("#f-title").textContent = b.title;
    $("#f-char").textContent = b.character ? "Featuring " + b.character : "";
    const stats = [["Chats", b.chats], ["Messages", b.messages], ["Tokens", b.tokens]];
    if (b.greetings != null) stats.push(["Intros", b.greetings]);
    if (b.lore) stats.push(["Lore entries", b.lore]);
    $("#f-stats").replaceChildren(...stats.map(([k, v]) =>
      el("div", {}, el("dt", { textContent: k }), el("dd", { textContent: typeof v === "number" && v >= 1e4 ? short(v) : v.toLocaleString() }))));
    $("#f-tags").replaceChildren(...b.tags.map((t) =>
      el("span", { className: t.custom ? "custom" : "", textContent: t.custom ? "#" + t.name : (t.emoji ? t.emoji + " " : "") + t.name })));
    const acts = [];
    if (b.card) acts.push(el("a", { className: "btn primary", href: b.card, download: b.slug + ".png", textContent: "Download card ↓" }));
    acts.push(el("a", { className: "btn", href: b.janitor, target: "_blank", rel: "noopener", textContent: "Chat on Janitor ↗" }));
    for (const l of (state.buddies || []).filter((x) => x.bot === b.slug))
      acts.push(el("a", { className: "btn", href: l.download.file, download: l.download.file.split("/").pop(),
        title: l.download.how, textContent: "Desktop buddy ↓" }));
    if (!b.card) acts.push(el("span", { className: "note", textContent: "Card download coming soon." }));
    $("#f-actions").replaceChildren(...acts);
    const parts = (b.notes || b.blurb || "").split(/\s*━{3,}[^━]{0,4}━{3,}\s*/).map((s) => s.trim()).filter(Boolean);
    $("#f-notes").replaceChildren(...parts.map((p) => el("p", { textContent: p })));
    $("#f-first").hidden = !b.firstMes;
    $("#f-first").open = false;
    $("#f-first-text").textContent = b.firstMes || "";
    SW.comments($("#f-comments"), "bot:" + b.slug);
    document.title = `${b.title} · Sweepercom`;
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }
  function close() {
    if (location.hash.startsWith("#file/")) {
      const y = window.scrollY;
      history.pushState("", document.title, location.pathname + location.search);
      window.scrollTo(0, y);
    }
    if (dlg.open) dlg.close();
    document.title = "Sweepercom · OC character cards";
  }
  function route() {
    const m = location.hash.match(/^#file\/(.+)$/);
    const b = m && state.bots.find((x) => x.slug === decodeURIComponent(m[1]));
    if (b) open(b);
    else if (dlg.open) dlg.close();
  }
  window.addEventListener("hashchange", route);
  $("#f-close").addEventListener("click", close);
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
})();
