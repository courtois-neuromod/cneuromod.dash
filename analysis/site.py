"""Render templates/ with Jinja2 into the site directory and copy static assets."""

import hashlib
import json
import shutil
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined

from .authors import load_authors

ROOT = Path(__file__).resolve().parent.parent
LINKS = {
    "docs": "https://docs.cneuromod.ca",
    "access": "https://docs.cneuromod.ca/ACCESS.html",
    "paper": "https://paper.cneuromod.ca",
    "paper_repo": "https://github.com/courtois-neuromod/cneuromod.paper",
    "stats": "https://stats.cneuromod.ca",
    "github": "https://github.com/courtois-neuromod",
    "cneuromod_all": "https://github.com/courtois-neuromod/cneuromod.all",
    "conp": "https://portal.conp.ca/dataset?id=projects/cneuromod",
    "zenodo": "https://doi.org/10.5281/zenodo.8256585",
    "airoh": "https://github.com/airoh-pipeline/airoh",
}
# (upstream, path inside it, served name, title, text, section anchor in the paper)
FIGURES = [
    ("qa_figures", "output_data/qa_figure.png", "qa_figure.png",
     "Image quality across datasets",
     "Motion and tSNR for every functional run, against crowdsourced MRIQC norms.",
     "fmri-data-quality"),
    ("connectome_stats", "output_data/connectome_figure.png", "connectome_figure.png",
     "Stable, state-dependent connectomes",
     "Functional connectomes are stable over years and shift with cognitive state.",
     "stability-and-state-dependence-of-fmri-measures"),
    ("anat_stability", "output_data/fig_anat_stability.png", "fig_anat_stability.png",
     "Stability of brain structure",
     "Grey matter volume across each participant's longitudinal sessions.",
     "stability-of-brain-structure"),
]


def build_site(site_dir, upstream_dirs, release_tag=None, video=None):
    site_dir = Path(site_dir)
    headline = json.loads((site_dir / "data" / "headline.json").read_text())
    sprites = json.loads((site_dir / "data" / "sprites.json").read_text())
    players_json = site_dir / "data" / "players.json"
    players = json.loads(players_json.read_text()) if players_json.exists() else []

    (site_dir / "logos").mkdir(exist_ok=True)
    for logo in (ROOT / "static" / "logos").glob("*.png"):
        shutil.copy(logo, site_dir / "logos" / logo.name)
    for name in ("app.css", "viewer.js", "tabs.js", "brainsprite.js",
                 "inter-variable.woff2", "inter-LICENSE.txt"):
        shutil.copy(ROOT / "static" / name, site_dir / name)
    # The announcement video (`invoke run-video` encodes it into static/video/).
    (site_dir / "video").mkdir(exist_ok=True)
    for name in ("announcement.mp4", "announcement.jpg"):
        shutil.copy(ROOT / "static" / "video" / name, site_dir / "video" / name)

    figures = []
    (site_dir / "img").mkdir(exist_ok=True)
    for upstream, rel, served, title, text, anchor in FIGURES:
        src = Path(upstream_dirs[upstream]) / rel
        if not src.exists():
            print(f"⚠️  {src} missing, skipping figure card")
            continue
        shutil.copy(src, site_dir / "img" / served)
        figures.append({"file": served, "title": title, "text": text, "anchor": anchor})

    env = Environment(loader=FileSystemLoader(ROOT / "templates"), undefined=StrictUndefined,
                      autoescape=True)
    manifest = ROOT / "source_data" / "MANIFEST.json"
    tag = release_tag or (json.loads(manifest.read_text()).get("release_tag")
                          if manifest.exists() else "")
    context = {
        "h": headline,
        "links": {**LINKS, "youtube": (video or {}).get("youtube", "")},
        "release_tag": tag,
        # Content hash in the stylesheet URL, so a browser never pairs new HTML with stale CSS.
        "css_version": hashlib.sha256((ROOT / "static" / "app.css").read_bytes()).hexdigest()[:10],
        "players": {p["dataset"]: p for p in players},
        "tsnr_max": sprites["scales"]["tsnr"]["max"],
        "coverage_thresholds": sprites["scales"]["coverage"]["thresholds"],
        "figures": figures,
        "paper": load_authors(Path(upstream_dirs["paper"]) / "myst.yml", ROOT / "static" / "logos"),
    }
    for page in ("index", "validation"):
        html = env.get_template(f"{page}.html").render(page=page, **context)
        (site_dir / f"{page}.html").write_text(html)
    # One page per cognitive category, with its dataset cards.
    for cat in headline["categories"]:
        if not cat["datasets"]:
            continue
        html = env.get_template("category.html").render(page=cat["slug"], cat=cat, **context)
        (site_dir / f"{cat['slug']}.html").write_text(html)
    (site_dir / ".nojekyll").write_text("")
    (site_dir / "CNAME").write_text("dash.cneuromod.ca\n")
    print(f"💾 site in {site_dir}")
