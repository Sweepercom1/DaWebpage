// worlds.html: the list of worlds, or one world (?w=<id>) with its bots and a lorebook browser.
(() => {
  const { el } = SW;
  const main = document.getElementById("main");
  const id = new URLSearchParams(location.search).get("w");

  Promise.all([SW.loadWorlds(), SW.loadBots()]).then(([{ worlds }, data]) => {
    const world = worlds.find((w) => w.id === id);
    world ? showWorld(world, data.bots) : showList(worlds);
  });

  function showList(worlds) {
    document.title = "Worlds · Sweepercom";
    main.append(el("section", { className: "page-head" },
      el("p", { className: "mono red", textContent: "ARCHIVE · SETTINGS" }),
      el("h1", { textContent: "Worlds" }),
      el("p", { className: "lede", textContent: "Where the bots live. Every world here comes with its lorebook, ready for SillyTavern or Janitor." })),
      el("section", { className: "worlds-list" }, worlds.map((w) =>
        el("a", { className: "world-card big", href: "?w=" + w.id },
          el("img", { src: w.banner, alt: "" }),
          el("div", {}, el("h2", { textContent: w.name }), el("p", { textContent: w.tagline }),
            el("span", { className: "mono dim", textContent: `${w.bots.length} bots · ${w.lorebooks.length} lorebook${w.lorebooks.length > 1 ? "s" : ""}` }))))));
  }

  function showWorld(w, bots) {
    document.title = `${w.name} · Sweepercom`;
    const mine = w.bots.map((s) => bots.find((b) => b.slug === s)).filter(Boolean);
    main.append(
      el("section", { className: "world-hero" },
        el("img", { src: w.banner, alt: "" }),
        el("div", { className: "world-hero-copy" },
          el("a", { className: "mono dim", href: "worlds.html", textContent: "← All worlds" }),
          el("h1", { textContent: w.name }),
          el("p", { className: "lede", textContent: w.tagline }))),
      el("section", { className: "world-body" },
        el("div", { className: "world-text" }, w.summary.map((p) => el("p", { textContent: p }))),
        el("dl", { className: "world-facts" }, w.facts.map(([k, v]) => el("div", {}, el("dt", { textContent: k }), el("dd", { textContent: v }))))),
      ...w.sections.map((s) => el("section", { className: "world-section" },
        el("h2", { textContent: s.title }),
        el("div", { className: "kv-grid" }, s.items.map(([k, v]) => el("div", {}, el("h3", { textContent: k }), el("p", { textContent: v })))))),
      mine.length ? el("section", { className: "world-section" },
        el("h2", { textContent: "Bots set here" }),
        el("div", { className: "grid" }, mine.map(SW.tile))) : null,
      lorebook(w),
      el("section", { className: "world-section comments", id: "w-comments", hidden: true }));
    SW.comments(document.getElementById("w-comments"), "world:" + w.id);
  }

  // ---- lorebook browser ----
  function lorebook(w) {
    const box = el("section", { className: "world-section lore" });
    const tabs = el("div", { className: "lore-tabs", role: "tablist" });
    const tools = el("div", { className: "toolbar" });
    const q = el("input", { type: "search", placeholder: "Search the lorebook…", ariaLabel: "Search the lorebook" });
    const cat = el("select", { ariaLabel: "Category" });
    const dl = el("a", { className: "btn primary", textContent: "Download lorebook ↓" });
    tools.append(q, cat, dl);
    const count = el("p", { className: "mono dim" });
    const list = el("div", { className: "lore-list" });
    box.append(el("div", { className: "files-head" }, el("h2", { textContent: "Lorebook" }), count),
      el("p", { className: "dim small", textContent: "SillyTavern format; imports into Janitor too. Spoilers are blurred: click to read them." }),
      tabs, tools, list);

    let entries = [];
    const books = {};
    async function pick(book, button) {
      tabs.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", String(b === button)));
      dl.href = book.file;
      dl.download = `${book.label} (lorebook).json`;
      books[book.file] ||= fetch(book.file).then((r) => r.json());
      const data = await books[book.file];
      entries = Object.values(data.entries).filter((e) => !e.disable).sort((a, b) => (a.displayIndex ?? a.uid) - (b.displayIndex ?? b.uid));
      const cats = [...new Set(entries.map((e) => e.extensions?.janitor_category || "other"))];
      cat.replaceChildren(el("option", { value: "", textContent: "All categories" }),
        ...cats.map((c) => el("option", { value: c, textContent: c[0].toUpperCase() + c.slice(1) })));
      cat.hidden = cats.length < 2;
      draw();
    }
    for (const book of w.lorebooks) {
      const b = el("button", { type: "button", role: "tab", textContent: book.label });
      b.addEventListener("click", () => pick(book, b));
      tabs.append(b);
    }
    tabs.hidden = w.lorebooks.length < 2;
    pick(w.lorebooks[0], tabs.firstChild);

    function draw() {
      const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const shown = entries.filter((e) =>
        (!cat.value || (e.extensions?.janitor_category || "other") === cat.value) &&
        words.every((x) => (e.comment + " " + e.key.join(" ") + " " + e.content).toLowerCase().includes(x)));
      count.textContent = `${shown.length} / ${entries.length} entries`;
      list.replaceChildren(...shown.map((e) => el("details", { className: "lore-entry" },
        el("summary", {}, el("span", { textContent: e.comment }),
          el("span", { className: "mono dim", textContent: e.constant ? "always on" : e.extensions?.janitor_category || "" })),
        el("p", { className: "keys mono dim", textContent: "Keys: " + e.key.join(", ") }),
        render(e.content))));
      if (!shown.length) list.append(el("p", { className: "empty", textContent: "Nothing matches." }));
    }
    q.addEventListener("input", draw);
    cat.addEventListener("change", draw);
    return box;
  }

  // a lorebook entry as safe DOM: headings, bullets, **bold**, and (SECRET) lines blurred until clicked
  function render(text) {
    const out = el("div", { className: "lore-text" });
    let ul = null;
    for (const raw of text.split("\n")) {
      const line = raw.trimEnd();
      if (!line.trim() || line.trim() === "---") { ul = null; continue; }
      const h = line.match(/^#{2,4}\s+(.*)$/);
      if (h) { ul = null; if (!out.childNodes.length) continue; out.append(el("h4", {}, inline(h[1]))); continue; }
      const li = line.match(/^\s*[-*•]\s+(.*)$/);
      if (li) { if (!ul) out.append(ul = el("ul")); ul.append(el("li", {}, inline(li[1]))); continue; }
      ul = null;
      out.append(el("p", {}, inline(line)));
    }
    return out;
  }
  function inline(s) {
    const i = s.search(/\(SECRET\)/i);
    if (i >= 0) {
      const spoiler = el("span", { className: "spoiler", title: "Spoiler: click to read", tabIndex: 0 }, bold(s.slice(i)));
      const reveal = () => spoiler.classList.add("open");
      spoiler.addEventListener("click", reveal);
      spoiler.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); reveal(); } });
      return [bold(s.slice(0, i)), spoiler];
    }
    return bold(s);
  }
  function bold(s) {
    return s.split("**").map((part, i) => (i % 2 ? el("b", { textContent: part }) : document.createTextNode(part)));
  }
})();
