// The brain viewer of one page: one brainsprite per (entry, view), made on first use. Every view
// of an entry shares one background picture; each layer set is a lossless label sprite and each
// t-map a value sprite, decoded once and composed into the overlay canvas on every change.
// The flat map also has a zoomed view (its own brainsprite): every picture cropped to the window
// of entry.views.flat.zoom, with a thumbnail of the whole map that marks the window.
/* global brainsprite, brainspriteParcels */
import { roiLut, tLut, codeToT } from "./colormap.js";
import { compose, decodeLabels, decodeCodes } from "./compose.js";
import { panelSize, strokeOutlines } from "./outline.js";
import { fromWindow, fullWindow, intoWindow, pixelToSlice, sliceToPixel } from "./zoom.js";

const THUMB_WIDTH = 180; // CSS pixels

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
  c.width = img.naturalWidth || img.width;
  c.height = img.naturalHeight || img.height;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height).data;
}

// The part `win` of a picture, as a canvas (the picture itself when there is no window).
function crop(img, win) {
  if (!win) return img;
  const c = document.createElement("canvas");
  c.width = win.w;
  c.height = win.h;
  c.getContext("2d").drawImage(img, win.x, win.y, win.w, win.h, 0, 0, win.w, win.h);
  return c;
}

// A one-pixel colormap: brainspriteParcels wants one, but the overlay is painted here.
function dummyColormap() {
  const c = document.createElement("canvas");
  c.width = 2;
  c.height = 1;
  return c;
}

export class Viewer {
  constructor(box, { onPick, onUnzoom } = {}) {
    this.box = box;
    this.onPick = onPick || (() => {});
    this.onUnzoom = onUnzoom || (() => {});
    this.handles = new Map(); // "<entry>|<view>[|zoom]" -> Promise<handle>
    this.state = null;
    this.current = null; // handle on screen
    this.outlines = new Map(); // entry id -> Promise<outlines>
  }

  // The overlay sprite size of a view (pixels).
  static spriteSize(entry, view) {
    const s = entry.views[view].sprite;
    return { w: s.n_cols * s.nb_slice.Y, h: s.n_rows * s.nb_slice.Z, nb: s.nb_slice };
  }

  // The zoom window of a view, or null (only the flat map has one).
  static zoomOf(entry, view, zoom) {
    return zoom && view === "flat" ? entry.views.flat.zoom || null : null;
  }

  handle(entry, base, view, zoom) {
    const win = Viewer.zoomOf(entry, view, zoom);
    const key = `${entry.id}|${view}${win ? "|zoom" : ""}`;
    if (!this.handles.has(key)) {
      const p = (async () => {
        const v = entry.views[view];
        const full = await loadImage(base + v.bg_file);
        const whole = Viewer.spriteSize(entry, view);
        const size = win ? { w: win.w, h: win.h, nb: { X: 1, Y: win.w, Z: win.h } } : whole;
        const blank = document.createElement("canvas");
        blank.width = size.w;
        blank.height = size.h;
        return { key, entry, base, view, win, whole, full, bg: crop(full, win), size, blank,
          brain: null, wrap: null, thumb: null, layers: new Map(), tmaps: new Map() };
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
      const p = loadImage(h.base + layer.files[h.view]).then((whole) => {
        const img = crop(whole, h.win);
        const parcels = brainspriteParcels({ labels: img, colorMap: dummyColormap(), min: 0, max: 1 });
        return { layer, parcels, labels: decodeLabels(rgbaOf(img)), image: null };
      });
      p.catch(() => h.layers.delete(key));
      h.layers.set(key, p);
    }
    return h.layers.get(key);
  }

  async tmapData(h, key) {
    if (!key) return null;
    if (!h.tmaps.has(key)) {
      const tmap = h.entry.tmaps.find((t) => t.key === key);
      const p = loadImage(h.base + tmap.files[h.view])
        .then((img) => ({ tmap, codes: decodeCodes(rgbaOf(crop(img, h.win))) }));
      p.catch(() => h.tmaps.delete(key));
      h.tmaps.set(key, p);
    }
    return h.tmaps.get(key);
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
    if (h.win) h.wrap.append(this.makeThumb(h));
    this.box.append(h.wrap);
    const v = h.entry.views[h.view];
    const volume = h.view === "volume";
    h.brain = brainsprite({
      canvas,
      sprite: h.bg,
      nbSlice: volume ? v.bg_sprite.nb_slice : h.size.nb,
      affine: volume ? v.bg_sprite.affine : v.sprite.affine,
      overlays: [{
        sprite: h.blank, nbSlice: h.size.nb, opacity: 0.85, smooth: false,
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

  // The thumbnail of the zoomed flat map: the whole map, the window and the crosshair. A click
  // on it shows the whole map.
  makeThumb(h) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "brain-thumb";
    b.title = "Show the whole flat map";
    b.setAttribute("aria-label", "Show the whole flat map");
    const c = document.createElement("canvas");
    const ratio = window.devicePixelRatio || 1;
    c.width = Math.round(THUMB_WIDTH * ratio);
    c.height = Math.round((THUMB_WIDTH * ratio * h.whole.h) / h.whole.w);
    c.style.width = `${THUMB_WIDTH}px`;
    b.append(c);
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      this.onUnzoom();
    });
    h.thumb = c;
    return b;
  }

  drawThumb(h) {
    const c = h.thumb;
    const ctx = c.getContext("2d");
    const s = c.width / h.whole.w;
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.globalAlpha = 0.8;
    ctx.drawImage(h.full, 0, 0, c.width, c.height);
    ctx.globalAlpha = 1;
    const w = h.win;
    const lw = Math.max(1.5, 1.5 * (window.devicePixelRatio || 1));
    ctx.lineWidth = lw;
    ctx.strokeStyle = "#ffaa44";
    ctx.strokeRect(w.x * s + lw / 2, w.y * s + lw / 2, w.w * s - lw, w.h * s - lw);
    if (h.brain) {
      const [col, row] = this.flatPoint(h);
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.arc(col * s, row * s, 2.5 * (window.devicePixelRatio || 1), 0, 2 * Math.PI);
      ctx.fill();
    }
  }

  // Crosshair of a flat-map handle, in pixels of the whole picture ([column, row]), and back.
  flatPoint(h) {
    const b = h.brain;
    const p = sliceToPixel([b.numSlice.Y, b.numSlice.Z], h.size.h);
    return fromWindow(p, h.win || fullWindow(h.size.w, h.size.h));
  }

  setFlatPoint(h, point) {
    const p = intoWindow(point, h.win || fullWindow(h.size.w, h.size.h));
    if (!p) return false;
    const b = h.brain;
    b.numSlice.X = 0;
    [b.numSlice.Y, b.numSlice.Z] = pixelToSlice(p, h.size.h);
    [b.coordinatesSlice.Y, b.coordinatesSlice.Z] = [b.numSlice.Y, b.numSlice.Z];
    return true;
  }

  // Lines drawn over each panel: coloured ROI outlines (fill off), the selected ROI's outline,
  // the hand-drawn flat-map outlines.
  drawHook(h, brain, type, rect) {
    if (h.thumb) this.drawThumb(h);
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
      strokeOutlines(ctx, ld.outlines, rect, h.size.w, h.size.h, {
        color: "#ffffff", width: 1.6, dash: [5, 3], origin: h.win ? [h.win.x, h.win.y] : [0, 0],
      });
    }
  }

  // Show `state` ({entry, base, view, layer, tmap, threshold, negative, fill, hand, hidden,
  // selected}); the latest call wins.
  async show(state) {
    this.state = state;
    const token = (this.token = {});
    const h = await this.handle(state.entry, state.base, state.view, state.zoom);
    const [data, tm, outlines] = await Promise.all([
      this.layerData(h, state.layer), this.tmapData(h, state.tmap),
      state.view === "flat" ? this.outlinesOf(state.entry, state.base) : null,
    ]);
    if (token !== this.token) return;
    for (const other of this.box.querySelectorAll(".brain-view")) other.hidden = true;
    if (!h.brain) this.makeBrain(h);
    h.wrap.hidden = false;
    h.active = { data, tm, outlines };
    const sprite = data ? data.parcels.canvas : h.blank;
    h.brain.overlays[0].sprite = sprite;
    const ctx = sprite.getContext("2d");
    const image = ctx.createImageData(h.size.w, h.size.h);
    const lut = data ? roiLut(data.layer.rois, (roi) => state.fill && !state.hidden.has(roi.key)) : null;
    const tl = tm ? tLut({ clip: tm.tmap.clip, threshold: state.threshold, negative: state.negative }) : null;
    compose(new Uint32Array(image.data.buffer), { labels: data && data.labels, roiLut: lut, codes: tm && tm.codes, tLut: tl });
    ctx.putImageData(image, 0, 0);
    if (data) {
      const sel = state.selected;
      const i = sel ? data.layer.rois.findIndex((r) => r.key === sel) : -1;
      data.parcels.setOutline({ outlineHighlight: i >= 0 ? { label: i + 1, color: "#ffffff", width: 2.5 } : false });
    }
    const prev = this.current;
    const moved = prev !== h || state.moveTo;
    this.current = h;
    h.brain.resize();
    // zoomed <-> whole flat map: the crosshair stays where it was, when the new view shows it
    const kept = !state.moveTo && prev && prev !== h && prev.brain && prev.entry === h.entry
      && prev.view === "flat" && h.view === "flat" && this.setFlatPoint(h, this.flatPoint(prev));
    if (moved && !kept && state.selected && data) this.moveTo(h, data, state.selected);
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
      if (h.view === "flat") {
        this.setFlatPoint(h, sliceToPixel(c, h.whole.h));
        return;
      }
      brain.numSlice.X = 0;
      [brain.numSlice.Y, brain.numSlice.Z] = c;
      [brain.coordinatesSlice.Y, brain.coordinatesSlice.Z] = c;
    }
  }

  // What is under the crosshair: {roi, t}.
  probe(h) {
    const pos = h.brain.overlayPosition(0);
    const p = pos.y * h.size.w + pos.x;
    const { data, tm } = h.active || {};
    let roi = null;
    if (data) {
      const label = data.labels[p];
      roi = label >= 1 ? data.layer.rois[label - 1] : null;
    }
    const t = tm ? codeToT(tm.codes[p], tm.tmap.clip) : NaN;
    return { roi, t, mm: h.view === "volume" ? { ...h.brain.coordinatesSlice } : null };
  }

  report(h) {
    if (this.onReport) this.onReport(this.probe(h));
  }

  picked(h) {
    const probe = this.probe(h);
    this.onPick(probe);
  }
}
