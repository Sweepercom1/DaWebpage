"""Pull Sweepercom's bots from datacat into the site.

    python tools/sync.py                          # refresh data/bots.json, avatars and note images
    python tools/sync.py --cards ../images        # also copy matching card PNGs from a folder
    python tools/sync.py --fetch-missing          # download card PNGs the site doesn't have yet
                                                  # (datacat asks for a quick human check in your browser)
    python tools/sync.py --servers-only           # just refresh Discord member counts and icons (no keys needed)

Keys: DATACAT_CLIENT_ID and DATACAT_TOKEN from the environment, or from a file given with --keys
(a .env or a datacat.txt with client_id="..." / API_token="..."), or from tools/.datacat (gitignored).
Pillow is needed only for --fetch-missing (pip install pillow).
"""
import argparse
import base64
import hashlib
import io
import json
import os
import re
import shutil
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zlib
from datetime import datetime, timezone
from pathlib import Path

CREATOR = "a25e6a53-ca72-4114-a4d4-0da67e5acbf5"  # Sweepercom on Janitor (public)
API = "https://datacat.run/api/client/v1"
INSTALL = "sweepercom-site-sync-v1"
UA = "card-site-sync/1.0"
ROOT = Path(__file__).resolve().parent.parent
DATA, BOTS_IMG, NOTES_IMG, CARDS = ROOT / "data", ROOT / "assets/bots", ROOT / "assets/notes", ROOT / "cards"
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)


def keys(path):
    cid, tok = os.getenv("DATACAT_CLIENT_ID", ""), os.getenv("DATACAT_TOKEN", "")
    for f in [Path(path)] if path else [ROOT / "tools/.datacat"]:
        if (not cid or not tok) and f.exists():
            text = f.read_text(encoding="utf-8", errors="replace")
            m1 = re.search(r'(?:DATACAT_CLIENT_ID|client_?id)\s*[=:]\s*"?([^"\s]+)', text, re.I)
            m2 = re.search(r'(?:DATACAT_TOKEN|api_?token)\s*[=:]\s*"?([^"\s]+)', text, re.I)
            cid, tok = cid or (m1.group(1) if m1 else ""), tok or (m2.group(1) if m2 else "")
    if not cid:
        sys.exit("no datacat keys: set DATACAT_CLIENT_ID / DATACAT_TOKEN or pass --keys <file>")
    return cid, tok


class DataCat:
    def __init__(self, cid, tok):
        self.headers = {"X-Datacat-Client-Id": cid, "X-Datacat-Installation-Id": INSTALL, "User-Agent": UA}
        if tok:
            self.headers["Authorization"] = f"Bearer {tok}"

    def call(self, method, path, params=None, body=None, lease=None):
        params = {k: v for k, v in (params or {}).items() if v not in (None, "")}
        url = API + path + ("?" + urllib.parse.urlencode(params) if params else "")
        headers = dict(self.headers, **({"X-Datacat-Verification-Lease": lease} if lease else {}))
        data = None
        if body is not None:
            data, headers["Content-Type"] = json.dumps(body).encode(), "application/json"
        for attempt in range(3):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, data, headers, method=method), timeout=30) as r:
                    return json.loads(r.read())
            except urllib.error.HTTPError as e:
                if e.code == 429 and attempt < 2:
                    wait = int(e.headers.get("Retry-After") or 30)
                    print(f"  rate limited, waiting {wait}s")
                    time.sleep(wait)
                    continue
                try:
                    payload = json.loads(e.read())
                except ValueError:
                    payload = {}
                raise RuntimeError(f"{method} {path}: {e.code} {payload.get('error') or ''} {payload.get('message') or ''}")

    def lease(self):
        start = self.call("POST", "/verifications", body={"installationId": INSTALL, "clientName": "sweepercom-site",
                                                          "clientVersion": "1.0", "action": "character-import"})
        url = start["verificationUriComplete"]
        print(f"\ndatacat wants a human check before card downloads:\n  {url}\n")
        if os.getenv("CARD_CHECK_ISSUE"):  # running on GitHub: post the link where the phone gets pinged
            who = os.getenv("GITHUB_REPOSITORY_OWNER")
            post_issue_comment(os.environ["CARD_CHECK_ISSUE"],
                               (f"@{who} " if who else "") +
                               f"datacat's check is up. Open this within 5 minutes and tick the Cloudflare box: {url}"
                               "\n\nI'll fetch the cards as soon as it's passed.")
        else:
            webbrowser.open(url)
        deadline = time.time() + min(int(start.get("expiresIn") or 300), 300)
        while time.time() < deadline:
            time.sleep(max(int(start.get("interval") or 3), 3))
            try:
                got = self.call("POST", f"/verifications/{start['verificationId']}/token",
                                body={"deviceCode": start["deviceCode"], "installationId": INSTALL})
                return got["leaseToken"]
            except RuntimeError as e:
                if any(c in str(e) for c in (" 401 ", " 403 ", " 410 ", "INVALID_VERIFICATION_EXCHANGE")):
                    sys.exit(f"the datacat check failed: {e}")
        sys.exit("nobody finished the datacat check in 5 minutes")


def post_issue_comment(number, body):
    repo, token = os.environ["GITHUB_REPOSITORY"], os.environ["GITHUB_TOKEN"]
    req = urllib.request.Request(f"https://api.github.com/repos/{repo}/issues/{number}/comments",
                                 json.dumps({"body": body}).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                                          "User-Agent": UA, "Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=30).close()


def fetch(url, limit=15_000_000):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise RuntimeError("too big")
    return data


def ext_of(data):
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png"
    if data[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return ".gif"
    return None


def slugify(text):
    text = re.sub(r"[^\w\s-]", "", text.lower(), flags=re.ASCII)
    return re.sub(r"[\s_-]+", "-", text).strip("-")[:60] or "bot"


def clean_tag(tag):
    name = tag.get("name") if isinstance(tag, dict) else str(tag)
    m = re.match(r"^([^\w#(]*)(.*)$", name or "")
    return {"emoji": m.group(1).strip(), "name": m.group(2).strip()}


# ---------- card PNGs ----------

def png_card(path):
    """The chara card json inside a PNG, or None."""
    data = Path(path).read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    i, found = 8, {}
    while i + 8 <= len(data):
        n, kind = struct.unpack(">I4s", data[i:i + 8])
        chunk = data[i + 8:i + 8 + n]
        i += 12 + n
        if kind == b"tEXt" and b"\0" in chunk:
            key, value = chunk.split(b"\0", 1)
            if key in (b"chara", b"ccv3"):
                try:
                    found[key] = json.loads(base64.b64decode(value))
                except ValueError:
                    pass
        if kind == b"IEND":
            break
    return found.get(b"chara") or found.get(b"ccv3")


def card_janitor_id(card):
    d = card.get("data") if isinstance(card.get("data"), dict) else card
    for field in ("character_version", "creator_notes"):
        m = re.search(r"janitorai\.com/characters/(" + UUID.pattern + ")", str(d.get(field) or ""), re.I)
        if m:
            return m.group(1).lower()
    return None


def build_png(image_bytes, card):
    from PIL import Image  # only needed here
    im = Image.open(io.BytesIO(image_bytes)).convert("RGBA")
    out = io.BytesIO()
    im.save(out, "PNG")
    png = out.getvalue()
    text = b"chara\0" + base64.b64encode(json.dumps(card, ensure_ascii=False).encode("utf-8"))
    chunk = struct.pack(">I", len(text)) + b"tEXt" + text + struct.pack(">I", zlib.crc32(b"tEXt" + text) & 0xFFFFFFFF)
    end = png.rindex(b"IEND") - 4
    return png[:end] + chunk + png[end:]


# ---------- notes ----------

def mirror_note_images(html):
    """Copy images the creator notes link to into assets/notes, so they don't die with the source."""
    def swap(m):
        url = m.group(2)
        if not url.startswith("http"):
            return m.group(0)
        name = hashlib.sha1(url.encode()).hexdigest()[:16]
        have = next(NOTES_IMG.glob(name + ".*"), None)
        if not have:
            try:
                data = fetch(url, 8_000_000)
                ext = ext_of(data)
                if not ext:
                    return m.group(0)
                have = NOTES_IMG / (name + ext)
                have.write_bytes(data)
            except Exception as e:
                print(f"  note image failed ({e}): {url[:80]}")
                return m.group(0)
        return f'{m.group(1)}assets/notes/{have.name}{m.group(3)}'
    return re.sub(r'(<img[^>]*?\ssrc=["\'])([^"\']+)(["\'])', swap, html or "", flags=re.I)


# ---------- main ----------

def sync_servers():
    """Refresh member counts and icons in data/servers.json from the public Discord invite API."""
    path = DATA / "servers.json"
    if not path.exists():
        return
    doc = json.loads(path.read_text(encoding="utf-8"))
    (ROOT / "assets/servers").mkdir(parents=True, exist_ok=True)
    for s in doc.get("servers", []):
        try:
            inv = json.loads(fetch(f"https://discord.com/api/v10/invites/{s['invite']}?with_counts=true", 1_000_000))
        except Exception as e:
            print(f"discord {s['name']}: {e} (invite expired?)")
            s["dead"] = True
            continue
        s.pop("dead", None)
        g = inv.get("guild") or {}
        s["members"] = inv.get("approximate_member_count") or s.get("members")
        if g.get("icon"):
            icon = ROOT / f"assets/servers/{s['id']}.webp"
            if s.get("iconHash") != g["icon"] or not icon.exists():
                try:
                    icon.write_bytes(fetch(f"https://cdn.discordapp.com/icons/{g['id']}/{g['icon']}.webp?size=128", 2_000_000))
                    s["iconHash"] = g["icon"]
                except Exception as e:
                    print(f"discord icon {s['name']}: {e}")
            s["icon"] = f"assets/servers/{s['id']}.webp"
        print(f"discord {s['name']}: {s.get('members')} members")
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--keys", help="a .env or datacat.txt with the datacat keys")
    ap.add_argument("--cards", action="append", default=[], help="folder of card PNGs to match by Janitor id")
    ap.add_argument("--fetch-missing", action="store_true", help="download card PNGs the site is missing")
    ap.add_argument("--no-notes", action="store_true", help="skip mirroring creator-note images")
    ap.add_argument("--missing-out", help="write the titles of bots without a card to this JSON file")
    ap.add_argument("--servers-only", action="store_true", help="only refresh the Discord servers")
    args = ap.parse_args()

    DATA.mkdir(parents=True, exist_ok=True)
    sync_servers()
    if args.servers_only:
        return

    for d in (DATA, BOTS_IMG, NOTES_IMG, CARDS):
        d.mkdir(parents=True, exist_ok=True)
    dc = DataCat(*keys(args.keys))
    old = {}
    if (DATA / "bots.json").exists():
        old = {b["id"]: b for b in json.loads((DATA / "bots.json").read_text(encoding="utf-8"))["bots"]}

    print("listing bots...")
    chars, creator, offset = [], None, 0
    while True:
        res = dc.call("GET", f"/creators/{CREATOR}/bootstrap", {"sort": "creation_date", "limit": 24, "offset": offset})
        creator = creator or res.get("creator") or {}
        chars += res.get("characters") or []
        paging = res.get("paging") or {}
        if not paging.get("hasMore"):
            break
        offset = paging.get("nextOffset") or offset + 24
    print(f"  {len(chars)} bots")

    # local card PNGs, by Janitor id
    local = {}
    for folder in args.cards:
        for f in Path(folder).glob("*.png"):
            card = png_card(f)
            jid = card and card_janitor_id(card)
            if jid and jid not in local:
                local[jid] = f

    bots, slugs = [], set()
    for c in chars:
        cid = c["id"]
        print(f"- {c.get('name')}")
        prof = dc.call("GET", f"/characters/{cid}", {"sourceKind": c.get("sourceKind")}).get("character") or {}
        prev = old.get(cid, {})
        slug = prev.get("slug") or slugify(c.get("name") or "")
        while slug in slugs:
            slug += "-2"
        slugs.add(slug)

        avatar = prev.get("avatar")
        url = c.get("avatarUrl") or (c.get("image") or {}).get("url")
        if url and (url != prev.get("avatarSource") or not avatar or not (ROOT / avatar).exists()):
            try:
                data = fetch(url)
                avatar = f"assets/bots/{slug}{ext_of(data) or '.webp'}"
                (ROOT / avatar).write_bytes(data)
            except Exception as e:
                print(f"  avatar failed: {e}")

        card_path = CARDS / f"{slug}.png"
        if cid in local:
            shutil.copyfile(local[cid], card_path)
        card = png_card(card_path) if card_path.exists() else None
        if not card and args.fetch_missing:
            if not getattr(dc, "lease_token", None):
                dc.lease_token = dc.lease()
            got = dc.call("GET", f"/characters/{cid}/card", {"sourceKind": c.get("sourceKind")}, lease=dc.lease_token)
            card = got.get("card") if isinstance(got.get("card"), dict) else {k: v for k, v in got.items() if k != "success"}
            if avatar:
                card_path.write_bytes(build_png((ROOT / avatar).read_bytes(), card))
                print("  card downloaded")
        d = (card or {}).get("data") if isinstance((card or {}).get("data"), dict) else (card or {})
        book = (d.get("character_book") or {}).get("entries") or []

        notes = prof.get("creatorNotes") or ""
        if notes and not args.no_notes:
            notes = mirror_note_images(notes)

        stats = c.get("stats") or {}
        bots.append({
            "id": cid, "slug": slug, "title": (c.get("name") or "").strip(),
            "character": (d.get("name") or "").strip() or None,
            "tags": [clean_tag(t) for t in c.get("tags") or []] + [dict(clean_tag(t), custom=True) for t in prof.get("customTags") or []],
            "nsfw": bool(c.get("nsfw")),
            "chats": stats.get("chats") or 0, "messages": stats.get("messages") or 0,
            "tokens": c.get("totalTokens") or 0,
            "published": (c.get("publishedAt") or "")[:10],
            "blurb": re.sub(r"\s+", " ", c.get("description") or "").strip()[:400],
            "notes": notes,
            "greetings": (1 if d.get("first_mes") else 0) + len(d.get("alternate_greetings") or []) if card else None,
            "lore": len(book) if card else None,
            "firstMes": (d.get("first_mes") or "")[:1800] if card else None,
            "avatar": avatar, "avatarSource": url,
            "card": f"cards/{slug}.png" if card_path.exists() else None,
            "janitor": f"https://janitorai.com/characters/{cid}",
        })

    stats = creator.get("stats") or {}
    pfp = creator.get("avatarUrl")
    if pfp:
        try:
            data = fetch(pfp)
            (ROOT / f"assets/sweepercom{ext_of(data) or '.webp'}").write_bytes(data)
        except Exception as e:
            print(f"pfp failed: {e}")
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    old_doc = json.loads((DATA / "bots.json").read_text(encoding="utf-8")) if (DATA / "bots.json").exists() else {}
    out = {
        "updated": today,
        "creator": {"name": creator.get("name") or "Sweepercom", "bots": stats.get("characters") or len(bots),
                    "chats": stats.get("chats") or 0, "messages": stats.get("messages") or 0,
                    "followers": stats.get("followers") or 0, "since": (creator.get("createdAt") or "")[:10],
                    "profile": f"https://janitorai.com/profiles/{CREATOR}"},
        "bots": bots,
    }
    if {k: v for k, v in old_doc.items() if k != "updated"} == {k: v for k, v in out.items() if k != "updated"}:
        out["updated"] = old_doc.get("updated", today)  # nothing changed: keep the date so there's nothing to commit
    (DATA / "bots.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    have = sum(1 for b in bots if b["card"])
    if args.missing_out:
        Path(args.missing_out).write_text(json.dumps([b["title"] for b in bots if not b["card"]], ensure_ascii=False), encoding="utf-8")
    print(f"\nwrote data/bots.json: {len(bots)} bots, {have} with downloadable cards")
    if have < len(bots):
        print("missing cards: " + ", ".join(b["title"] for b in bots if not b["card"]))


if __name__ == "__main__":
    main()
