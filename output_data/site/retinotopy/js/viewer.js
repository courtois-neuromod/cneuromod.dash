// The brain viewer of one page: one brainsprite per (entry, view), made on first use. Every view
// of an entry shares one background picture; each layer set is a lossless label sprite and each
// pRF map a value sprite, decoded once and composed into the overlay canvas on every change.
// Measured maps are masked by the R2 value sprite of the same view.
/* global brainsprite, brainspriteParcels */
import { roiLut, mapLut, codeToValue, valueToCode } from "./colormap.js";
import { compose, decodeLabels, decodeCodes } from "./compose.js";
import { panelSize, strokeOutlines } from "./outline.js";

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${url}`));
    img.src = url;
  });
}

function rgbaOf(img) {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height).data;
}

// A one-pixel colormap: brainspriteParcels wants one, but the overlay is painted here.
function dummyColormap() {
  const c = document.createElement("canvas");
  c.width = 2;
  c.height = 1;
  return c;
}

export class Viewer {
  constructor(box, { onPick } = {}) {
    this.box = box;
    this.onPick = onPick || (() => {});
    this.handles = new Map(); // "<entry>|<view>" -> Promise<handle>
    this.state = null;
    this.current = null; // handle on screen
    this.outlines = new Map(); // entry id -> Promise<outlines>
  }

  // The overlay sprite size of a view (pixels).
  static spriteSize(entry, view) {
    const s = entry.views[view].sprite;
    return { w: s.n_cols * s.nb_slice.Y, h: s.n_rows * s.nb_slice.Z, nb: s.nb_slice };
  }

  handle(entry, base, view) {
    const key = `${entry.id}|${view}`;
    if (!this.handles.has(key)) {
      const p = (async () => {
        const v = entry.views[view];
        const bg = await loadImage(base + v.bg_file);
        const size = Viewer.spriteSize(entry, view);
        const blank = document.createElement("canvas");
        blank.width = size.w;
        blank.height = size.h;
        return { key, entry, base, view, bg, size, blank, brain: null, wrap: null,
          layers: new Map(), maps: new Map() };
      })();
      p.catch(() => this.handles.delete(key));
      this.handles.set(key, p);
    }
    return this.handles.get(key);
  }

  async layerData(h, key) {
    if (!key) return null;
    if (!h.layers.has(key)) {
      const layer = h.entry.layers.find((l) => l.key === key);
      const p = loadImage(h.base + layer.files[h.view]).then((img) => {
        const parcels = brainspriteParcels({ labels: img, colorMap: dummyColormap(), min: 0, max: 1 });
        return { layer, parcels, labels: decodeLabels(rgbaOf(img)), image: null };
      });
      p.catch(() => h.layers.delete(key));
      h.layers.set(key, p);
    }
    return h.layers.get(key);
  }

  async mapData(h, key) {
    if (!key) return null;
    if (!h.maps.has(key)) {
      const map = h.entry.maps.find((m) => m.key === key);
      if (!map) return null;
      const p = loadImage(h.base + map.files[h.view]).then((img) => ({ map, codes: decodeCodes(rgbaOf(img)) }));
      p.catch(() => h.maps.delete(key));
      h.maps.set(key, p);
    }
    return h.maps.get(key);
  }

  outlinesOf(entry, base) {
    const file = entry.views.flat && entry.views.flat.outlines_file;
    if (!file) return Promise.resolve(null);
    if (!this.outlines.has(entry.id)) {
      this.outlines.set(entry.id, fetch(base + file).then((r) => r.json()));
    }
    return this.outlines.get(entry.id);
  }

  makeBrain(h) {
    const canvas = document.createElement("canvas");
    canvas.className = "brain-canvas";
    h.wrap = document.createElement("div");
    h.wrap.className = `brain-view brain-view-${h.view}`;
    if (h.view !== "volume") {
      // a picture: keep it within ~70% of the viewport height
      h.wrap.style.maxWidth = `min(100%, ${Math.round((70 * h.size.w) / h.size.h)}vh)`;
    }
    h.wrap.append(canvas);
    this.box.append(h.wrap);
    const v = h.entry.views[h.view];
    const volume = h.view === "volume";
    h.brain = brainsprite({
      canvas,
      sprite: h.bg,
      nbSlice: volume ? v.bg_sprite.nb_slice : v.sprite.nb_slice,
      affine: volume ? v.bg_sprite.affine : v.sprite.affine,
      overlays: [{
        sprite: h.blank, nbSlice: v.sprite.nb_slice, opacity: 0.85, smooth: false,
        draw: (brain, type, rect) => this.drawHook(h, brain, type, rect),
      }],
      flagCoordinates: volume,
      crosshair: true,
      colorCrosshair: "#38bdf8",
      overlayKeys: {},
      onclick: () => this.picked(h),
      ...(volume ? {} : { view: "sagittal", showLR: false }),
    });
  }

  // Lines drawn over each panel: coloured ROI outlines (fill off), the selected ROI's outline,
  // the hand-drawn flat-map outlines.
  drawHook(h, brain, type, rect) {
    const st = this.state;
    const ld = h.active;
    if (!st || !ld) return;
    const ctx = brain.context;
    if (ld.data) {
      if (!st.fill) {
        const n = panelSize(type, brain.overlays[0].nbSlice);
        const sx = rect.width / n.w;
        const sy = rect.height / n.h;
        ld.data.layer.rois.forEach((roi, i) => {
          if (st.hidden.has(roi.key)) return;
          const seg = ld.data.parcels.outlineSegments(brain, type, i + 1);
          if (!seg.length) return;
          ctx.save();
          ctx.beginPath();
          for (let k = 0; k < seg.length; k += 4) {
            ctx.moveTo(rect.x + seg[k] * sx, rect.y + seg[k + 1] * sy);
            ctx.lineTo(rect.x + seg[k + 2] * sx, rect.y + seg[k + 3] * sy);
          }
          ctx.strokeStyle = roi.color;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        });
      }
      ld.data.parcels.drawOutline(brain, type, rect);
    }
    if (h.view === "flat" && st.hand && ld.outlines) {
      strokeOutlines(ctx, ld.outlines, rect, h.size.w, h.size.h, { color: "#ffffff", width: 1.6, dash: [5, 3] });
    }
  }

  // Show `state` ({entry, base, view, layer, map, r2, fill, hand, hidden, selected}); the latest
  // call wins.
  async show(state) {
    this.state = state;
    const token = (this.token = {});
    const h = await this.handle(state.entry, state.base, state.view);
    const map = state.entry.maps.find((m) => m.key === state.map);
    const [data, tm, mask, outlines] = await Promise.all([
      this.layerData(h, state.layer), this.mapData(h, state.map),
      map && map.mask ? this.mapData(h, map.mask) : null,
      state.view === "flat" ? this.outlinesOf(state.entry, state.base) : null,
    ]);
    if (token !== this.token) return;
    for (const other of this.box.querySelectorAll(".brain-view")) other.hidden = true;
    if (!h.brain) this.makeBrain(h);
    h.wrap.hidden = false;
    h.active = { data, tm, mask, outlines };
    const sprite = data ? data.parcels.canvas : h.blank;
    h.brain.overlays[0].sprite = sprite;
    const ctx = sprite.getContext("2d");
    const image = ctx.createImageData(h.size.w, h.size.h);
    const lut = data ? roiLut(data.layer.rois, (roi) => state.fill && !state.hidden.has(roi.key)) : null;
    const ml = tm ? mapLut(tm.map) : null;
    const maskMin = mask ? valueToCode(state.r2, mask.map.lo, mask.map.hi) : 1;
    compose(new Uint32Array(image.data.buffer), {
      labels: data && data.labels, roiLut: lut, codes: tm && tm.codes, mapLut: ml,
      mask: mask && mask.codes, maskMin,
    });
    ctx.putImageData(image, 0, 0);
    if (data) {
      const sel = state.selected;
      const i = sel ? data.layer.rois.findIndex((r) => r.key === sel) : -1;
      data.parcels.setOutline({ outlineHighlight: i >= 0 ? { label: i + 1, color: "#ffffff", width: 2.5 } : false });
    }
    const moved = this.current !== h || state.moveTo;
    this.current = h;
    h.brain.resize();
    if (moved && state.selected && data) this.moveTo(h, data, state.selected);
    h.brain.refresh();
    this.report(h);
  }

  // Crosshair to an ROI: its volume point, or its pixel on the surface / flat picture.
  moveTo(h, data, key) {
    const roi = data.layer.rois.find((r) => r.key === key);
    if (!roi) return;
    const brain = h.brain;
    if (h.view === "volume") {
      const c = roi.centroid_mm;
      const a = brain.affine;
      if (!c) return;
      ["X", "Y", "Z"].forEach((axis, i) => {
        const v = Math.round((c[i] - a[i][3]) / a[i][i]);
        brain.numSlice[axis] = Math.min(Math.max(v, 0), brain.nbSlice[axis] - 1);
        brain.coordinatesSlice[axis] = a[i][i] * brain.numSlice[axis] + a[i][3];
      });
    } else {
      const c = h.view === "surface" ? roi.surface_center : roi.flat_center;
      if (!c) return;
      brain.numSlice.X = 0;
      [brain.numSlice.Y, brain.numSlice.Z] = c;
      [brain.coordinatesSlice.Y, brain.coordinatesSlice.Z] = c;
    }
  }

  // What is under the crosshair: {roi, map, value, code, r2, mm}.
  probe(h) {
    const pos = h.brain.overlayPosition(0);
    const p = pos.y * h.size.w + pos.x;
    const { data, tm, mask } = h.active || {};
    let roi = null;
    if (data) {
      const label = data.labels[p];
      roi = label >= 1 ? data.layer.rois[label - 1] : null;
    }
    const code = tm ? tm.codes[p] : 0;
    const value = tm ? codeToValue(code, tm.map.lo, tm.map.hi) : NaN;
    const r2 = mask ? codeToValue(mask.codes[p], mask.map.lo, mask.map.hi) : NaN;
    return { roi, map: tm ? tm.map : null, value, code, r2, mm: h.view === "volume" ? { ...h.brain.coordinatesSlice } : null };
  }

  report(h) {
    if (this.onReport) this.onReport(this.probe(h));
  }

  picked(h) {
    const probe = this.probe(h);
    this.onPick(probe);
  }
}
