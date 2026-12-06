"""Headline numbers and dataset cards for the landing page.

Reads the tidy tables produced by cneuromod.all.statistics; nothing is aggregated beyond
the same per-modality sums `paper/_stats.py` does, so the site and the paper agree.
"""

import json
from pathlib import Path

import pandas as pd
import yaml

# Display order, page slug, nav label, emoji and site-palette colour for each cognitive
# category (categories themselves come from cneuromod_maturity.csv). Emoji mirror the paper's.
CATEGORIES = [
    ("Movies", "movies", "Movies", "🍿", "#2dd4bf"),
    ("Stories", "stories", "Stories", "💬", "#a78bfa"),
    ("Videogames", "videogames", "Videogames", "👾", "#f59e0b"),
    ("Taskscapes", "taskscapes", "Taskscapes", "🔬", "#60a5fa"),
    ("Functional localizers", "localizers", "Localizers", "🧭", "#f472b6"),
    ("Others", "others", "Others", "🧰", "#94a3b8"),
]
# level -> (emoji, label, definition shown on hover)
MATURITY = {
    "reference": ("🏆", "Reference", "validated and substantially reused"),
    "stable": ("🟢", "Stable", "validated or substantially reused"),
    "beta": ("🟡", "Beta", "complete but not yet validated or substantially reused"),
    "alpha": ("🟠", "Alpha", "acquisition or release still ongoing"),
}
DOCS = "https://docs.cneuromod.ca"
PHYSIO_LABEL = {"ECG": "ECG", "Resp.": "respiration", "PPG": "plethysmograph",
                "EDA": "electrodermal activity", "Eye": "eye tracking"}


def _sum(table, modality):
    return float(table.loc[table["modality"] == modality, "value"].sum())


def blurb(cneuromod_dir, dataset):
    """The `description` of the dataset's dataset_info.yaml (one or two sentences)."""
    info = Path(cneuromod_dir) / dataset / "dataset_info.yaml"
    if not info.exists():
        return ""
    return " ".join(str(yaml.safe_load(info.read_text()).get("description", "")).split())


def build_headline(statistics_dir, cneuromod_dir, site_dir):
    stats = Path(statistics_dir) / "output_data"
    per_subject = pd.read_csv(stats / "cneuromod_tidy_per_subject.csv")
    total = pd.read_csv(stats / "cneuromod_tidy_total.csv")
    subjects = pd.read_csv(stats / "cneuromod_subjects.csv").fillna("")
    maturity = pd.read_csv(stats / "cneuromod_maturity.csv").fillna("")

    physio = total[total["group"] == "Physiology"]
    headline = {
        "n_datasets": int(per_subject["dataset"].nunique()),
        "n_subjects": int(subjects["subject"].nunique()),
        "fmri_per_subject_h": round(_sum(per_subject, "fMRI")),
        "fmri_total_h": round(_sum(total, "fMRI")),
        "physiology_total_h": round(float(physio["value"].sum())),
        "physiology_h": {
            PHYSIO_LABEL.get(m, m): round(_sum(physio, m)) for m in physio["modality"].unique()
        },
        "subjects": sorted(subjects["subject"].unique()),
    }

    fmri = per_subject[per_subject["modality"] == "fMRI"].groupby("dataset")["value"].sum()
    datasets = {}
    for row in maturity.itertuples():
        emoji, label, definition = MATURITY[row.level]
        datasets[row.dataset] = {
            "name": row.dataset,
            "category": row.category,
            "level": row.level,
            "emoji": emoji,
            "label": label,
            "definition": definition,
            "badge": f"{emoji} {label}",
            "note": row.note,
            "fmri_h": round(float(fmri.get(row.dataset, 0)), 1),
            "blurb": blurb(cneuromod_dir, row.dataset),
            "docs_url": f"{DOCS}/datasets/{row.dataset}.html",
        }
    headline["categories"] = [
        {
            "name": name,
            "slug": slug,
            "short": short,
            "emoji": emoji,
            "color": color,
            "datasets": sorted(
                (d for d in datasets.values() if d["category"] == name), key=lambda d: d["name"]
            ),
        }
        for name, slug, short, emoji, color in CATEGORIES
    ]
    unknown = {d["category"] for d in datasets.values()} - {c[0] for c in CATEGORIES}
    if unknown:
        raise ValueError(f"Categories missing from CATEGORIES: {sorted(unknown)}")
    headline["maturity_counts"] = {
        level: int((maturity["level"] == level).sum()) for level in MATURITY
    }

    out = Path(site_dir) / "data" / "headline.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(headline, indent=2) + "\n")
    return out
