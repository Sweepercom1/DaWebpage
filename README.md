# Sweepercom

Sweepercom's OC character cards: browse the files, download the PNGs, or chat on Janitor.

A static site (no build step). `data/bots.json` drives the whole gallery.

## Updating the bots

```
python tools/sync.py --keys <path to datacat keys>
```

This pulls every Sweepercom bot from datacat (titles, tags, stats, creator notes, avatars) and rewrites `data/bots.json`.

- `--cards <folder>` copies card PNGs from a folder (datacat exports work), matched to bots by their Janitor link.
- `--fetch-missing` downloads cards the site doesn't have yet. datacat asks for a quick human check in your browser first. Needs `pip install pillow`.

Keys come from `DATACAT_CLIENT_ID` / `DATACAT_TOKEN`, a file passed with `--keys`, or `tools/.datacat` (gitignored). Never commit them.

## Previewing locally

```
python -m http.server 8765
```

Then open http://localhost:8765.
