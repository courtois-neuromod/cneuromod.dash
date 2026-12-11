"""Author list and affiliations for the hero, read from the paper's myst.yml.

Departments are folded into their institution (e.g. every Université de Montréal department
becomes one "Université de Montréal" entry), numbered in order of first appearance.
"""

import math

import yaml
from PIL import Image

# Logos are drawn at a similar visual area, not a common height, so wide wordmarks do not
# dwarf compact ones: height = sqrt(LOGO_AREA / aspect ratio), in CSS px.
LOGO_AREA = 3800

# (substring of the affiliation string, label shown, logo file in static/logos or None).
# First match wins, so CRIUGM comes before Université de Montréal (UNF lines name CRIUGM).
INSTITUTIONS = [
    ("CRIUGM", "CRIUGM", "criugm.png"),
    ("Université de Montréal", "Université de Montréal", "udem.png"),
    ("Mila", "Mila – Quebec AI Institute", "mila.png"),
    ("McGill", "McGill University", "mcgill.png"),
    ("Polytechnique Montréal", "Polytechnique Montréal", "polytechnique.png"),
    ("Concordia", "Concordia University", "concordia.png"),
    ("Inria", "Inria, CEA, Université Paris-Saclay", None),
    ("IMT Atlantique", "IMT Atlantique", "imt.png"),
    ("Human Cognitive and Brain Sciences",
     "Max Planck Institute for Human Cognitive and Brain Sciences", "mpi.png"),
    ("Software Systems", "Max Planck Institute for Software Systems", None),
    ("Technical University of Berlin", "Technical University of Berlin", None),
    ("Freie Universität Berlin", "Freie Universität Berlin", None),
    ("University of Geneva", "University of Geneva", None),
    ("Justus Liebig", "Justus Liebig University Giessen", None),
    ("Goethe University Frankfurt", "Goethe University Frankfurt", None),
    ("Stanford", "Stanford University", None),
    ("IBM Research", "IBM Research", None),
]


def _institution(affiliation):
    for key, label, logo in INSTITUTIONS:
        if key in affiliation:
            return label, logo
    print(f"⚠️  unmapped affiliation, shown as is: {affiliation}")
    return affiliation, None


def load_authors(myst_yml, logo_dir):
    """Return {"authors": [...], "affiliations": [...], "logos": [...]} from the PDF export."""
    project = yaml.safe_load(myst_yml.read_text())["project"]
    export = next(e for e in project["exports"] if e.get("authors"))
    affiliations, logos, authors = [], [], []
    for a in export["authors"]:
        numbers = []
        for aff in a.get("affiliations") or []:
            label, logo = _institution(aff)
            if label not in affiliations:
                affiliations.append(label)
                if logo:
                    w, h = Image.open(logo_dir / logo).size
                    logos.append({"file": logo, "alt": label,
                                  "height": round(math.sqrt(LOGO_AREA * h / w))})
            n = affiliations.index(label) + 1
            if n not in numbers:
                numbers.append(n)
        authors.append({
            "name": a["name"],
            "orcid": a.get("orcid"),
            "affiliations": sorted(numbers),
            "equal": bool(a.get("equal_contributor")),
            "corresponding": bool(a.get("corresponding")),
        })
    order = [logo for _, _, logo in INSTITUTIONS]
    logos.sort(key=lambda x: order.index(x["file"]))  # home institutions first
    return {"authors": authors, "affiliations": affiliations, "logos": logos}
