import { useState } from "react";
import {
  Captions,
  Palette,
  Gauge,
  Blend,
  Mic,
  AudioLines,
  ChevronLeft,
  Layers,
  ImagePlus,
  FlipHorizontal,
  FlipVertical,
  Trash2,
} from "lucide-react";
import { type Track, type Mix, endOf, lengthOf, clipId } from "./tracks";
import { Manual } from "./Manual";
import { Voice } from "./Voice";
import { rate } from "./effects";
import type { Transport } from "./Player";

export function Tools({
  mix,
  t,
  clock,
  patch,
  change,
  close,
  add,
}: {
  mix: Mix;
  t: Track;
  clock: Transport;
  patch: (p: Partial<Track>) => void;
  change: (p: Partial<Mix>, id?: number) => void;
  close: () => void;
  add: (files: File[], video: boolean, overlay?: boolean) => Promise<void>;
}) {
  const [page, go] = useState("");
  const [msg, report] = useState("");
  const { tracks } = mix;
  const previous = tracks
    .filter((c) => c.video && endOf(c) <= t.start + 0.001 && c !== t)
    .sort((a, b) => endOf(b) - endOf(a))[0];
  const duration = lengthOf(t);
  function edit(values: Partial<Track>) {
    clock.pause();
    patch(values);
  }
  function transition(seconds: number) {
    if (!previous) return;
    clock.pause();
    const span = Math.min(seconds, duration / 2, lengthOf(previous) / 2);
    const start = endOf(previous) - span;
    const next = tracks.map((c) =>
      c === previous
        ? { ...c, audioOut: span }
        : c === t
          ? { ...c, start, fadeIn: span, audioIn: span }
          : c.start >= endOf(t)
            ? { ...c, start: c.start + start - t.start }
            : c,
    );
    const layers = next.filter((c) => c.id !== t.id);
    layers.splice(
      layers.findIndex((c) => c.id === previous.id) + 1,
      0,
      next.find((c) => c.id === t.id)!,
    );
    change({ tracks: layers });
    clock.seek(start);
    close();
  }
  async function detach() {
    clock.pause();
    try {
      const { inputFor } = await import("./sound");
      const input = inputFor(t.file);
      try {
        if (!(await input.getPrimaryAudioTrack())) {
          report("This clip has no audio.");
          return;
        }
      } finally {
        input.dispose();
      }
      const audio = {
        ...t,
        id: clipId(),
        video: false,
        picture: false,
        audible: true,
        captions: [],
        width: 0,
        height: 0,
      };
      change(
        {
          tracks: [
            ...tracks.map((c) => (c === t ? { ...c, audible: false } : c)),
            audio,
          ],
        },
        audio.id,
      );
      close();
    } catch {
      report("Could not read the audio track.");
    }
  }
  function ripple() {
    clock.pause();
    const next = tracks
      .filter((c) => c !== t)
      .map((c) =>
        c.start >= endOf(t) ? { ...c, start: c.start - duration } : c,
      );
    change({ tracks: next }, next[0].id);
    clock.seek(t.start);
    close();
  }
  function slider(
    key:
      | "opacity"
      | "brightness"
      | "contrast"
      | "saturation"
      | "audioIn"
      | "audioOut"
      | "fadeIn"
      | "fadeOut",
    label: string,
    min: number,
    max: number,
    seconds = false,
  ) {
    const value = t[key] ?? (key === "opacity" ? 1 : 0);
    const shown = seconds ? Math.min(value, max) : Math.round(value * 100);
    return (
      <label className="toolRow">
        <span>{label}</span>
        <input
          aria-label={label}
          type="range"
          min={min}
          max={max}
          step={seconds ? 0.05 : 1}
          value={shown}
          style={
            {
              "--progress": ((shown - min) / (max - min)) * 100 + "%",
            } as React.CSSProperties
          }
          onChange={(e) =>
            edit({ [key]: +e.target.value / (seconds ? 1 : 100) })
          }
        />
        <output>{seconds ? shown.toFixed(2) + "s" : shown + "%"}</output>
      </label>
    );
  }
  const maxFade = Math.max(0.05, Math.min(5, duration / 2));
  const items = [
    ["Captions", Captions],
    ["Speed", Gauge],
    ["Fades", Blend],
    ["Adjust", Palette],
    ["Transition", Layers],
    ["Voiceover", Mic],
  ] as const;
  return (
    <div className="creator">
      <div className="creatorHead">
        {page && (
          <button
            aria-label="All tools"
            onClick={() => {
              go("");
              report("");
            }}
          >
            <ChevronLeft />
          </button>
        )}
        <strong>{page || "Tools"}</strong>
        <small>{t.file.name}</small>
        <button onClick={close}>Done</button>
      </div>
      <div className="creatorScroll" key={page}>
        {!page && (
          <div className="toolGrid">
            {items.map(([label, Icon]) =>
              !t.video && ["Adjust", "Transition"].includes(label) ? null : (
                <button
                  key={label}
                  onClick={() => {
                    clock.pause();
                    go(label);
                    report("");
                  }}
                >
                  <Icon />
                  {label}
                </button>
              ),
            )}
            <label>
              <ImagePlus />
              Add overlay
              <input
                aria-label="Add overlay"
                type="file"
                accept="image/*,video/*"
                onChange={(e) => {
                  if (e.target.files?.length)
                    void add([...e.target.files], true, true);
                }}
              />
            </label>
            {t.video && !t.still && (
              <button onClick={detach}>
                <AudioLines />
                Detach audio
              </button>
            )}
            {t.video && tracks.filter((c) => c.video).length > 1 && (
              <button onClick={ripple}>
                <Trash2 />
                Ripple delete
              </button>
            )}
          </div>
        )}
        {page === "Captions" && (
          <Manual {...{ t, mix, patch, change, clock }} />
        )}
        {page === "Voiceover" && <Voice {...{ clock, add }} />}
        {page === "Speed" && (
          <>
            <div className="toolRow">
              {[0.25, 0.5, 1, 1.5, 2, 4].map((speed) => (
                <button
                  key={speed}
                  aria-pressed={rate(t) === speed}
                  onClick={() => {
                    edit({ speed });
                    clock.seek(t.start);
                  }}
                >
                  {speed}×
                </button>
              ))}
            </div>
            <label className="toolRow">
              Speed
              <input
                aria-label="Clip speed"
                type="range"
                min={0.25}
                max={4}
                step={0.05}
                value={rate(t)}
                onChange={(e) => {
                  edit({ speed: +e.target.value });
                  clock.seek(t.start);
                }}
              />
              <output>{rate(t).toFixed(2)}×</output>
            </label>
            <p>
              Duration {duration.toFixed(2)}s. Speed changes audio pitch. Other
              clips stay in place.
            </p>
          </>
        )}
        {page === "Fades" && (
          <>
            {t.video && (
              <>
                {slider("fadeIn", "Video in", 0, maxFade, true)}
                {slider("fadeOut", "Video out", 0, maxFade, true)}
              </>
            )}
            {!t.still && (
              <>
                {slider("audioIn", "Audio in", 0, maxFade, true)}
                {slider("audioOut", "Audio out", 0, maxFade, true)}
              </>
            )}
            <div className="toolRow">
              <button
                onClick={() =>
                  edit({ fadeIn: 0, fadeOut: 0, audioIn: 0, audioOut: 0 })
                }
              >
                Reset fades
              </button>
            </div>
          </>
        )}
        {page === "Adjust" && (
          <>
            <div className="toolRow">
              <button
                aria-pressed={!!t.flip}
                onClick={() => edit({ flip: !t.flip })}
              >
                <FlipHorizontal />
                Mirror
              </button>
              <button
                aria-pressed={!!t.flipY}
                onClick={() => edit({ flipY: !t.flipY })}
              >
                <FlipVertical />
                Flip
              </button>
              <button
                onClick={() =>
                  edit({
                    opacity: 1,
                    flip: false,
                    flipY: false,
                    contrast: 0,
                    brightness: 0,
                    saturation: 0,
                  })
                }
              >
                Reset
              </button>
            </div>
            {slider("opacity", "Opacity", 0, 100)}
            {slider("brightness", "Brightness", -75, 75)}
            {slider("contrast", "Contrast", -75, 75)}
            {slider("saturation", "Saturation", -100, 100)}
            <div className="toolRow">
              <button
                onClick={() =>
                  edit({ contrast: 0.15, brightness: 0.06, saturation: 0.35 })
                }
              >
                Vivid
              </button>
              <button
                onClick={() =>
                  edit({ contrast: 0.2, brightness: 0, saturation: -1 })
                }
              >
                Mono
              </button>
              <button
                onClick={() =>
                  edit({ contrast: -0.2, brightness: 0.1, saturation: -0.15 })
                }
              >
                Soft
              </button>
            </div>
          </>
        )}
        {page === "Transition" &&
          (previous ? (
            <>
              <p>
                Crossfade from {previous.file.name}. This closes the gap and
                shifts following clips by the same amount. The fade is limited
                to half the shorter clip.
              </p>
              <div className="toolRow">
                {[0.25, 0.5, 1, 2].map((n) => (
                  <button key={n} onClick={() => transition(n)}>
                    {n}s
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p>
              Select a video or photo that follows another clip to add a
              crossfade.
            </p>
          ))}
        {msg && <p role="status">{msg}</p>}
      </div>
    </div>
  );
}
