// Page wiring: page tabs (ROIs / Paradigm), entry / view / layer / t-map controls, ROI list,
// readout, and the paradigm schematic.
import { Viewer } from "./viewer.js";
import { runsSvg, legend } from "./schematic.js";
import { rampCss } from "./colormap.js";

const $ = (sel) => document.querySelector(sel);
const DEFAULT_THRESHOLD = 3.72; // the paper's cutoff (alpha = 0.0001)
const VIEW_LABELS = { volume: "Volume", surface: "Surface", flat: "Flat map" };

const state = {
  entry: null, base: "", view: "volume", layer: "task", tmap: "", threshold: DEFAULT_THRESHOLD,
  negative: false, fill: true, hand: false, zoom: true, hidden: new Set(), selected: null, page: "rois",
};
const entries = new Map(); // id -> Promise<entry.json>
let index = null;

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

const viewer = new Viewer($("#brain-box"), {
  onPick: ({ roi }) => {
    state.selected = roi ? roi.key : null;
    render({ moveTo: false });
  },
  onUnzoom: () => {
    state.zoom = false;
    render();
  },
});
viewer.onReport = ({ roi, t, mm }) => {
  const parts = [];
  parts.push(roi ? `<strong style="color:${roi.color}">${roi.name}</strong> ${roi.full_name}` : "no ROI under the crosshair");
  if (state.tmap) parts.push(Number.isFinite(t) ? `t = ${t.toFixed(1)}` : "t: n/a");
  if (mm) parts.push(`(${Math.round(mm.X)}, ${Math.round(mm.Y)}, ${Math.round(mm.Z)}) mm`);
  $("#readout").innerHTML = parts.join(" · ");
};

function currentLayer() {
  return state.entry.layers.find((l) => l.key === state.layer) || null;
}

function renderControls() {
  const e = state.entry;
  $("#entry").value = e.id;
  for (const b of $("#view-tabs").children) b.setAttribute("aria-pressed", String(b.dataset.view === state.view));
  const layerSel = $("#layer");
  layerSel.replaceChildren(...[["", "None"], ...e.layers.map((l) => [l.key, l.label])].map(([k, label]) => {
    const o = new Option(label, k);
    o.selected = k === state.layer;
    return o;
  }));
  const tmapSel = $("#tmap");
  tmapSel.replaceChildren(...[["", "None"], ...e.tmaps.map((t) => [t.key, t.label])].map(([k, label]) => {
    const o = new Option(label, k);
    o.selected = k === state.tmap;
    return o;
  }));
  tmapSel.disabled = e.tmaps.length === 0;
  $("#tmap-note").hidden = e.tmaps.length !== 0;
  const tm = e.tmaps.find((t) => t.key === state.tmap);
  $("#tmap-controls").hidden = !tm;
  $("#tmap-hint").hidden = !!tm || e.tmaps.length === 0;
  if (tm) {
    const thr = $("#threshold");
    thr.min = tm.floor;
    thr.max = Math.max(tm.clip - 1, tm.floor + 1);
    thr.value = state.threshold;
    $("#threshold-value").textContent = Number(state.threshold).toFixed(1);
    $("#colorbar").style.background = rampCss(state.negative);
    $("#colorbar-lo").textContent = state.negative ? `−${tm.clip}` : Number(state.threshold).toFixed(1);
    $("#colorbar-hi").textContent = `${tm.clip}`;
  }
  const hasHand = !!(e.views.flat && e.views.flat.outlines_file);
  $("#hand-row").hidden = !(state.view === "flat" && hasHand);
  $("#hand").checked = state.hand;
  $("#zoom-row").hidden = !(state.view === "flat" && e.views.flat && e.views.flat.zoom);
  $("#zoom").checked = state.zoom;
  $("#fill").checked = state.fill;
  $("#negative").checked = state.negative;
  renderRois();
}

function renderRois() {
  const layer = currentLayer();
  const list = $("#roi-list");
  $("#layer-about").textContent = layer ? layer.about : "No ROI layer shown.";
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
    if (roi.overlap_lost) n.title = `${roi.overlap_lost} of its voxels also belong to an ROI listed above it, which is drawn there`;
    if (roi.overlap_lost) n.textContent += ` · ${roi.overlap_lost} shared`;
    const off = [];
    if (!roi.surface_center) off.push("surface");
    if (!roi.flat_center) off.push("flat map");
    if (off.length) n.textContent += ` · not on the ${off.join(" or ")}`;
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
  const p = new URLSearchParams({ entry: state.entry.id, view: state.view, layer: state.layer });
  if (state.page !== "rois") p.set("page", state.page);
  if (state.tmap) p.set("tmap", state.tmap);
  if (state.selected) p.set("roi", state.selected);
  if (state.hand) p.set("hand", "1");
  if (!state.zoom) p.set("zoom", "0");
  history.replaceState(null, "", `#${p}`);
}

async function render({ moveTo = false } = {}) {
  renderControls();
  updateHash();
  $("#viewer-status").textContent = "";
  if (state.page !== "rois") return; // drawn when its panel is visible (brainsprite needs a width)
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
  if (!entry.layers.some((l) => l.key === state.layer)) state.layer = entry.layers[0] ? entry.layers[0].key : "";
  if (!entry.tmaps.some((t) => t.key === state.tmap)) state.tmap = "";
  const layer = currentLayer();
  if (state.selected && !(layer && layer.rois.some((r) => r.key === state.selected))) state.selected = null;
  await render({ moveTo: true });
}

// The ROIs / Paradigm tabs; the viewer is redrawn when its panel comes back, since brainsprite
// sizes its canvas to a visible parent.
function showPage(page, focus = false) {
  state.page = page;
  for (const tab of document.querySelectorAll("[role=tab]")) {
    const on = tab.id === `tab-${page}`;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    document.getElementById(tab.getAttribute("aria-controls")).hidden = !on;
    if (on && focus) tab.focus();
  }
  $("#selectors").hidden = page !== "rois";
}

function wire() {
  const pages = ["rois", "paradigm"];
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
  for (const view of ["volume", "surface", "flat"]) {
    const b = button(VIEW_LABELS[view], { "data-view": view, class: "btn" });
    b.addEventListener("click", () => {
      state.view = view;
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
  $("#tmap").addEventListener("change", (ev) => {
    state.tmap = ev.target.value;
    render();
  });
  $("#threshold").addEventListener("input", (ev) => {
    state.threshold = Number(ev.target.value);
    render();
  });
  $("#negative").addEventListener("change", (ev) => {
    state.negative = ev.target.checked;
    render();
  });
  $("#fill").addEventListener("change", (ev) => {
    state.fill = ev.target.checked;
    render();
  });
  $("#zoom").addEventListener("change", (ev) => {
    state.zoom = ev.target.checked;
    render();
  });
  $("#hand").addEventListener("change", (ev) => {
    state.hand = ev.target.checked;
    render();
  });
}

async function main() {
  wire();
  try {
    const task = await fetch("data/task.json").then((r) => r.json());
    $("#schematic-runs").append(runsSvg(task));
    legend($("#schematic-legend"));
    $("#fact-run").textContent = `${task.run_s} s (${task.n_volumes} volumes, TR ${task.tr_s} s)`;
  } catch (err) {
    console.error(err);
  }
  index = await fetch("data/index.json").then((r) => r.json());
  $("#entry").replaceChildren(...index.entries.map((item) => new Option(item.label, item.id)));
  const p = new URLSearchParams(location.hash.slice(1));
  showPage(p.get("page") === "paradigm" ? "paradigm" : "rois");
  if (["volume", "surface", "flat"].includes(p.get("view"))) state.view = p.get("view");
  if (p.has("layer")) state.layer = p.get("layer");
  if (p.has("tmap")) state.tmap = p.get("tmap");
  if (p.has("roi")) state.selected = p.get("roi");
  state.hand = p.get("hand") === "1";
  state.zoom = p.get("zoom") !== "0";
  const first = index.entries.find((e) => e.id === p.get("entry")) || index.entries[0];
  await selectEntry(first.id);
}

main().catch((err) => {
  console.error(err);
  $("#viewer-status").textContent = `Could not load the data: ${err.message}. Serve the site over http (invoke serve).`;
});
