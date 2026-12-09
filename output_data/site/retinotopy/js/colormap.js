// Colours of the visual areas and the pRF maps (pure functions: tested with node --test).

// "#rrggbb" -> [r, g, b]
export function hexToRgb(hex) {
  const v = parseInt(hex.replace("#", ""), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

// [r, g, b, a] -> one little-endian RGBA word (the layout of an ImageData Uint32 view).
export function pack(r, g, b, a = 255) {
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

export function unpack(word) {
  return [word & 255, (word >>> 8) & 255, (word >>> 16) & 255, word >>> 24];
}

// The stored byte of a value sprite -> value (NaN for 0, "no data"); see analysis/volume.py.
export function codeToValue(code, lo, hi) {
  return code === 0 ? NaN : lo + ((code - 1) / 254) * (hi - lo);
}

// The smallest code whose value is >= v (for a threshold on a value sprite).
export function valueToCode(v, lo, hi) {
  return Math.min(255, Math.max(1, 1 + Math.ceil(((v - lo) / (hi - lo)) * 254 - 1e-9)));
}

// OKLCH -> sRGB bytes (clipped to the gamut).
export function oklchToRgb(L, C, hDeg) {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return lin.map((c) => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(Math.max(v, 0), 1) * 255);
  });
}

// Polar angle: a cyclic hue wheel at constant OKLCH lightness and chroma, so no angle looks
// brighter than another and 0° meets 360° without a seam. The angle is in visual-field degrees,
// counter-clockwise from the right horizontal meridian.
const WHEEL = { L: 0.72, C: 0.12, offset: 30 };
export function angleColor(deg) {
  return oklchToRgb(WHEEL.L, WHEEL.C, (((deg + WHEEL.offset) % 360) + 360) % 360);
}

// Eccentricity, size, R2: one hue, dark -> light (low values recede into the dark background).
export const SEQUENTIAL = ["#1757ac", "#2370cd", "#338ced", "#6aabf1", "#9dc8f7", "#cce3fd"].map(hexToRgb);

function lerp(a, b, f) {
  return Math.round(a + (b - a) * f);
}

export function sequentialColor(f) {
  const x = Math.min(Math.max(f, 0), 1) * (SEQUENTIAL.length - 1);
  const i = Math.min(Math.floor(x), SEQUENTIAL.length - 2);
  const g = x - i;
  return SEQUENTIAL[i].map((c, k) => lerp(c, SEQUENTIAL[i + 1][k], g));
}

// Colour of a value of map `m` ({kind, lo, hi}).
export function mapColor(value, m) {
  if (!Number.isFinite(value)) return null;
  if (m.kind === "angle") return angleColor(value);
  return sequentialColor((value - m.lo) / (m.hi - m.lo));
}

// 256-entry lookup table: stored byte -> packed colour (0 = transparent).
export function mapLut(m) {
  const lut = new Uint32Array(256);
  for (let code = 1; code < 256; code++) {
    const c = mapColor(codeToValue(code, m.lo, m.hi), m);
    lut[code] = c ? pack(c[0], c[1], c[2]) : 0;
  }
  return lut;
}

// CSS gradient of a sequential colour bar.
export function rampCss() {
  return `linear-gradient(90deg, ${SEQUENTIAL.map((c) => `rgb(${c.join(",")})`).join(", ")})`;
}

// Where in the visual field an angle points, in words ("upper left", "right horizontal").
export function angleWords(deg) {
  const a = ((deg % 360) + 360) % 360;
  const near = (t) => Math.min(Math.abs(a - t), 360 - Math.abs(a - t)) <= 10;
  if (near(0)) return "right horizontal meridian";
  if (near(90)) return "upper vertical meridian";
  if (near(180)) return "left horizontal meridian";
  if (near(270)) return "lower vertical meridian";
  return `${a < 180 ? "upper" : "lower"} ${a < 90 || a > 270 ? "right" : "left"}`;
}

// Label lookup table: label (1..n) -> packed area colour; 0 and hidden areas transparent.
export function roiLut(rois, visible = () => true) {
  const lut = new Uint32Array(rois.length + 1);
  rois.forEach((roi, i) => {
    if (!visible(roi, i)) return;
    const [r, g, b] = hexToRgb(roi.color);
    lut[i + 1] = pack(r, g, b);
  });
  return lut;
}
