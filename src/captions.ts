import { type Cue, type Track, projectLength } from "./tracks";

// Cues stay in source time. Project edits only change the visible window.
export function timelineCues(tracks: Track[]) {
  const length = projectLength(tracks);
  return tracks
    .flatMap((t) =>
      t.hideCaptions
        ? []
        : (t.captions ?? []).map((c) => ({
            text: c.text.trim(),
            start: t.start + Math.max(0, c.start - t.trim[0]),
            end: Math.min(
              length,
              t.start + (Math.min(t.trim[1], c.end) - t.trim[0]),
            ),
          })),
    )
    .filter((c) => c.text && c.end > c.start)
    .sort((a, b) => a.start - b.start);
}
export function lineAt(cues: Cue[], time: number) {
  return cues
    .filter((c) => c.start <= time && time < c.end)
    .map((c) => c.text)
    .join(" ");
}
export function subtitleFile(cues: Cue[]) {
  function stamp(t: number) {
    const ms = Math.round(t * 1000);
    return (
      [
        Math.floor(ms / 3600000),
        Math.floor(ms / 60000) % 60,
        Math.floor(ms / 1000) % 60,
      ]
        .map((n) => String(n).padStart(2, "0"))
        .join(":") +
      "," +
      String(ms % 1000).padStart(3, "0")
    );
  }
  return cues
    .map(
      (c, i) =>
        i +
        1 +
        "\n" +
        stamp(c.start) +
        " --> " +
        stamp(c.end) +
        "\n" +
        c.text +
        "\n",
    )
    .join("\n");
}
export function paint(ctx: CanvasRenderingContext2D, text: string) {
  if (!text) return;
  const { width: w, height: h } = ctx.canvas;
  ctx.save();
  const font = Math.min(w * 0.058, h * 0.075);
  ctx.font = "bold " + font + "px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/(\s+|[\u3000-\u9fff])/u)) {
    if (line && ctx.measureText(line + word).width > w * 0.88) {
      lines.push(line.trim());
      line = "";
    }
    line += word;
  }
  if (line.trim()) lines.push(line.trim());
  const step = Math.min(font * 1.24, (h * 0.8) / lines.length);
  ctx.fillStyle = "rgba(0,0,0,.78)";
  const width = Math.min(
    w * 0.94,
    Math.max(...lines.map((s) => ctx.measureText(s).width)) + font * 0.72,
  );
  const top = h * 0.89 - lines.length * step;
  ctx.fillRect(
    (w - width) / 2,
    top - step * 0.12,
    width,
    step * (lines.length + 0.24),
  );
  ctx.fillStyle = "white";
  ctx.font = "bold " + Math.min(font, step * 0.82) + "px system-ui, sans-serif";
  lines.forEach((s, i) =>
    ctx.fillText(s, w / 2, top + (i + 0.5) * step, w * 0.89),
  );
  ctx.restore();
}
