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

// One overlay pixel per sprite pixel: the area colour where a (visible, filled) area is, else
// the map colour where the map has data and, if a mask is given (the R2 sprite), its code is at
// least `maskMin`; else transparent. `labels`, `codes` and `mask` may be null.
export function compose(out32, { labels = null, roiLut = null, codes = null, mapLut = null, mask = null, maskMin = 1 }) {
  const n = out32.length;
  for (let p = 0; p < n; p++) {
    let c = 0;
    if (labels && roiLut) c = roiLut[labels[p]] || 0;
    if (c === 0 && codes && mapLut && (!mask || mask[p] >= maskMin)) c = mapLut[codes[p]];
    out32[p] = c;
  }
  return out32;
}
