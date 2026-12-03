"""NIfTI -> brainsprite sprite PNGs + a JSON manifest the viewer reads.

Brainsprite's Python export with ``base64=False`` (0.15.1) cannot write files yet
(``_save_sprite`` references an undefined ``output_cmap``), so only the tiling helper is
reproduced here (MIT, Pierre Bellec and the Brainsprite contributors) to stay layout-compatible
with the vendored ``brainsprite.js`` (brainsprite 0.15.1, ``main``). Everything lives on the tSNR maps' own 2 mm grid: the T1 background is
resampled onto it, so every sprite shares one geometry and a fixed colour scale.
"""

import json
from pathlib import Path

import matplotlib
import nibabel as nib
import numpy as np
from matplotlib.image import imsave
from PIL import Image
from nilearn.datasets import fetch_icbm152_2009
from nilearn.image import resample_to_img

matplotlib.use("Agg")

# World coordinates (mm) of the initial crosshair.
START_COORDS = (-2, -26, 14)


def _data_to_sprite(data):
    """Tile a 3D array into a sprite of sagittal slices (as brainsprite.brainsprite does)."""
    nx, ny, nz = data.shape
    nrows = int(np.ceil(np.sqrt(nx)))
    ncolumns = int(np.ceil(nx / float(nrows)))
    sprite = np.zeros((nrows * nz, ncolumns * ny))
    indrow, indcol = np.where(np.ones((nrows, ncolumns)))
    for xx in range(nx):
        sprite[
            (indrow[xx] * nz): ((indrow[xx] + 1) * nz),
            (indcol[xx] * ny): ((indcol[xx] + 1) * ny),
        ] = data[xx, :, ::-1].transpose()
    return sprite


def fetch_mni152(data_dir):
    """Fetch (or reuse the cached) ICBM152 2009 T1 template; returns its path."""
    templates = fetch_icbm152_2009(data_dir=str(data_dir))
    return Path(templates["t1"])


def _colormap_png(cmap, path, n=256):
    imsave(str(path), np.linspace(0, 1, n).reshape(1, n), cmap=cmap, format="png")


def _sprite_png(volume, path, vmin, vmax, cmap, mask=None):
    """Write a sprite as an 8-bit palette PNG (small), transparent where ``mask`` is set.

    Each pixel is the index of its colour in the 256-step colormap, i.e. exactly the colours
    ``cmap_*.png`` holds, which is how the viewer reads values back from the overlay.
    """
    sprite = _data_to_sprite(volume)
    index = np.clip(np.round((sprite - vmin) / (vmax - vmin) * 255), 0, 255).astype(np.uint8)
    colors = (matplotlib.colormaps[cmap](np.linspace(0, 1, 256))[:, :3] * 255).astype(np.uint8)
    palette = np.zeros((256, 3), np.uint8)
    palette[:] = colors
    image = Image.fromarray(index, mode="P")
    if mask is not None:
        transparent = _data_to_sprite(mask.astype(float)) > 0
        # Index 255 is reserved for "transparent": drop the top colour one step.
        index = np.minimum(index, 254)
        index[transparent] = 255
        image = Image.fromarray(index, mode="P")
        alpha = np.full(256, 255, np.uint8)
        alpha[255] = 0
        image.info["transparency"] = bytes(alpha)
    image.putpalette(palette.ravel().tolist())
    image.save(str(path), optimize=True, transparency=image.info.get("transparency"))


def _label(stem):
    kind, _, _ = stem.rpartition("_")
    return kind


def _entry(name):
    """(id, group, label) for a file stem like 'sub-01_avgtsnr' or 'friends_coverage'."""
    base = name.rsplit("_", 1)[0]
    if base == "all_datasets":
        return base, "all", "All datasets"
    if base.startswith("sub-"):
        return base, "subject", base
    return base, "dataset", base


def build_sprites(nifti_dir, nilearn_dir, site_dir, tsnr, coverage):
    nifti_dir, site_dir = Path(nifti_dir), Path(site_dir)
    files = sorted(nifti_dir.glob("*.nii.gz"))
    if not files:
        raise FileNotFoundError(
            f"No NIfTI maps in {nifti_dir}: pin qa_figures to a commit with `run-tsnr-niftis`."
        )
    out = site_dir / "sprites"
    out.mkdir(parents=True, exist_ok=True)

    reference = nib.load(str(files[0]))
    t1_path = next(Path(nilearn_dir).rglob("mni_icbm152_t1_tal_nlin_sym_09a.nii.gz"))
    bg = resample_to_img(nib.load(str(t1_path)), reference, interpolation="continuous",
                         copy_header=True)
    bg_data = np.nan_to_num(np.asarray(bg.dataobj, dtype=np.float32))
    brain = bg_data[bg_data > 0]
    bg_min, bg_max = float(np.percentile(brain, 1)), float(np.percentile(brain, 99.5))
    _sprite_png(bg_data, out / "bg.png", bg_min, bg_max, "gray")

    _colormap_png("inferno", out / "cmap_tsnr.png")
    _colormap_png("viridis", out / "cmap_coverage.png")

    maps = []
    for path in files:
        stem = path.name[: -len(".nii.gz")]
        ident, group, label = _entry(stem)
        kind = "coverage" if stem.endswith("_coverage") else "tsnr"
        scale = coverage if kind == "coverage" else tsnr
        img = nib.load(str(path))
        if img.shape != reference.shape or not np.allclose(img.affine, reference.affine):
            img = resample_to_img(img, reference, interpolation="continuous", copy_header=True)
        data = np.nan_to_num(np.asarray(img.dataobj, dtype=np.float32))
        _sprite_png(data, out / f"{stem}.png", scale["vmin"], scale["vmax"],
                    "viridis" if kind == "coverage" else "inferno",
                    mask=data <= scale["threshold"])
        maps.append({"id": ident, "kind": kind, "group": group, "label": label,
                     "sprite": f"sprites/{stem}.png"})

    inverse = np.linalg.inv(reference.affine)
    start = (inverse @ np.array([*START_COORDS, 1.0]))[:3]
    manifest = {
        "bg": "sprites/bg.png",
        "nbSlice": {"X": reference.shape[0], "Y": reference.shape[1], "Z": reference.shape[2]},
        # brainsprite >= 0.15 reads coordinates as affine @ numSlice (0-based voxel index).
        "numSlice": {"X": int(round(start[0])), "Y": int(round(start[1])),
                     "Z": int(round(start[2]))},
        "affine": reference.affine.tolist(),
        "scales": {
            "tsnr": {"cmap": "sprites/cmap_tsnr.png", "min": tsnr["vmin"], "max": tsnr["vmax"],
                     "unit": "tSNR"},
            "coverage": {"cmap": "sprites/cmap_coverage.png", "min": coverage["vmin"],
                         "max": coverage["vmax"], "unit": "fraction of subjects"},
        },
        "maps": maps,
    }
    (site_dir / "data").mkdir(parents=True, exist_ok=True)
    (site_dir / "data" / "sprites.json").write_text(json.dumps(manifest, indent=1) + "\n")
    _static_previews(nifti_dir, t1_path, site_dir, tsnr, coverage)
    print(f"💾 {len(maps)} sprites in {out}")


def _static_previews(nifti_dir, t1_path, site_dir, tsnr, coverage):
    """Small static PNGs: what the viewers fall back to without JavaScript."""
    from nilearn import plotting

    img_dir = site_dir / "img"
    img_dir.mkdir(parents=True, exist_ok=True)
    for stem, scale, cmap, name in (
        ("all_datasets_avgtsnr", tsnr, "inferno", "tsnr_all.png"),
        ("all_datasets_coverage", coverage, "viridis", "coverage_all.png"),
    ):
        display = plotting.plot_stat_map(
            str(nifti_dir / f"{stem}.nii.gz"), bg_img=str(t1_path), display_mode="ortho",
            cut_coords=START_COORDS, cmap=cmap, vmin=scale["vmin"], vmax=scale["vmax"],
            threshold=scale["threshold"], colorbar=True, black_bg=True, symmetric_cbar=False,
        )
        display.savefig(str(img_dir / name), dpi=110)
        display.close()
