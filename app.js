(() => {
  const $ = (s) => document.querySelector(s);
  const el = (tag, props = {}, ...kids) => {
    const n = Object.assign(document.createElement(tag), props);
    n.append(...kids.filter((k) => k != null && k !== false));
    return n;
  };
  const short = (n) =>
    n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, "") + "M"
    : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 1 : 2).replace(/\.?0+$/, "") + "k"
    : String(n);
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const DAY = 864e5;

  // ---- age gate ----
  const gate = $("#gate");
  if (localStorage.getItem("sweepercom-18") !== "yes") {
    gate.hidden = false;
    document.body.style.overflow = "hidden";
    $("#gate-yes").focus();
  }
  $("#gate-yes").addEventListener("click", () => {
    localStorage.setItem("sweepercom-18", "yes");
    gate.hidden = true;
    document.body.style.overflow = "";
  });

  const state = { bots: [], q: "", sort: "new", tags: new Set() };

  fetch("data/bots.json")
    .then((r) => r.json())
    .then((data) => {
      const c = data.creator;
      $("#stats").append(
        ...[["Bots", c.bots], ["Chats", c.chats], ["Messages", c.messages], ["Followers", c.followers]].map(([k, v]) =>
          el("div", {}, el("dt", { textContent: k }), el("dd", { textContent: short(v), title: v.toLocaleString() })))
      );
      $("#updated").textContent = "files synced " + data.updated;
      // file numbers by publish order: the oldest bot is 001
      const byAge = [...data.bots].sort((a, b) => a.published.localeCompare(b.published));
      byAge.forEach((b, i) => (b.no = String(i + 1).padStart(3, "0")));
      for (const b of data.bots) {
        b.tagKeys = new Set(b.tags.map((t) => norm(t.name)));
        b.hay = [b.title, b.character, b.blurb, b.notes, ...b.tags.map((t) => t.name)].join(" ").toLowerCase();
      }
      state.bots = data.bots;
      buildChips();
      render();
      route();
    })
    .catch(() => {
      $("#grid").append(el("p", { className: "empty", textContent: "Couldn't load the files. Try a refresh." }));
    });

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
    const clear = el("button", { className: "chip clear", type: "button", textContent: "Clear filters", hidden: true });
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
    let list = state.bots.filter((b) =>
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

  function tile(b) {
    const fresh = Date.now() - Date.parse(b.published) < 30 * DAY;
    const a = el("a", { className: "tile", href: "#file/" + b.slug },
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

  // ---- file dialog, opened from #file/<slug> ----
  const dlg = $("#file");
  let lastScroll = 0;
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
    if (!b.card) acts.push(el("span", { className: "note", textContent: "Card download coming soon." }));
    $("#f-actions").replaceChildren(...acts);
    const parts = (b.notes || b.blurb || "").split(/\s*━{3,}[^━]{0,4}━{3,}\s*/).map((s) => s.trim()).filter(Boolean);
    $("#f-notes").replaceChildren(...parts.map((p) => el("p", { textContent: p })));
    $("#f-first").hidden = !b.firstMes;
    $("#f-first").open = false;
    $("#f-first-text").textContent = b.firstMes || "";
    document.title = `${b.title} · Sweepercom`;
    if (!dlg.open) dlg.showModal();
    dlg.scrollTop = 0;
  }
  function close() {
    if (location.hash.startsWith("#file/")) {
      lastScroll = window.scrollY;
      history.pushState("", document.title, location.pathname + location.search);
      window.scrollTo(0, lastScroll);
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
