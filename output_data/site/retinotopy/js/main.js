// Page wiring: page tabs (Maps / Paradigm), entry / view / layer / map controls, area list,
// legend, R2 threshold, readout, and the paradigm's aperture loops.
import { Viewer } from "./viewer.js";
import { apertureLoops } from "./schematic.js";
import { rampCss, angleColor, angleWords } from "./colormap.js";

const $ = (sel) => document.querySelector(sel);
const DEFAULT_R2 = 0.1;
const DEFAULT_VIEW = "surface"; // the geometry of the maps reads best on the cortical surface
const VIEWS = ["volume", "surface", "flat"];
const VIEW_LABELS = { volume: "Volume", surface: "Surface", flat: "Flat map" };
const MAP_ABOUT = {
  measured: "Measured: the analyzePRF fit of this participant's data, voxel by voxel. Shown where the fit explains enough variance (R² slider).",
  inferred: "Inferred: Neuropythy's fit of the measured maps to a group atlas prior, defined inside the twelve visual areas.",
};

const state = {
  entry: null, base: "", view: DEFAULT_VIEW, wantView: DEFAULT_VIEW, layer: "areas", map: "ang", r2: DEFAULT_R2,
  fill: false, hand: false, hidden: new Set(), selected: null, page: "maps",
};
const entries = new Map(); // id -> Promise<entry.json>
let index = null;
let loops = null;

function button(text, attrs = {}) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = text;
  for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v);
  return b;
}

function loadEntry(id) {
  if (!entries.has(id)) {
    const p = fetch(`data/${id}/entry.json`).then((r) => {
      if (!r.ok) throw new Error(`data/${id}/entry.json: ${r.status}`);
      return r.json();
    });
    p.catch(() => entries.delete(id));
    entries.set(id, p);
  }
  return entries.get(id);
}

function formatValue(map, value, code) {
  if (!Number.isFinite(value)) return `${map.label.toLowerCase()}: no data`;
  const name = map.label.replace(" (inferred)", "");
  if (map.kind === "angle") return `${name} ${Math.round(value)}° (${angleWords(value)})`;
  if (map.kind === "r2") return `R² ${value.toFixed(2)}`;
  const top = code === 255 ? "≥ " : "";
  return `${name} ${top}${value.toFixed(value < 1 ? 2 : 1)}${map.unit}`;
}

const viewer = new Viewer($("#brain-box"), {
  onPick: ({ roi }) => {
    state.selected = roi ? roi.key : null;
    render({ moveTo: false });
  },
});
viewer.onReport = ({ roi, map, value, code, r2, mm }) => {
  const parts = [];
  parts.push(roi ? `<strong style="color:${roi.color}">${roi.name}</strong> ${roi.full_name}` : "no visual area here");
  if (map) parts.push(formatValue(map, value, code));
  if (map && map.mask && map.kind !== "r2" && Number.isFinite(r2)) parts.push(`R² ${r2.toFixed(2)}`);
  if (mm) parts.push(`(${Math.round(mm.X)}, ${Math.round(mm.Y)}, ${Math.round(mm.Z)}) mm`);
  $("#readout").innerHTML = parts.join(" · ");
};

function currentLayer() {
  return state.entry.layers.find((l) => l.key === state.layer) || null;
}

function currentMap() {
  return state.entry.maps.find((m) => m.key === state.map) || null;
}

function drawWheel() {
  const c = $("#wheel");
  const ctx = c.getContext("2d");
  const n = c.width;
  const img = ctx.createImageData(n, n);
  const r = n / 2 - 2;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = x + 0.5 - n / 2;
      const dy = n / 2 - (y + 0.5);
      const d = Math.hypot(dx, dy);
      if (d > r) continue;
      const [cr, cg, cb] = angleColor((Math.atan2(dy, dx) * 180) / Math.PI);
      const p = 4 * (y * n + x);
      img.data.set([cr, cg, cb, d > r - 1 ? Math.round(255 * (r - d + 1)) : 255], p);
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.fillStyle = "#fa4";
  ctx.beginPath();
  ctx.arc(n / 2, n / 2, 2.5, 0, 2 * Math.PI);
  ctx.fill();
}

function renderControls() {
  const e = state.entry;
  $("#entry").value = e.id;
  for (const b of $("#view-tabs").children) {
    b.setAttribute("aria-pressed", String(b.dataset.view === state.view));
    b.disabled = !e.views[b.dataset.view];
    b.title = b.disabled ? "Volume only in MNI space" : "";
  }
  $("#layer-selector").hidden = e.layers.length < 2;
  $("#layer").replaceChildren(...e.layers.map((l) => {
    const o = new Option(l.label, l.key);
    o.selected = l.key === state.layer;
    return o;
  }));
  const mapSel = $("#map");
  const none = new Option("None", "");
  const groups = ["measured", "inferred"].map((family) => {
    const g = document.createElement("optgroup");
    g.label = family === "measured" ? "Measured (analyzePRF)" : "Inferred (Neuropythy)";
    g.append(...e.maps.filter((m) => m.family === family).map((m) => new Option(m.label, m.key)));
    return g;
  }).filter((g) => g.children.length);
  mapSel.replaceChildren(none, ...groups);
  mapSel.value = state.map;
  mapSel.disabled = e.maps.length === 0;
  $("#map-note").hidden = e.maps.length !== 0;
  const map = currentMap();
  $("#map-controls").hidden = !map;
  $("#map-hint").hidden = !!map || e.maps.length === 0;
  if (map) {
    $("#map-about").textContent = MAP_ABOUT[map.family];
    $("#legend-wheel").hidden = map.kind !== "angle";
    $("#legend-bar").hidden = map.kind === "angle";
    $("#colorbar").style.background = rampCss();
    $("#colorbar-lo").textContent = `${map.lo}${map.unit}`;
    $("#colorbar-hi").textContent = map.kind === "r2" ? `${map.hi}` : `≥ ${map.hi}${map.unit}`;
    $("#r2-field").hidden = !map.mask;
    $("#r2").value = state.r2;
    $("#r2-value").textContent = Number(state.r2).toFixed(2);
  }
  const hasHand = !!(e.views.flat && e.views.flat.outlines_file);
  $("#hand-row").hidden = !(state.view === "flat" && hasHand);
  $("#hand").checked = state.hand;
  $("#fill").checked = state.fill;
  renderRois();
}

function renderRois() {
  const layer = currentLayer();
  const list = $("#roi-list");
  $("#layer-about").textContent = layer ? layer.about : "";
  if (!layer) {
    list.replaceChildren();
    return;
  }
  const volume = state.entry.space === "T1w" ? "voxels (2 mm)" : "voxels (2 mm, MNI)";
  list.replaceChildren(...layer.rois.map((roi) => {
    const li = document.createElement("li");
    li.className = "roi";
    li.setAttribute("aria-selected", String(roi.key === state.selected));
    const show = document.createElement("input");
    show.type = "checkbox";
    show.checked = !state.hidden.has(roi.key);
    show.title = `Show ${roi.name}`;
    show.addEventListener("change", () => {
      if (show.checked) state.hidden.delete(roi.key);
      else state.hidden.add(roi.key);
      render({ moveTo: false });
    });
    const pick = button("", { class: "roi-pick", title: `Go to ${roi.name}` });
    const sw = document.createElement("span");
    sw.className = "swatch";
    sw.style.background = roi.color;
    const name = document.createElement("span");
    name.className = "roi-name";
    name.textContent = roi.name;
    const full = document.createElement("span");
    full.className = "roi-full";
    full.textContent = roi.full_name;
    const n = document.createElement("span");
    n.className = "roi-n";
    n.textContent = `${roi.nvox} ${volume}`;
    if (roi.overlap_lost) {
      n.title = `${roi.overlap_lost} of its voxels also belong to an area listed above it, which is drawn there`;
      n.textContent += ` · ${roi.overlap_lost} shared`;
    }
    pick.append(sw, name, full, n);
    pick.addEventListener("click", () => {
      state.selected = roi.key;
      render({ moveTo: true });
    });
    li.append(show, pick);
    return li;
  }));
}

function updateHash() {
  const p = new URLSearchParams({ entry: state.entry.id, view: state.view, map: state.map });
  if (state.page !== "maps") p.set("page", state.page);
  if (state.entry.layers.length > 1) p.set("layer", state.layer);
  if (state.r2 !== DEFAULT_R2) p.set("r2", String(state.r2));
  if (state.selected) p.set("roi", state.selected);
  if (state.fill) p.set("fill", "1");
  if (state.hand) p.set("hand", "1");
  history.replaceState(null, "", `#${p}`);
}

async function render({ moveTo = false } = {}) {
  renderControls();
  updateHash();
  $("#viewer-status").textContent = "";
  if (state.page !== "maps") return; // drawn when its panel is visible (brainsprite needs a width)
  try {
    await viewer.show({ ...state, moveTo });
  } catch (err) {
    console.error(err);
    $("#viewer-status").textContent = `Could not draw this view: ${err.message}`;
  }
}

async function selectEntry(id) {
  const entry = await loadEntry(id);
  state.entry = entry;
  state.base = `data/${id}/`;
  // the chosen view, or the volume when this entry lacks it (the group); kept for the next entry
  state.view = entry.views[state.wantView] ? state.wantView : "volume";
  if (!entry.layers.some((l) => l.key === state.layer)) state.layer = entry.layers[0] ? entry.layers[0].key : "";
  if (!entry.maps.some((m) => m.key === state.map)) state.map = "";
  // no map to show (the group): fill the areas
  if (!entry.maps.length) state.fill = true;
  const layer = currentLayer();
  if (state.selected && !(layer && layer.rois.some((r) => r.key === state.selected))) state.selected = null;
  await render({ moveTo: true });
}

// The Maps / Paradigm tabs; the viewer is redrawn when its panel comes back, since brainsprite
// sizes its canvas to a visible parent. The aperture loops play only on their tab.
function showPage(page, focus = false) {
  state.page = page;
  for (const tab of document.querySelectorAll("[role=tab]")) {
    const on = tab.id === `tab-${page}`;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !on;
    if (on && focus) tab.focus();
  }
  $("#selectors").hidden = page !== "maps";
  if (loops) {
    if (page === "paradigm" && $("#play").dataset.paused !== "1") loops.play();
    else loops.pause();
  }
}

function wire() {
  const pages = ["maps", "paradigm"];
  pages.forEach((page, i) => {
    const tab = $(`#tab-${page}`);
    tab.addEventListener("click", () => {
      showPage(page);
      if (state.entry) render();
    });
    tab.addEventListener("keydown", (ev) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
      if (!step) return;
      showPage(pages[(i + step + pages.length) % pages.length], true);
      if (state.entry) render();
    });
  });
  $("#entry").addEventListener("change", (ev) => selectEntry(ev.target.value));
  for (const view of VIEWS) {
    const b = button(VIEW_LABELS[view], { "data-view": view, class: "btn" });
    b.addEventListener("click", () => {
      state.view = state.wantView = view;
      render({ moveTo: true });
    });
    $("#view-tabs").append(b);
  }
  $("#layer").addEventListener("change", (ev) => {
    state.layer = ev.target.value;
    const layer = currentLayer();
    if (state.selected && !(layer && layer.rois.some((r) => r.key === state.selected))) state.selected = null;
    render({ moveTo: true });
  });
  $("#map").addEventListener("change", (ev) => {
    state.map = ev.target.value;
    state.fill = !state.map; // a map shows through outlined areas; no map: filled areas
    render();
  });
  $("#r2").addEventListener("input", (ev) => {
    state.r2 = Number(ev.target.value);
    render();
  });
  $("#fill").addEventListener("change", (ev) => {
    state.fill = ev.target.checked;
    render();
  });
  $("#hand").addEventListener("change", (ev) => {
    state.hand = ev.target.checked;
    render();
  });
  $("#play").addEventListener("click", (ev) => {
    if (!loops) return;
    const paused = loops.playing;
    if (paused) loops.pause();
    else loops.play();
    ev.target.dataset.paused = paused ? "1" : "0";
    ev.target.textContent = paused ? "Play" : "Pause";
  });
}

async function main() {
  wire();
  drawWheel();
  const p = new URLSearchParams(location.hash.slice(1));
  try {
    const task = await fetch("data/task.json").then((r) => r.json());
    $("#fact-run").textContent = `${task.run_s} s (${task.n_volumes} volumes, TR ${task.tr_s} s)`;
    loops = await apertureLoops($("#apertures"), task, "data/");
  } catch (err) {
    console.error(err);
  }
  index = await fetch("data/index.json").then((r) => r.json());
  $("#entry").replaceChildren(...index.entries.map((item) => new Option(item.label, item.id)));
  showPage(p.get("page") === "paradigm" ? "paradigm" : "maps");
  if (VIEWS.includes(p.get("view"))) state.view = state.wantView = p.get("view");
  if (p.has("layer")) state.layer = p.get("layer");
  if (p.has("map")) state.map = p.get("map");
  if (p.has("r2") && Number.isFinite(Number(p.get("r2")))) state.r2 = Number(p.get("r2"));
  if (p.has("roi")) state.selected = p.get("roi");
  state.fill = p.has("fill") ? p.get("fill") === "1" : !state.map;
  state.hand = p.get("hand") === "1";
  const first = index.entries.find((e) => e.id === p.get("entry")) || index.entries[0];
  await selectEntry(first.id);
}

main().catch((err) => {
  console.error(err);
  $("#viewer-status").textContent = `Could not load the data: ${err.message}. Serve the site over http (invoke serve).`;
});
