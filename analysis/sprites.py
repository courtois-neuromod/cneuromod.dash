"""NIfTI -> brainsprite sprite PNGs + a JSON manifest the viewer reads.

Everything is produced by the brainsprite Python library (``viewer_substitute.fit``): thresholding,
colour scaling, the sprite layout and the PNG encoding. ``fit`` embeds its images in the generated
HTML as base64; here they are decoded and written as files, so the page can swap overlays without
re-sending the background and colormap. (``viewer_substitute(base64=False)`` would write files
itself, but ``_save_sprite`` references an undefined ``output_cmap`` in 0.15.1.)

Maps live on the tSNR maps' own 2 mm grid: the T1 background is resampled onto it, so every sprite
shares one geometry and a fixed colour scale.
"""

import base64
import json
import re
from pathlib import Path

import nibabel as nib
from brainsprite import viewer_substitute
from nilearn.datasets import fetch_icbm152_2009
from nilearn.image import resample_to_img

# World coordinates (mm) of the initial crosshair.
START_COORDS = (-2, -26, 14)

# (colormap, scale key) per map kind.
KINDS = {"tsnr": "inferno", "coverage": "viridis"}


def fetch_mni152(data_dir):
    """Fetch (or reuse the cached) ICBM152 2009 T1 template; returns its path."""
    templates = fetch_icbm152_2009(data_dir=str(data_dir))
    return Path(templates["t1"])


def _fit(img, bg, kind, scale):
    viewer = viewer_substitute(
        cmap=KINDS[kind],
        symmetric_cmap=False,
        vmin=scale["vmin"],
        vmax=scale["vmax"],
        threshold=scale["threshold"],
        black_bg=True,
        cut_coords=START_COORDS,
        resampling_interpolation="nearest",
        value=True,
        annotate=True,
    )
    viewer.fit(img, bg_img=bg)
    # Template order: background sprite, colormap, overlay sprite.
    encoded = re.findall(r'src="data:image/png;base64,([^"]+)"', viewer.html_)
    background, colormap, overlay = (base64.b64decode(b) for b in encoded)
    return viewer, background, colormap, overlay


def _entry(name):
    """(id, kind, threshold, group, label) for a file stem like 'sub-01_avgtsnr' or
    'friends_coverage_thr30' (coverage at tSNR > 30)."""
    m = re.fullmatch(r"(.+)_coverage_thr(\d+)", name)
    if m:
        base, kind, threshold = m.group(1), "coverage", int(m.group(2))
    else:
        base, kind, threshold = name.rsplit("_", 1)[0], "tsnr", None
    if base == "all_datasets":
        return base, kind, threshold, "all", "All datasets"
    if base.startswith("sub-"):
        return base, kind, threshold, "subject", base
    return base, kind, threshold, "dataset", base


def build_sprites(nifti_dir, nilearn_dir, site_dir, tsnr, coverage):
    nifti_dir, site_dir = Path(nifti_dir), Path(site_dir)
    files = sorted(nifti_dir.glob("*.nii.gz"))
    if not files:
        raise FileNotFoundError(
            f"No NIfTI maps in {nifti_dir}: pin qa_figures to a commit with `run-tsnr-niftis`."
        )
    out = site_dir / "sprites"
    out.mkdir(parents=True, exist_ok=True)
    scales = {"tsnr": tsnr, "coverage": coverage}

    reference = nib.load(str(files[0]))
    t1_path = next(Path(nilearn_dir).rglob("mni_icbm152_t1_tal_nlin_sym_09a.nii.gz"))
    bg = resample_to_img(
        nib.load(str(t1_path)), reference, interpolation="continuous", copy_header=True
    )

    maps, colormaps, start = [], {}, None
    for path in files:
        stem = path.name[: -len(".nii.gz")]
        ident, kind, threshold, group, label = _entry(stem)
        viewer, background, colormap, overlay = _fit(nib.load(str(path)), bg, kind, scales[kind])
        if start is None:  # the same for every map: same grid, same background
            (out / "bg.png").write_bytes(background)
            start = viewer.cut_slices_
        if kind not in colormaps:
            (out / f"cmap_{kind}.png").write_bytes(colormap)
            colormaps[kind] = f"sprites/cmap_{kind}.png"
        (out / f"{stem}.png").write_bytes(overlay)
        maps.append(
            {"id": ident, "kind": kind, "threshold": threshold, "group": group,
             "label": label, "sprite": f"sprites/{stem}.png"}
        )

    thresholds = sorted({m["threshold"] for m in maps if m["kind"] == "coverage"}, reverse=True)
    shape = reference.shape
    manifest = {
        "bg": "sprites/bg.png",
        "nbSlice": {"X": shape[0], "Y": shape[1], "Z": shape[2]},
        # brainsprite >= 0.15 reads coordinates as affine @ numSlice (0-based voxel index).
        "numSlice": {"X": int(round(start[0])), "Y": int(round(start[1])),
                     "Z": int(round(start[2]))},
        "affine": reference.affine.tolist(),
        "scales": {
            "tsnr": {"cmap": colormaps["tsnr"], "min": tsnr["vmin"], "max": tsnr["vmax"],
                     "unit": "tSNR"},
            "coverage": {"cmap": colormaps["coverage"], "min": coverage["vmin"],
                         "max": coverage["vmax"], "unit": "fraction of subjects",
                         # tSNR cut-offs the coverage maps exist at, strictest first.
                         "thresholds": thresholds},
        },
        "maps": maps,
    }
    (site_dir / "data").mkdir(parents=True, exist_ok=True)
    (site_dir / "data" / "sprites.json").write_text(json.dumps(manifest, indent=1) + "\n")
    _static_previews(nifti_dir, t1_path, site_dir, tsnr, coverage, thresholds[0])
    print(f"💾 {len(maps)} sprites in {out}")


def _static_previews(nifti_dir, t1_path, site_dir, tsnr, coverage, coverage_threshold):
    """Small static PNGs: what the viewers fall back to without JavaScript."""
    import matplotlib

    matplotlib.use("Agg")
    from nilearn import plotting

    img_dir = site_dir / "img"
    img_dir.mkdir(parents=True, exist_ok=True)
    for stem, scale, cmap, name in (
        ("all_datasets_avgtsnr", tsnr, "inferno", "tsnr_all.png"),
        (f"all_datasets_coverage_thr{coverage_threshold}", coverage, "viridis",
         "coverage_all.png"),
    ):
        display = plotting.plot_stat_map(
            str(nifti_dir / f"{stem}.nii.gz"), bg_img=str(t1_path), display_mode="ortho",
            cut_coords=START_COORDS, cmap=cmap, vmin=scale["vmin"], vmax=scale["vmax"],
            threshold=scale["threshold"], colorbar=True, black_bg=True, symmetric_cbar=False,
        )
        display.savefig(str(img_dir / name), dpi=110)
        display.close()
