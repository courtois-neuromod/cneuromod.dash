"""Copy the built demo players (from friends.dash, movie10.dash, ...) into the site."""

import hashlib
import json
import os
import shutil
import subprocess
from pathlib import Path

SHARED_TEMPLATES = Path("shared") / "templates"
SHARED_SINCE = (0, 8, 0)  # bundle format whose player reads parcels.json `bg_file`


def _commit(path):
    try:
        return subprocess.run(["git", "rev-parse", "HEAD"], cwd=path, check=True,
                              capture_output=True, text=True).stdout.strip()
    except (subprocess.CalledProcessError, FileNotFoundError):
        return None


def _size(path):
    return sum(f.stat().st_size for f in Path(path).rglob("*") if f.is_file())


def _copy_atomic(src, dest):
    """Copy a tree to dest via dest.tmp, replacing any previous dest."""
    tmp = dest.with_name(dest.name + ".tmp")
    if tmp.exists():
        shutil.rmtree(tmp)
    shutil.copytree(src, tmp)
    if dest.exists():
        shutil.rmtree(dest)
    tmp.rename(dest)


def _version(text):
    return tuple(int(x) for x in text.split("."))


def _share(file, shared_dir):
    """Move `file` to shared_dir/<sha8>/<name>, keeping the first copy of identical content;
    return the shared path."""
    digest = hashlib.sha256(file.read_bytes()).hexdigest()[:8]
    shared = shared_dir / digest / file.name
    if not shared.exists():
        shared.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(file, shared)
    file.unlink()
    return shared


def _share_backgrounds(bundle_dir, index, shared_dir):
    """Hoist the background pictures of each atlas of a copied bundle (identical across
    players: the MNI template and the fsaverage montage) into shared_dir, and point
    parcels.json `bg_file` / `surface.bg_file` (bundle format 0.8.0) at the shared copy."""
    for atlas in sorted({s["atlas"].rstrip("/") for s in index["subjects"] if s.get("atlas")}):
        atlas_dir = bundle_dir / atlas
        pj_path = atlas_dir / "parcels.json"
        pj = json.loads(pj_path.read_text())
        blocks = [(pj, "bg.png")] + ([(pj["surface"], "surf_bg.png")] if "surface" in pj else [])
        for block, default in blocks:
            shared = _share(atlas_dir / block.get("bg_file", default), shared_dir)
            block["bg_file"] = Path(os.path.relpath(shared, atlas_dir)).as_posix()
        pj_path.write_text(json.dumps(pj, sort_keys=True, indent=1) + "\n")


def build_players(site_dir, players, upstream_dirs, known_datasets):
    """
    Place each player under site/<id>/ (bundle under site/<id>/bundle/), with the atlas
    backgrounds hoisted into site/shared/templates/<sha8>/ (one copy for all players), write
    site/data/players.json and return its list.

    A bundle that is not `kind: "demo"`, or a `dataset` not in `known_datasets`, is an error.
    A player with `kind: static` (floc.dash) is a self-contained site: only player_dir is copied,
    it has no bundle and no config.json.
    """
    site_dir = Path(site_dir)
    known = set(known_datasets)
    shared_dir = site_dir / SHARED_TEMPLATES
    if shared_dir.exists():
        shutil.rmtree(shared_dir)
    out = []
    for p in players or []:
        if p["dataset"] not in known:
            raise ValueError(f"player {p['id']}: unknown dataset {p['dataset']!r}")
        upstream = Path(upstream_dirs[p["upstream"]])
        if p.get("kind") == "static":
            player_dir = upstream / p["player_dir"]
            if not (player_dir / "index.html").is_file():
                raise FileNotFoundError(f"player {p['id']}: {player_dir}/index.html missing "
                                        "(run `invoke fetch`)")
            dest = site_dir / p["id"]
            _copy_atomic(player_dir, dest)
            out.append({
                "id": p["id"], "dataset": p["dataset"], "label": p["label"],
                "caption": p.get("caption", ""), "src": f"{p['id']}/index.html",
                "kind": "static", "size_bytes": _size(dest), "commit": _commit(upstream),
            })
            continue
        player_dir, bundle_dir = upstream / p["player_dir"], upstream / p["bundle_dir"]
        for d in (player_dir, bundle_dir):
            if not d.is_dir():
                raise FileNotFoundError(f"player {p['id']}: {d} missing (run `invoke fetch`)")
        index = json.loads((bundle_dir / "index.json").read_text())
        if index.get("kind") != "demo":
            raise ValueError(f"player {p['id']}: bundle kind is {index.get('kind')!r}, not 'demo'")
        config = json.loads((player_dir / "config.json").read_text())

        dest = site_dir / p["id"]
        _copy_atomic(player_dir, dest)
        _copy_atomic(bundle_dir, dest / "bundle")
        if _version(index["format_version"]) >= SHARED_SINCE:
            _share_backgrounds(dest / "bundle", index, shared_dir)
        out.append({
            "id": p["id"],
            "dataset": p["dataset"],
            "label": p["label"],
            "caption": p.get("caption", ""),
            "src": f"{p['id']}/index.html",
            "runs": len(index["runs"]),
            "size_bytes": _size(dest),
            "brainsprite_version": config.get("brainsprite_version"),
            "commit": _commit(upstream),
        })
    (site_dir / "data").mkdir(parents=True, exist_ok=True)
    (site_dir / "data" / "players.json").write_text(json.dumps(out, indent=2) + "\n")
    print(f"💾 {len(out)} player(s) in {site_dir}")
    return out
