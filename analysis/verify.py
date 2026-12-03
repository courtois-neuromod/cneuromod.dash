"""Checks on the generated site."""

import json
import re
from pathlib import Path

import pandas as pd

ALLOWED_HOSTS = (
    "docs.cneuromod.ca", "paper.cneuromod.ca", "stats.cneuromod.ca", "github.com",
    "portal.conp.ca", "doi.org", "orcid.org",
)


def verify_site(site_dir, statistics_dir):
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
    for html in site_dir.glob("*.html"):
        text = html.read_text()
        for tag in re.findall(r"<(?:script|link|img|iframe|source)[^>]*>", text):
            if re.search(r"(?:src|href)=\"https?://", tag):
                problems.append(f"{html.name}: external asset load in {tag[:80]}")
        for host in set(re.findall(r"https?://([^/\"'#?]+)", text)):
            if not host.endswith(ALLOWED_HOSTS):
                problems.append(f"{html.name}: unexpected host {host}")
    manifest = json.loads((site_dir / "data" / "sprites.json").read_text())
    for m in manifest["maps"]:
        if not (site_dir / m["sprite"]).exists():
            problems.append(f"missing sprite {m['sprite']}")
    return problems
