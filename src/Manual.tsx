import { useRef } from "react";
import { Plus, Download, Trash2 } from "lucide-react";
import { timelineCues, subtitleFile } from "./captions";
import { sourceTime, projectTime, rate } from "./effects";
import type { Track, Cue, Mix } from "./tracks";
import type { Transport } from "./Player";
export function Manual({
  t,
  mix,
  change,
  patch,
  clock,
}: {
  t: Track;
  mix: Mix;
  change: (p: Partial<Mix>) => void;
  patch: (p: Partial<Track>) => void;
  clock: Transport;
}) {
  const all = t.captions ?? [];
  const [from, to] = t.trim;
  const visible = all.filter((c) => c.start < to && c.end > from);
  const time = (n: number) => projectTime(t, n);
  const ref = useRef<HTMLDivElement>(null);
  function update(c: Cue, next?: Cue) {
    patch({
      captions: all.flatMap((x) => (x === c ? (next ? [next] : []) : [x])),
    });
  }
  function add() {
    const start = Math.max(
      from,
      Math.min(to - 0.01, sourceTime(t, clock.time)),
    );
    patch({
      hideCaptions: false,
      captions: [
        ...all,
        { start, end: Math.min(to, start + 2 * rate(t)), text: "" },
      ],
    });
    clock.seek(time(start));
    requestAnimationFrame(() =>
      ref.current
        ?.querySelector<HTMLInputElement>(".cue:last-child input[type=text]")
        ?.focus(),
    );
  }
  const cues = timelineCues(mix.tracks);
  function download() {
    const url = URL.createObjectURL(
      new Blob([subtitleFile(cues)], {
        type: "application/x-subrip;charset=utf-8",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "Pantools.srt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  return (
    <div ref={ref}>
      <div className="toolRow">
        <button className="action" onClick={add}>
          <Plus />
          Add line
        </button>
        <button
          disabled={!visible.length}
          onClick={() => patch({ hideCaptions: !t.hideCaptions })}
        >
          {t.hideCaptions ? "Show" : "Hide"}
        </button>
        <button disabled={!cues.length} onClick={download}>
          <Download />
          SRT
        </button>
      </div>
      <div className="toolRow">
        {(["Classic", "Outline", "Yellow"] as const).map((titleStyle) => (
          <button
            key={titleStyle}
            aria-pressed={(mix.titleStyle ?? "Classic") === titleStyle}
            onClick={() => change({ titleStyle })}
          >
            {titleStyle}
          </button>
        ))}
      </div>
      <label className="toolRow">
        Height
        <input
          type="range"
          min={20}
          max={96}
          value={Math.round(100 * (mix.titlePosition ?? 0.87))}
          onChange={(e) => change({ titlePosition: +e.target.value / 100 })}
        />
      </label>
      <p>
        Add a line at the playhead. Times are in project seconds. Style and
        height apply to all lines.
      </p>
      {visible.map((c, i) => {
        const start = Math.max(c.start, from),
          end = Math.min(c.end, to);
        return (
          <div className="cue" key={i}>
            <div className="toolRow">
              <button
                aria-label={"Seek to caption " + (i + 1)}
                onClick={() => clock.seek(time(start))}
              >
                ▶ {i + 1}
              </button>
              {(["start", "end"] as const).map((field) => (
                <input
                  key={field + ":" + c[field]}
                  aria-label={"Caption " + (i + 1) + " " + field + " seconds"}
                  type="number"
                  step=".01"
                  inputMode="decimal"
                  defaultValue={time(field === "start" ? start : end).toFixed(
                    2,
                  )}
                  onBlur={(e) => {
                    const n = sourceTime(t, e.target.valueAsNumber);
                    if (
                      n >= from - 0.005 * rate(t) &&
                      n <= to + 0.005 * rate(t) &&
                      (field === "start" ? n < end : n > start)
                    ) {
                      const at = Math.min(to, Math.max(from, n));
                      update(c, { ...c, [field]: at });
                      clock.seek(time(field === "start" ? at : start));
                    } else
                      e.target.value = time(
                        field === "start" ? start : end,
                      ).toFixed(2);
                  }}
                />
              ))}
              <button
                aria-label={"Delete caption " + (i + 1)}
                onClick={() => update(c)}
              >
                <Trash2 />
              </button>
            </div>
            <input
              type="text"
              aria-label={"Caption " + (i + 1) + " text"}
              placeholder="Caption text"
              value={c.text}
              onFocus={() => clock.seek(time(start))}
              onChange={(e) => update(c, { ...c, text: e.target.value })}
            />
          </div>
        );
      })}
    </div>
  );
}
