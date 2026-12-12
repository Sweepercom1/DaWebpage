// admin.html: sign in, write and edit posts (markdown, image uploads), moderate comments.
(() => {
  const { el } = SW;
  const main = document.getElementById("main");
  const KINDS = { blog: "Blog", forum: "Forum", news: "News" };
  const slugify = (s) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_-]+/g, "-").slice(0, 80);

  SW.db().then(async (sb) => {
    if (!sb) return setup();
    const { data: { session } } = await sb.auth.getSession();
    if (!session || session.user.is_anonymous) return login(sb);
    if (!(await SW.isAdmin())) return notAdmin(sb, session.user);
    office(sb);
  });

  const head = (title, ...rest) => el("section", { className: "page-head" },
    el("p", { className: "mono red", textContent: "BACK OFFICE" }), el("h1", { textContent: title }), ...rest);

  function setup() {
    main.append(head("Connect the database"),
      el("section", { className: "files prose" },
        el("p", { textContent: "Posts and comments need a free Supabase project. Once, from start to finish:" }),
        el("ol", {},
          el("li", {}, "Make a project at ", el("a", { href: "https://supabase.com/dashboard", target: "_blank", rel: "noopener", textContent: "supabase.com" }), "."),
          el("li", {}, "SQL Editor → New query → paste ", el("code", { textContent: "supabase/schema.sql" }), " from the repo → Run."),
          el("li", {}, "Authentication → Sign In / Providers → turn on ", el("b", { textContent: "Allow anonymous sign-ins" }), " (that's how visitors comment)."),
          el("li", {}, "Authentication → Users → Add user: your email and a password, auto-confirmed."),
          el("li", {}, "Project Settings → API: copy the Project URL and the anon public key into ", el("code", { textContent: "config.js" }), ", and push."),
          el("li", {}, "Come back here, sign in, and follow the last step it shows you."))));
  }

  function login(sb) {
    const email = el("input", { type: "email", placeholder: "Email", required: true, autocomplete: "username" });
    const pass = el("input", { type: "password", placeholder: "Password", required: true, autocomplete: "current-password" });
    const msg = el("p", { className: "dim" });
    const form = el("form", { className: "login" }, email, pass, el("button", { className: "btn primary", textContent: "Sign in" }), msg);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      msg.textContent = "Signing in…";
      const { error } = await sb.auth.signInWithPassword({ email: email.value, password: pass.value });
      if (error) { msg.textContent = error.message; return; }
      location.reload();
    });
    main.append(head("Sign in"), el("section", { className: "files" }, form));
  }

  function notAdmin(sb, user) {
    main.append(head("Almost there"),
      el("section", { className: "files prose" },
        el("p", { textContent: "You're signed in, but this account isn't an admin yet. In Supabase → SQL Editor, run:" }),
        el("pre", {}, el("code", { textContent: `insert into public.admins (user_id) values ('${user.id}');` })),
        el("p", {}, "Then ", el("a", { href: "admin.html", textContent: "reload this page" }), "."),
        el("button", { className: "btn", textContent: "Sign out", onclick: async () => { await sb.auth.signOut(); location.reload(); } })));
  }

  // ---- the office: posts and comments ----
  async function office(sb) {
    const tabs = el("div", { className: "chips" });
    const pane = el("div");
    main.append(head("Back office",
      el("button", { className: "btn", textContent: "Sign out", onclick: async () => { await sb.auth.signOut(); location.href = "./"; } })),
      el("section", { className: "files" }, tabs, pane));
    const show = (name) => {
      tabs.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.tab === name)));
      name === "posts" ? posts(sb, pane) : moderation(sb, pane);
    };
    for (const [k, label] of [["posts", "Posts"], ["comments", "Comments"]]) {
      const c = el("button", { className: "chip", type: "button", textContent: label });
      c.dataset.tab = k;
      c.addEventListener("click", () => show(k));
      tabs.append(c);
    }
    show("posts");
  }

  async function posts(sb, pane) {
    const { data: all = [] } = await sb.from("posts").select("*").order("created_at", { ascending: false });
    const list = el("nav", { className: "ed-list" });
    const editor = el("div", { className: "ed" });
    pane.replaceChildren(el("div", { className: "ed-wrap" }, list, editor));
    const drawList = (current) => {
      list.replaceChildren(
        el("button", { className: "btn primary", type: "button", textContent: "+ New post", onclick: () => edit(null) }),
        ...all.map((p) => el("button", { type: "button", className: "ed-item" + (p === current ? " on" : ""), onclick: () => edit(p) },
          el("b", { textContent: p.title }),
          el("span", { className: "mono dim", textContent: `${KINDS[p.kind]} · ${p.published ? "published" : "draft"}` }))));
    };

    async function edit(p) {
      drawList(p);
      const md = await SW.markdown();
      const f = {
        title: el("input", { value: p?.title || "", placeholder: "Title", required: true, className: "ed-title" }),
        slug: el("input", { value: p?.slug || "", placeholder: "url-slug", pattern: "[a-z0-9-]{1,80}", required: true }),
        kind: el("select", {}, Object.entries(KINDS).map(([v, t]) => el("option", { value: v, textContent: t, selected: p?.kind === v }))),
        tags: el("input", { value: (p?.tags || []).join(", "), placeholder: "tags, comma separated" }),
        cover: el("input", { value: p?.cover || "", placeholder: "Cover image URL (or upload)" }),
        pinned: el("input", { type: "checkbox", checked: !!p?.pinned }),
        published: el("input", { type: "checkbox", checked: !!p?.published }),
        body: el("textarea", { value: p?.body || "", placeholder: "Write in markdown. **bold**, *italic*, # heading, - list, [link](https://…), ![image](url)", rows: 22 }),
      };
      let slugTouched = !!p;
      f.slug.addEventListener("input", () => (slugTouched = true));
      f.title.addEventListener("input", () => { if (!slugTouched) f.slug.value = slugify(f.title.value); });
      const preview = el("div", { className: "prose ed-preview" });
      let t;
      const refresh = () => { clearTimeout(t); t = setTimeout(() => (preview.innerHTML = md(f.body.value)), 150); };
      f.body.addEventListener("input", refresh);
      refresh();

      const msg = el("span", { className: "dim" });
      const upload = (onDone, label) => {
        const input = el("input", { type: "file", accept: "image/*", hidden: true });
        input.addEventListener("change", async () => {
          const file = input.files[0];
          if (!file) return;
          msg.textContent = "Uploading…";
          const path = `posts/${Date.now()}-${slugify(file.name.replace(/\.[^.]+$/, "")) || "image"}.${(file.name.split(".").pop() || "png").toLowerCase()}`;
          const { error } = await sb.storage.from("media").upload(path, file, { contentType: file.type });
          if (error) { msg.textContent = "Upload failed: " + error.message; return; }
          onDone(sb.storage.from("media").getPublicUrl(path).data.publicUrl);
          msg.textContent = "Uploaded.";
        });
        return [input, el("button", { type: "button", className: "btn", textContent: label, onclick: () => input.click() })];
      };
      const insertAtCursor = (text) => {
        const { selectionStart: a, selectionEnd: b, value } = f.body;
        f.body.value = value.slice(0, a) + text + value.slice(b);
        f.body.focus();
        f.body.selectionStart = f.body.selectionEnd = a + text.length;
        refresh();
      };

      const save = el("button", { className: "btn primary", type: "submit", textContent: p ? "Save" : "Create" });
      const form = el("form", { className: "ed-form" },
        f.title,
        el("div", { className: "ed-row" }, el("label", {}, "Slug ", f.slug), el("label", {}, "Kind ", f.kind), el("label", { className: "grow" }, "Tags ", f.tags)),
        el("div", { className: "ed-row" }, el("label", { className: "grow" }, "Cover ", f.cover), upload((url) => (f.cover.value = url), "Upload cover")),
        el("div", { className: "ed-row" }, upload((url) => insertAtCursor(`\n![](${url})\n`), "Insert image"),
          el("label", {}, f.pinned, " Pinned"), el("label", {}, f.published, " Published")),
        el("div", { className: "ed-split" }, f.body, preview),
        el("div", { className: "ed-row" }, save,
          p ? el("a", { className: "btn", href: "posts.html?p=" + encodeURIComponent(p.slug), target: "_blank", textContent: "View ↗" }) : null,
          p ? el("button", { type: "button", className: "btn danger", textContent: "Delete", onclick: async () => {
            if (!confirm(`Delete "${p.title}"? Its comments stay in the database but won't show anywhere.`)) return;
            const { error } = await sb.from("posts").delete().eq("id", p.id);
            if (error) { msg.textContent = error.message; return; }
            all.splice(all.indexOf(p), 1);
            edit(null);
          } }) : null,
          msg));
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const row = {
          title: f.title.value.trim(), slug: f.slug.value.trim(), kind: f.kind.value,
          tags: f.tags.value.split(",").map((s) => s.trim().replace(/^#/, "")).filter(Boolean),
          cover: f.cover.value.trim() || null, pinned: f.pinned.checked, published: f.published.checked, body: f.body.value,
        };
        msg.textContent = "Saving…";
        const q = p ? sb.from("posts").update(row).eq("id", p.id) : sb.from("posts").insert(row);
        const { data, error } = await q.select().single();
        if (error) { msg.textContent = error.message.includes("duplicate") ? "That slug is taken." : error.message; return; }
        if (p) Object.assign(p, data); else all.unshift(data);
        msg.textContent = "Saved " + new Date().toLocaleTimeString();
        if (!p) edit(data); else drawList(p);
      });
      editor.replaceChildren(form);
    }

    const want = new URLSearchParams(location.search).get("edit");
    edit(all.find((x) => x.slug === want) || all[0] || null);
  }

  async function moderation(sb, pane) {
    const { data = [], error } = await sb.from("comments").select("*").order("created_at", { ascending: false }).limit(100);
    if (error) { pane.replaceChildren(el("p", { textContent: error.message })); return; }
    const link = (thread) => {
      const [kind, id] = thread.split(":");
      return kind === "post" ? "posts.html?p=" + id : kind === "world" ? "worlds.html?w=" + id : "./#file/" + id;
    };
    pane.replaceChildren(el("p", { className: "dim", textContent: "The latest 100 comments, everywhere on the site." }),
      ...data.map((c) => el("article", { className: "c" + (c.hidden ? " c-hidden" : "") },
        el("header", {}, el("b", { textContent: c.is_owner ? "Sweepercom ★" : c.name }),
          el("a", { className: "mono dim", href: link(c.thread), textContent: c.thread }),
          el("time", { textContent: SW.ago(c.created_at) }),
          el("span", { className: "c-actions" },
            el("button", { type: "button", textContent: c.hidden ? "Unhide" : "Hide", onclick: async () => {
              await sb.from("comments").update({ hidden: !c.hidden }).eq("id", c.id); moderation(sb, pane); } }),
            el("button", { type: "button", textContent: "Delete", onclick: async () => {
              if (confirm("Delete this comment?")) { await sb.from("comments").delete().eq("id", c.id); moderation(sb, pane); } } }))),
        el("p", { textContent: c.body }))));
    if (!data.length) pane.append(el("p", { className: "empty", textContent: "No comments yet." }));
  }
})();
