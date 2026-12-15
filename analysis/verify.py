"""Checks on the generated site."""

import json
import os
import re
from pathlib import Path

import pandas as pd

ALLOWED_HOSTS = (
    "docs.cneuromod.ca", "paper.cneuromod.ca", "stats.cneuromod.ca", "github.com",
    "portal.conp.ca", "doi.org", "orcid.org",
    "www.youtube.com",  # the announcement video, linked under its self-hosted copy
    "www.w3.org",  # XML namespace URIs in scripts (SVG), not requests
)


_IFRAME = re.compile(r"<iframe\b[^>]*>", re.I)
_IFRAME_SRC = re.compile(r"\b(?:data-src|src)=\"([^\"]*)\"")


def _has_audio_track(path):
    """True if an MP4 has a track with handler type 'soun' (moov/trak/mdia/hdlr box walk)."""
    data = Path(path).read_bytes()

    def walk(start, end, depth=0):
        pos = start
        while pos + 8 <= end:
            size = int.from_bytes(data[pos:pos + 4], "big")
            kind = data[pos + 4:pos + 8]
            header = 8
            if size == 1:
                size = int.from_bytes(data[pos + 8:pos + 16], "big")
                header = 16
            elif size == 0:
                size = end - pos
            if size < header:
                return False
            box_end = min(pos + size, end)
            if kind == b"hdlr":  # version/flags (4), pre_defined (4), handler_type (4)
                if data[pos + header + 8:pos + header + 12] == b"soun":
                    return True
            elif kind in (b"moov", b"trak", b"mdia") and walk(pos + header, box_end, depth + 1):
                return True
            pos += size
        return False

    return walk(0, len(data))


def _backgrounds(site_dir, pid, atlas_dir, problems):
    """The background pictures parcels.json names (`bg_file`, `surface.bg_file`; defaults
    bg.png / surf_bg.png). Each must sit in site/shared/ (players.py hoists them there, so a
    template is served once for all players)."""
    try:
        pj = json.loads((atlas_dir / "parcels.json").read_text())
    except (OSError, ValueError):
        return []  # reported as missing by the caller
    blocks = [(pj, "bg.png")] + ([(pj["surface"], "surf_bg.png")] if "surface" in pj else [])
    out = []
    for block, default in blocks:
        path = (atlas_dir / block.get("bg_file", default)).resolve()
        if not path.is_relative_to((site_dir / "shared").resolve()):
            problems.append(f"player {pid}: background {block.get('bg_file', default)} of "
                            f"{atlas_dir.relative_to(site_dir)} is not in shared/")
        out.append(path)
    return out


def _check_sizes(site_dir, player, root, problems):
    """Per-file and total size budgets of one player; returns the total."""
    files = [f for f in root.rglob("*") if f.is_file()]
    for f in files:
        if "max_file_bytes" in player and f.stat().st_size > player["max_file_bytes"]:
            problems.append(f"player {player['id']}: {f.relative_to(site_dir)} is "
                            f"{f.stat().st_size} B, over max_file_bytes {player['max_file_bytes']}")
    total = sum(f.stat().st_size for f in files)
    if "max_total_bytes" in player and total > player["max_total_bytes"]:
        problems.append(f"player {player['id']}: {total} B total, over max_total_bytes "
                        f"{player['max_total_bytes']}")
    print(f"   player {player['id']}: {total / 1e6:.1f} MB")
    return total


def _check_player(site_dir, player):
    """Problems with one player under site/<id>/."""
    pid = player["id"]
    root = site_dir / pid
    bundle = root / "bundle"
    problems = []
    if not (root / "index.html").exists():
        return [f"player {pid}: {pid}/index.html missing"]
    if player.get("kind") == "static":  # a self-contained site (floc.dash): no bundle
        _check_sizes(site_dir, player, root, problems)
        return problems
    try:
        index = json.loads((bundle / "index.json").read_text())
    except (OSError, ValueError) as err:
        return [f"player {pid}: bundle/index.json unreadable ({err})"]
    if index.get("kind") != "demo":
        problems.append(f"player {pid}: bundle kind is {index.get('kind')!r}, not 'demo'")
    try:
        config = json.loads((root / "config.json").read_text())
    except (OSError, ValueError) as err:
        problems.append(f"player {pid}: config.json unreadable ({err})")
        config = {}
    if not config.get("brainsprite_version"):
        problems.append(f"player {pid}: config.json lacks brainsprite_version")

    needed = [bundle / "index.json"]
    for seg in index.get("segments", []):
        for key in ("video", "events", "gaze_model", "audio_envelope"):
            if seg.get(key):
                needed.append(bundle / seg[key])
        for key in ("gaze_model", "audio_envelope"):  # descriptor's binary sits next to it
            if seg.get(key):
                needed.append((bundle / seg[key]).with_suffix(".bin"))
    for run in index.get("runs", []):
        base = bundle / run["path"]
        needed += [base / "meta.json"]
        needed += [base / f"{lane}.bin" for lane, on in run.get("lanes", {}).items() if on]
    for sub in index.get("subjects", []):
        if sub.get("atlas"):
            needed += [bundle / sub["atlas"] / n for n in ("labels.png", "parcels.json")]
            needed += _backgrounds(site_dir, pid, bundle / sub["atlas"], problems)
    for path in needed:
        if not path.exists():
            problems.append(f"player {pid}: missing {os.path.relpath(path, site_dir)}")

    _check_sizes(site_dir, player, root, problems)
    for mp4 in bundle.rglob("video.mp4"):
        if _has_audio_track(mp4):
            problems.append(f"player {pid}: {mp4.relative_to(site_dir)} has an audio track")
    return problems


def _check_hosts(label, text, problems, markup, extra_hosts=()):
    allowed = ALLOWED_HOSTS + tuple(extra_hosts)
    if markup:
        for tag in re.findall(r"<(?:script|link|img|iframe|source)[^>]*>", text):
            if re.search(r"(?:src|href)=\"https?://", tag):
                problems.append(f"{label}: external asset load in {tag[:80]}")
    for host in set(re.findall(r"https?://([^/\"'#?\s)]+)", text)):
        if not host.endswith(allowed):
            problems.append(f"{label}: unexpected host {host}")


def verify_site(site_dir, statistics_dir, players=(), site_budget_bytes=None, video=None):
    site_dir = Path(site_dir)
    problems = []
    headline = json.loads((site_dir / "data" / "headline.json").read_text())
    pages = ["index.html", "validation.html"]
    pages += [f"{c['slug']}.html" for c in headline["categories"] if c["datasets"]]
    for page in pages:
        if not (site_dir / page).exists():
            problems.append(f"{page} missing")
    if problems:
        return problems

    stats = Path(statistics_dir) / "output_data"
    summary = pd.read_csv(stats / "cneuromod_tidy_per_subject.csv")
    n = summary["dataset"].nunique()
    if headline["n_datasets"] != n:
        problems.append(f"n_datasets {headline['n_datasets']} != {n} in the tables")
    fmri = round(float(summary.loc[summary["modality"] == "fMRI", "value"].sum()))
    if headline["fmri_per_subject_h"] != fmri:
        problems.append(f"fmri_per_subject_h {headline['fmri_per_subject_h']} != {fmri}")

    # No third-party asset loads: every external URL is an <a href> to an allowed host.
    # Every page (recursively), plus the js/json of each player, is scanned.
    for html in sorted(site_dir.rglob("*.html")):
        rel = html.relative_to(site_dir)
        text = html.read_text()
        _check_hosts(str(rel), text, problems, markup=True)
        for tag in _IFRAME.findall(text):
            src = _IFRAME_SRC.search(tag)
            target = src.group(1) if src else None
            if not target:
                problems.append(f"{rel}: iframe without src or data-src")
            elif re.match(r"([a-z][a-z0-9+.-]*:|//|/)", target, re.I):
                problems.append(f"{rel}: iframe src is not relative: {target}")
            elif not (html.parent / target.split("#")[0].split("?")[0]).exists():
                problems.append(f"{rel}: iframe target {target} does not exist")
    for player in players:
        pdir = site_dir / player["id"]
        # A player's `link_hosts` are allowed in its json data only: attribution links its viewer
        # shows as <a href> (things.dash: the credits of the openly licensed pictures), never loads.
        for f in sorted([*pdir.rglob("*.js"), *pdir.rglob("*.json")]):
            extra = player.get("link_hosts", ()) if f.suffix == ".json" else ()
            _check_hosts(str(f.relative_to(site_dir)), f.read_text(errors="replace"),
                         problems, markup=False, extra_hosts=extra)
        problems += _check_player(site_dir, player)
        # The dataset's category page links to the player (the card's "Open the demo" button).
        page = next((f"{c['slug']}.html" for c in headline["categories"]
                     if any(d["name"] == player["dataset"] for d in c["datasets"])), None)
        href = f'href="{player["id"]}/index.html"'
        if page and href not in (site_dir / page).read_text():
            problems.append(f"{page}: no link to {player['id']}/index.html")
    if video:
        # The announcement video and its poster are served from the site, never embedded.
        index = (site_dir / "index.html").read_text()
        for name in ("announcement.mp4", "announcement.jpg"):
            if not (site_dir / "video" / name).exists():
                problems.append(f"video/{name} missing (run `invoke run-video`, then `run-site`)")
            elif f'src="video/{name}"' not in index and f'poster="video/{name}"' not in index:
                problems.append(f"index.html: no video/{name}")
        mp4 = site_dir / "video" / "announcement.mp4"
        if mp4.exists() and mp4.stat().st_size > video["max_bytes"]:
            problems.append(f"video/announcement.mp4 is {mp4.stat().st_size} B, "
                            f"over video.max_bytes {video['max_bytes']}")
    manifest = json.loads((site_dir / "data" / "sprites.json").read_text())
    for m in manifest["maps"]:
        if not (site_dir / m["sprite"]).exists():
            problems.append(f"missing sprite {m['sprite']}")
    total = sum(f.stat().st_size for f in site_dir.rglob("*") if f.is_file())
    print(f"   site total: {total / 1e6:.1f} MB"
          + (f" (budget {site_budget_bytes / 1e6:.0f} MB)" if site_budget_bytes else ""))
    if site_budget_bytes and total > site_budget_bytes:
        problems.append(f"site is {total} B, over site_budget_bytes {site_budget_bytes}")
    return problems
