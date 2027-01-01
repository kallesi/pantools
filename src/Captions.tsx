import { useEffect, useRef, useState } from "react";
import { Captions as CC, Download, Trash2, Plus } from "lucide-react";
import { timelineCues, subtitleFile } from "./captions";
import { recognize } from "./speech";
import type { Cue, Track } from "./tracks";
import type { Transport } from "./Player";

export function Captions({
  track: t,
  tracks,
  patch,
  clock,
  close,
  busy,
}: {
  track: Track;
  tracks: Track[];
  patch: (p: Partial<Track>) => void;
  clock: Transport;
  close: () => void;
  busy: (v: boolean) => void;
}) {
  const [language, choose] = useState(
    navigator.language.startsWith("zh") ? "zh" : "en",
  );
  const [status, show] = useState("");
  const [error, warn] = useState("");
  const job = useRef<AbortController | null>(null);
  const latest = useRef(patch);
  latest.current = patch;
  useEffect(
    () => () => {
      job.current?.abort();
      busy(false);
    },
    [busy],
  );
  const [from, to] = t.trim;
  const source = t.captions ?? [];
  const visible = source.filter((c) => c.start < to && c.end > from);
  const time = (n: number) => t.start + n - from;
  function update(c: Cue, next?: Cue) {
    const captions = source.flatMap((x) =>
      x === c ? (next ? [next] : []) : [x],
    );
    patch({ captions });
  }
  function add() {
    const start = Math.min(
      to - 0.01,
      Math.max(from, clock.time - t.start + from),
    );
    patch({
      hideCaptions: false,
      captions: [...source, { start, end: Math.min(to, start + 2), text: "" }],
    });
    clock.seek(time(start));
  }
  async function generate() {
    if (
      visible.length &&
      !confirm("Replace captions in this clip? You can undo this edit.")
    )
      return;
    clock.pause();
    const controller = new AbortController();
    job.current = controller;
    busy(true);
    warn("");
    show("Reading audio…");
    try {
      const cues = await recognize(t, language, controller.signal, show);
      if (!cues.length)
        warn("No speech detected. Try choosing the spoken language.");
      else latest.current({ captions: cues, hideCaptions: false });
    } catch (e) {
      if (!controller.signal.aborted) {
        console.error(e);
        warn(
          e instanceof Error && /silent|No sound/.test(e.message)
            ? e.message
            : "Could not transcribe. Check your connection or try a shorter clip.",
        );
      }
    } finally {
      if (job.current === controller) {
        job.current = null;
        busy(false);
        show("");
      }
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([subtitleFile(timelineCues(tracks))], {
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
    <div className="captions">
      <div className="ccHead">
        <CC />
        Captions <small>{t.file.name}</small>
        <button disabled={!!status} onClick={close}>
          Done
        </button>
      </div>
      <div className="ccScroll">
        <div className="ccRow">
          {status ? (
            <>
              <span role="status">{status}</span>
              <button onClick={() => job.current?.abort()}>Cancel</button>
            </>
          ) : (
            <>
              <select
                aria-label="Spoken language"
                value={language}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="en">English</option>
                <option value="zh">中文 · Chinese</option>
              </select>
              <button className="generate" onClick={generate}>
                Generate captions
              </button>
            </>
          )}
        </div>
        <p>
          {error ||
            "Whisper runs on this device. The first use downloads the model and engine (about 65 MB)."}
        </p>
        <div className="ccRow">
          <button disabled={!!status} onClick={add}>
            <Plus />
            Add line
          </button>
          <button
            disabled={!visible.length || !!status}
            aria-pressed={!t.hideCaptions}
            onClick={() => patch({ hideCaptions: !t.hideCaptions })}
          >
            {t.hideCaptions ? "Show" : "Hide"}
          </button>
          <button disabled={!timelineCues(tracks).length} onClick={download}>
            <Download />
            SRT
          </button>
        </div>
        {!!visible.length && <p>Start and end times in seconds</p>}
        {visible.map((c, i) => {
          const start = Math.max(c.start, from),
            end = Math.min(c.end, to);
          return (
            <div className="ccCue" key={i}>
              <div className="ccRow">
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
                    disabled={!!status}
                    defaultValue={time(field === "start" ? start : end).toFixed(
                      2,
                    )}
                    onBlur={(e) => {
                      const n = e.target.valueAsNumber - t.start + from;
                      if (
                        n >= from - 0.005 &&
                        n <= to + 0.005 &&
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
                  disabled={!!status}
                  aria-label={"Delete caption " + (i + 1)}
                  onClick={() => update(c)}
                >
                  <Trash2 />
                </button>
              </div>
              <input
                aria-label={"Caption " + (i + 1) + " text"}
                placeholder="Caption text"
                disabled={!!status}
                value={c.text}
                onFocus={() => clock.seek(time(start))}
                onChange={(e) => update(c, { ...c, text: e.target.value })}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
