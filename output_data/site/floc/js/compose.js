// Decode the pictures of a view and compose the overlay (pure functions: tested with node).

// RGBA bytes of a label sprite -> labels (R + 256 G + 65536 B; brainsprite's save_label_sprite).
export function decodeLabels(rgba) {
  const n = rgba.length / 4;
  const out = new Uint16Array(n);
  for (let p = 0; p < n; p++) out[p] = rgba[4 * p] | (rgba[4 * p + 1] << 8) | (rgba[4 * p + 2] << 16);
  return out;
}

// RGBA bytes of a greyscale value sprite -> the stored bytes.
export function decodeCodes(rgba) {
  const n = rgba.length / 4;
  const out = new Uint8Array(n);
  for (let p = 0; p < n; p++) out[p] = rgba[4 * p];
  return out;
}

// One overlay pixel per sprite pixel: the ROI colour where a (visible) ROI is, else the t-map
// colour, else transparent. `labels` / `codes` may be null (no layer / no t-map).
export function compose(out32, { labels = null, roiLut = null, codes = null, tLut = null }) {
  const n = out32.length;
  for (let p = 0; p < n; p++) {
    let c = 0;
    if (labels && roiLut) c = roiLut[labels[p]] || 0;
    if (c === 0 && codes && tLut) c = tLut[codes[p]];
    out32[p] = c;
  }
  return out32;
}
