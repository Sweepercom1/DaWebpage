# Sweepercom

Sweepercom's OC character cards, worlds and lorebooks, plus posts and comments.

A static site (no build step), hosted on GitHub Pages:

| Page | What it is |
| --- | --- |
| `index.html` | Stats, the case-file gallery (`data/bots.json`), each bot's file with its card download and comments |
| `worlds.html` | Every world (`data/worlds.json`); `?w=<id>` shows one world with its bots and a lorebook browser (`lore/`) |
| `posts.html` | Blog, forum and news posts; `?p=<slug>` shows one post with comments |
| `admin.html` | Sign in, write and edit posts (markdown, image uploads), moderate comments |

## Bots: syncing from datacat

A GitHub Action (`.github/workflows/sync.yml`) runs every 12 hours: new bots, stats, avatars and notes appear on their own.
It needs two repo secrets, `DATACAT_CLIENT_ID` and `DATACAT_TOKEN` (Settings → Secrets and variables → Actions).

Card PNGs need a human check on datacat, so they take one tap: when bots are missing their card, the Action keeps an
issue labelled **cards** open. Comment `/cards` on it, open the datacat link that gets posted within 5 minutes, pass the
check, and the cards are fetched and published. (Or: Actions → Sync bots → Run workflow, with "fetch cards" ticked.)

Locally:

```
python tools/sync.py --keys <file with the datacat keys>            # refresh everything
python tools/sync.py --keys <file> --cards <folder of card PNGs>    # also copy matching cards from a folder
python tools/sync.py --keys <file> --fetch-missing                  # download missing cards (pip install pillow)
```

## Discord servers and friends

`data/servers.json` lists the Discord servers (first one is the main server) and friends' projects shown under
**Hangouts** on the home page. Add one with just `id`, `name`, `invite`, `role` and `blurb`; the sync fills in member
counts and icons (`python tools/sync.py --servers-only` does only that, no keys needed).

A friend's project can carry a `download` (name, file, preview, size, blurb, how): a downloadable Desktop Buddy, shown
under the project with a button. The `.buddy` files live in `buddies/`, their animated previews in `assets/buddies/`.
When the link also has a `bot`, that bot's file gets a **Desktop buddy ↓** button too.

## Worlds and lorebooks

Add or edit a world in `data/worlds.json` (summary, facts, sections, which bots, which lorebooks). Lorebooks are
SillyTavern JSON files in `lore/`; replace the file to update it. Lines marked `(SECRET)` show blurred until clicked.

## Posts and comments (Supabase)

1. Make a free project at supabase.com.
2. SQL Editor → paste `supabase/schema.sql` → Run.
3. Authentication → Sign In / Providers → turn on **Allow anonymous sign-ins** (visitors comment that way).
4. Authentication → Users → Add user: your email and a password, auto-confirmed.
5. Project Settings → API: put the Project URL and the anon public key in `config.js`, commit, push.
6. Open `admin.html`, sign in, and run the one SQL line it shows you to make yourself the admin.

The anon key is meant to be public; the rules in `schema.sql` decide what anyone can do. Visitors can comment
(5 per 10 minutes) and delete their own comments; only the admin can post, upload images, hide or delete comments.
The link to the back office is the small dot in the footer.

## Previewing locally

```
python -m http.server 8765
```

Then open http://localhost:8765.
