// The hand-drawn flat-map outlines: picture pixels -> canvas (pure: tested with node).

// Polyline [[x, y], ...] in picture pixels -> canvas coordinates of panel `rect`, which shows the
// W x H part of the picture whose top-left pixel is `origin`.
export function toCanvas(points, rect, width, height, origin = [0, 0]) {
  const sx = rect.width / width;
  const sy = rect.height / height;
  return points.map(([x, y]) => [rect.x + (x - origin[0]) * sx, rect.y + (y - origin[1]) * sy]);
}

export function strokeOutlines(ctx, outlines, rect, width, height, style) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.x, rect.y, rect.width, rect.height);
  ctx.clip();
  for (const [name, lines] of Object.entries(outlines)) {
    ctx.beginPath();
    for (const line of lines) {
      toCanvas(line, rect, width, height, style.origin).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    }
    ctx.strokeStyle = (style.colors && style.colors[name]) || style.color || "#fff";
    ctx.lineWidth = style.width || 1.5;
    ctx.setLineDash(style.dash || []);
    ctx.stroke();
  }
  ctx.restore();
}

// Panel size, in overlay pixels, of a brainsprite panel type for an overlay of nb_slice `n`.
export function panelSize(type, n) {
  if (type === "X") return { w: n.Y, h: n.Z };
  if (type === "Y") return { w: n.X, h: n.Z };
  return { w: n.X, h: n.Y };
}
