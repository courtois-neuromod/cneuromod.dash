"""Copy the built demo players (from friends.dash, movie10.dash, ...) into the site."""

import json
import shutil
import subprocess
from pathlib import Path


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


def build_players(site_dir, players, upstream_dirs, known_datasets):
    """
    Place each player under site/<id>/ (bundle under site/<id>/bundle/), write
    site/data/players.json and return its list.

    A bundle that is not `kind: "demo"`, or a `dataset` not in `known_datasets`, is an error.
    """
    site_dir = Path(site_dir)
    known = set(known_datasets)
    out = []
    for p in players or []:
        if p["dataset"] not in known:
            raise ValueError(f"player {p['id']}: unknown dataset {p['dataset']!r}")
        upstream = Path(upstream_dirs[p["upstream"]])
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
        out.append({
            "id": p["id"],
            "dataset": p["dataset"],
            "label": p["label"],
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
