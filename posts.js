// posts.html: every published post (filter by kind), or one post (?p=<slug>) with its comments.
(() => {
  const { el } = SW;
  const main = document.getElementById("main");
  const slug = new URLSearchParams(location.search).get("p");
  const KINDS = { blog: "Blog", forum: "Forum", news: "News" };
  SW.loadBots(); // fills the footer's sync date

  SW.db().then(async (sb) => {
    if (!sb) {
      main.append(el("section", { className: "page-head" },
        el("p", { className: "mono red", textContent: "BULLETIN BOARD" }),
        el("h1", { textContent: "Posts" }),
        el("p", { className: "lede", textContent: "Nothing pinned to the board yet. Check back soon." })));
      return;
    }
    const admin = await SW.isAdmin();
    slug ? showPost(sb, admin) : showList(sb, admin);
  });

  async function showList(sb, admin) {
    const head = el("section", { className: "page-head" },
      el("p", { className: "mono red", textContent: "BULLETIN BOARD" }),
      el("h1", { textContent: "Posts" }),
      el("p", { className: "lede", textContent: "News, ramblings and threads to argue in." }),
      admin ? el("a", { className: "btn primary", href: "admin.html", textContent: "New post" }) : null);
    const chips = el("div", { className: "chips" });
    const list = el("div", { className: "posts-list" });
    main.append(head, el("section", { className: "files" }, chips, list));

    const { data, error } = await sb.from("posts").select("slug,title,kind,cover,tags,created_at,body,pinned,published")
      .order("pinned", { ascending: false }).order("created_at", { ascending: false });
    if (error) { list.append(el("p", { className: "empty", textContent: "Couldn't load posts." })); return; }
    let kind = "";
    const draw = () => {
      const shown = data.filter((p) => !kind || p.kind === kind);
      list.replaceChildren(...shown.map((p) => el("a", { className: "post-row", href: "?p=" + encodeURIComponent(p.slug) },
        p.cover ? el("img", { src: p.cover, alt: "", loading: "lazy" }) : el("div", { className: "post-row-blank" }),
        el("div", {},
          el("p", { className: "mono" }, el("span", { className: "red", textContent: KINDS[p.kind] }),
            p.pinned ? " · PINNED" : "", p.published ? "" : el("span", { className: "dim", textContent: " · DRAFT" })),
          el("h2", { textContent: p.title }),
          el("p", { className: "dim", textContent: excerpt(p.body) }),
          el("time", { className: "mono dim", textContent: SW.date(p.created_at) })))));
      if (!shown.length) list.append(el("p", { className: "empty", textContent: "Nothing here yet." }));
    };
    for (const [k, label] of [["", "All"], ...Object.entries(KINDS)]) {
      const c = el("button", { className: "chip", type: "button", textContent: label });
      c.setAttribute("aria-pressed", String(k === kind));
      c.addEventListener("click", () => {
        kind = k;
        chips.querySelectorAll(".chip").forEach((x) => x.setAttribute("aria-pressed", String(x === c)));
        draw();
      });
      chips.append(c);
    }
    draw();
  }

  async function showPost(sb, admin) {
    const { data: p } = await sb.from("posts").select("*").eq("slug", slug).maybeSingle();
    if (!p) {
      main.append(el("section", { className: "page-head" }, el("h1", { textContent: "Not found" }),
        el("p", {}, el("a", { href: "posts.html", textContent: "← All posts" }))));
      return;
    }
    document.title = `${p.title} · Sweepercom`;
    const md = await SW.markdown();
    const body = el("div", { className: "prose" });
    body.innerHTML = md(p.body); // sanitized by DOMPurify inside SW.markdown
    body.querySelectorAll("a[href^='http']").forEach((a) => { a.target = "_blank"; a.rel = "noopener"; });
    main.append(el("article", { className: "post" },
      el("a", { className: "mono dim", href: "posts.html", textContent: "← All posts" }),
      el("p", { className: "mono" }, el("span", { className: "red", textContent: KINDS[p.kind] }),
        " · " + SW.date(p.created_at), p.published ? "" : " · DRAFT"),
      el("h1", { textContent: p.title }),
      p.tags?.length ? el("div", { className: "ftags" }, p.tags.map((t) => el("span", { textContent: "#" + t }))) : null,
      admin ? el("a", { className: "btn", href: "admin.html?edit=" + encodeURIComponent(p.slug), textContent: "Edit post" }) : null,
      p.cover ? el("img", { className: "post-cover", src: p.cover, alt: "" }) : null,
      body),
      el("section", { className: "post comments", id: "p-comments", hidden: true }));
    SW.comments(document.getElementById("p-comments"), "post:" + p.slug);
  }

  function excerpt(md) {
    const t = (md || "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[#>*_`~-]+/g, " ").replace(/\s+/g, " ").trim();
    return t.length > 180 ? t.slice(0, 180).replace(/\s\S*$/, "") + "…" : t;
  }
})();
