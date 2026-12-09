// The paradigm tab: the aperture of each run (ring, wedge, bar), one frame per TR from the masks
// the pRF fits used, looped on one clock, with the run's cycles on a timeline (data/task.json).

// Frame index shown at time t (s) of a run: volume floor(t / TR), minus the volumes dropped
// before the masks start; null before the first or after the last frame.
export function frameAt(t, frames, tr) {
  const k = Math.floor(t / tr) - frames.first_volume;
  return k >= 0 && k < frames.n ? k : null;
}

// Source rectangle of frame k in the tiled sheet.
export function frameRect(k, frames) {
  return { sx: (k % frames.columns) * frames.px, sy: Math.floor(k / frames.columns) * frames.px, size: frames.px };
}

const NS = "http://www.w3.org/2000/svg";
function el(name, attrs = {}, text) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

// The cycles of one run over its duration, with a playhead (returned to be moved).
function timeline(run, total) {
  const W = 300;
  const H = 34;
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, class: "timeline", role: "img",
    "aria-label": `${run.cycles.length} cycles over ${Math.round(total)} s` });
  const x = (t) => (t / total) * W;
  svg.append(el("rect", { x: 0, y: 4, width: W, height: 14, class: "tl-run" }));
  run.cycles.forEach((c, i) => {
    const r = el("rect", { x: x(c.onset), y: 4, width: Math.max(x(c.duration) - 1, 1), height: 14, rx: 2, class: "tl-cycle" });
    r.append(el("title", {}, `cycle ${i + 1}: ${c.onset.toFixed(1)} s, ${c.duration.toFixed(1)} s`));
    svg.append(r);
  });
  for (let t = 0; t <= total; t += 60) {
    svg.append(el("text", { x: Math.min(x(t), W - 14), y: 31, class: "sch-tick" }, `${t} s`));
  }
  const head = el("line", { x1: 0, x2: 0, y1: 1, y2: 21, class: "tl-head" });
  svg.append(head);
  return { svg, move: (t) => { head.setAttribute("x1", x(t)); head.setAttribute("x2", x(t)); } };
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${url}`));
    img.src = url;
  });
}

const RUN_LABELS = { rings: "Ring", wedges: "Wedge", bars: "Bar" };

// Build the three panels in `container`; returns {play, pause, playing}. `speed` x real time.
export async function apertureLoops(container, task, base, { speed = 4 } = {}) {
  const panels = [];
  for (const [name, run] of Object.entries(task.runs)) {
    const sheet = await loadImage(base + run.frames.file);
    const fig = document.createElement("figure");
    fig.className = "aperture";
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 192;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", `${RUN_LABELS[name] || name} aperture`);
    const cap = document.createElement("figcaption");
    cap.textContent = RUN_LABELS[name] || name;
    const total = task.tr_s * run.n_volumes;
    const tl = timeline(run, total);
    fig.append(cap, canvas, tl.svg);
    container.append(fig);
    panels.push({ run, sheet, canvas, ctx: canvas.getContext("2d"), tl, total });
  }
  const draw = (t) => {
    for (const p of panels) {
      const { ctx, canvas, run } = p;
      const tt = t % p.total;
      const w = canvas.width;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, w);
      ctx.beginPath();
      ctx.arc(w / 2, w / 2, w / 2 - 1, 0, 2 * Math.PI);
      ctx.fillStyle = "#1b1e25";
      ctx.fill();
      const k = frameAt(tt, run.frames, task.tr_s);
      if (k !== null) {
        const r = frameRect(k, run.frames);
        ctx.imageSmoothingEnabled = true;
        ctx.globalCompositeOperation = "lighter"; // black = no pattern: the field disc shows
        ctx.drawImage(p.sheet, r.sx, r.sy, r.size, r.size, 0, 0, w, w);
        ctx.globalCompositeOperation = "source-over";
      }
      ctx.beginPath();
      ctx.arc(w / 2, w / 2, 3, 0, 2 * Math.PI);
      ctx.fillStyle = "#fa4";
      ctx.fill();
      p.tl.move(tt);
    }
  };
  let t = 0;
  let last = null;
  let raf = null;
  const step = (now) => {
    if (last !== null) t += ((now - last) / 1000) * speed;
    last = now;
    draw(t);
    raf = requestAnimationFrame(step);
  };
  draw(0);
  return {
    play() { if (raf === null) { last = null; raf = requestAnimationFrame(step); } },
    pause() { if (raf !== null) cancelAnimationFrame(raf); raf = null; },
    get playing() { return raf !== null; },
  };
}
