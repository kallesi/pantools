import { full, inset, isInset, resize } from "./placement";
import { useLaneGestures } from "./gestures";
import { memo, useEffect, useRef, useState } from "react";
import * as Slider from "@radix-ui/react-slider";
import {
  ChevronLeft,
  Film,
  Music2,
  Volume2,
  VolumeX,
  Eye,
  EyeOff,
  Trash2,
  ArrowUpFromLine,
  PictureInPicture2,
  Upload,
} from "lucide-react";
import {
  endOf,
  importTracks,
  lengthOf,
  projectLength,
  type Mix,
  type Track,
} from "./tracks";
import { filmstrip, formatTimeWithMs as stamp } from "./osivibe";
import { Waveform } from "./Waveform";
import { Player, type Transport } from "./Player";

const thumbnails = new WeakMap<File, string[]>();
const cleaners = new WeakMap<File, () => void>();
const subscriptions = new WeakMap<File, Set<(images: string[]) => void>>();
const Frames = memo(function Frames({
  file,
  paused,
}: {
  file: File;
  paused: boolean;
}) {
  const [images, set] = useState(thumbnails.get(file) ?? []);
  useEffect(() => {
    if (paused || thumbnails.has(file)) return;
    const listeners =
      subscriptions.get(file) ?? new Set<(images: string[]) => void>();
    subscriptions.set(file, listeners);
    listeners.add(set);
    const timer = setTimeout(() => {
      if (thumbnails.has(file)) {
        set(thumbnails.get(file)!);
        return;
      }
      if (listeners.values().next().value !== set) return;
      const close = filmstrip(file, (frames) => {
        if (frames.length === 8) thumbnails.set(file, frames);
        if (frames.length === 1 || frames.length === 8)
          for (const listener of listeners) listener(frames);
      });
      cleaners.set(file, close);
    }, 180);
    return () => {
      clearTimeout(timer);
      listeners.delete(set);
      if (!listeners.size) {
        cleaners.get(file)?.();
        cleaners.delete(file);
      }
    };
  }, [file, paused]);
  return (
    <div className="frames">
      {images.map((src, i) => (
        <img key={i} src={src} alt="" />
      ))}
    </div>
  );
});

export function Editor({
  mix,
  change,
  back,
  run,
  error,
}: {
  mix: Mix;
  change: (patch: Partial<Mix>) => void;
  back: () => void;
  run: () => void;
  error: string;
}) {
  const { tracks } = mix;
  const [selected, select] = useState(tracks[0].id);
  const t = tracks.find((t) => t.id === selected) ?? tracks[0];
  const duration = projectLength(tracks);
  const [frozen, freeze] = useState<number>();
  const extent = frozen ?? duration;
  const [tool, setTool] = useState("Trim");
  const transport = useRef<Transport>({
    time: 0,
    meters: new Map(),
    seek: () => {},
    pause: () => {},
  });
  const [playing, setPlaying] = useState(false);
  const [adding, busy] = useState(false);
  const [warning, warn] = useState("");
  const [dragging, drag] = useState(false);
  const [draft, setDraft] = useState<number[]>();
  const lastTrim = useRef(0);
  function scrub(values: number[]) {
    // Keep the handles responsive without seeking the video decoder on every touch.
    setDraft(values);
    const now = performance.now();
    if (!dragging || now - lastTrim.current >= 95) {
      trim(values);
      lastTrim.current = now;
    }
  }
  function commitTrim(values: number[]) {
    setDraft(undefined);
    trim(values);
  }
  const panel = useRef<HTMLDivElement>(null);
  const videos = tracks.filter((c) => c.video);

  const soundLabel = t.video ? "Original audio" : "Added sound";
  const [start, end] = draft ?? t.trim;
  function patch(values: Partial<Track>) {
    if (warning) warn("");
    change({ tracks: tracks.map((c) => (c === t ? { ...c, ...values } : c)) });
  }
  function focus(c: Track) {
    warn("");
    setDraft(undefined);
    select(c.id);
    setTool(c.video ? "Trim" : "Audio");
    if (!playing) transport.current.seek(c.start);
  }
  function trim(values: number[]) {
    const fromStart = values[0] !== t.trim[0] || values[1] === t.trim[1];
    patch({ trim: values });
    transport.current.seek(
      t.start + (fromStart ? 0 : Math.max(0, values[1] - values[0] - 0.05)),
    );
  }
  function move(at: number) {
    const start = Math.min(86400, Math.max(0, Math.round(at * 100) / 100));
    patch({ start });
    transport.current.seek(start);
  }
  async function add(files: File[], video: boolean) {
    if (!files.length) return;
    transport.current.pause();
    busy(true);
    warn("");
    try {
      const at = video
        ? duration
        : transport.current.time >= duration
          ? 0
          : transport.current.time;
      const next = await importTracks(files, video, at);
      change({ tracks: [...tracks, ...next] });
      focus(next[0]);
      panel.current?.scrollTo(0, 0);
    } catch {
      warn("Could not read the selected files. Try MOV, MP4, M4A, MP3 or WAV.");
    } finally {
      busy(false);
    }
  }
  function remove() {
    const next = tracks.filter((c) => c !== t);
    if (!next.some((c) => c.video)) {
      if (!confirm("Remove the last video and close this project?")) return;
      change({ tracks: [] });
      back();
      return;
    }
    transport.current.pause();
    change({ tracks: next });
    focus(next[0]);
  }
  const gestures = useLaneGestures(
    duration,
    (c) => {
      transport.current.pause();
      setDraft(undefined);
      select(c.id);
      setTool("Trim");
      freeze(duration);
      drag(true);
    },
    (c, patch, at) => {
      change({
        tracks: tracks.map((item) =>
          item.id === c.id ? { ...item, ...patch } : item,
        ),
      });
      transport.current.seek(at);
    },
    () => {
      freeze(undefined);
      drag(false);
    },
  );
  return (
    <div className="studio">
      <Player
        selected={t.id}
        select={(id) => {
          select(id);
          setTool("Layer");
          setDraft(undefined);
        }}
        place={(id, box) =>
          change({
            tracks: tracks.map((item) =>
              item.id === id ? { ...item, box } : item,
            ),
          })
        }
        tracks={tracks}
        transport={transport}
        onPlaying={setPlaying}
      />
      <div className="trackPanel" ref={panel} inert={adding}>
        {(warning || error) && <p role="alert">{warning || error}</p>}
        <div className="lanes">
          <div className="ruler">
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <span key={f}>
                {stamp(extent * f).slice(0, extent < 4 ? 7 : 5)}
              </span>
            ))}
          </div>
          <div className="needle">
            <span
              ref={(el) => {
                transport.current.cursor = el;
              }}
            />
          </div>
          {tracks.map((c, i) => (
            <div className={"layer " + (c.video ? "" : "sound")} key={c.id}>
              <button
                className="mute"
                aria-label={(c.audible ? "Mute " : "Unmute ") + c.file.name}
                onClick={() =>
                  change({
                    tracks: tracks.map((item) =>
                      item === c ? { ...item, audible: !item.audible } : item,
                    ),
                  })
                }
              >
                {c.audible ? <Volume2 /> : <VolumeX />}
                <span className="meter" aria-hidden="true">
                  <i
                    ref={(el) => {
                      if (el) transport.current.meters.set(c.id, el);
                      else transport.current.meters.delete(c.id);
                    }}
                  />
                </span>
              </button>
              <button
                aria-pressed={t === c}
                aria-label={"Select " + c.file.name}
                className="lane"
                onPointerDown={(e) => gestures.down(e, c)}
                onPointerMove={gestures.move}
                onPointerUp={gestures.up}
                onPointerCancel={gestures.up}
                onLostPointerCapture={gestures.up}
                onClick={(e) => {
                  if (!e.detail || !gestures.suppress.current) focus(c);
                }}
              >
                <span
                  className="strip"
                  style={{
                    left: Math.min(98, (c.start / extent) * 100) + "%",
                    width:
                      Math.max(
                        2,
                        (Math.min(lengthOf(c), extent - c.start) / extent) *
                          100,
                      ) + "%",
                  }}
                >
                  {c === t && (
                    <>
                      <i data-edge="left" />
                      <i data-edge="right" />
                    </>
                  )}
                  {!c.video && <Waveform track={c} />}
                  {c.video && c === videos[0] && (
                    <Frames file={c.file} paused={playing || dragging} />
                  )}
                  <span className="clipTitle">
                    {c.video ? c.picture ? <Film /> : <EyeOff /> : <Music2 />}
                    {c.file.name}
                  </span>
                </span>
              </button>
            </div>
          ))}
        </div>
        <div className="inspector" key={t.id}>
          <div className="trackTitle">
            <strong>{t.file.name}</strong>
            <small>{lengthOf(t).toFixed(2)}s</small>
            <button
              aria-label="Remove track"
              disabled={adding}
              onClick={remove}
            >
              <Trash2 />
            </button>
          </div>
          <div className="toolswitch">
            {(t.video
              ? ["Trim", "Audio", "Position", "Layer"]
              : ["Trim", "Audio", "Position"]
            ).map((x) => (
              <button
                key={x}
                aria-pressed={tool === x}
                onClick={() => setTool(x)}
              >
                {x}
              </button>
            ))}
          </div>
          <div className="timing" hidden={tool !== "Position"}>
            <label>
              Start (s)
              <input
                type="number"
                aria-label="Start time"
                inputMode="decimal"
                min="0"
                max="86400"
                step=".01"
                value={Number(t.start.toFixed(2))}
                onChange={(e) => move(+e.target.value)}
              />
            </label>
            <button onClick={() => move(transport.current.time)}>
              At playhead
            </button>
            <button
              onClick={() =>
                move(
                  t.video
                    ? Math.max(0, ...videos.filter((v) => v !== t).map(endOf))
                    : 0,
                )
              }
            >
              {t.video ? "At end" : "At start"}
            </button>
          </div>
          <div hidden={tool !== "Trim"}>
            <div className="trimLabels">
              <span>Source range</span>
              <span>
                {stamp(start)} – {stamp(end)}
              </span>
            </div>
            <Slider.Root
              className="slider"
              value={draft ?? t.trim}
              max={t.duration}
              step={0.01}
              minStepsBetweenThumbs={1}
              onPointerDown={() => {
                transport.current.pause();
                drag(true);
              }}
              onPointerUp={() => drag(false)}
              onPointerCancel={() => {
                drag(false);
                setDraft(undefined);
              }}
              onValueChange={scrub}
              onValueCommit={commitTrim}
            >
              <Slider.Track className="rail">
                {t.video ? (
                  <Frames file={t.file} paused={playing || dragging} />
                ) : (
                  <Waveform track={t} full />
                )}
                <Slider.Range className="fill" />
              </Slider.Track>
              <Slider.Thumb aria-label="Trim start" />
              <Slider.Thumb aria-label="Trim end" />
            </Slider.Root>
            <div className="edits">
              <button
                onClick={() => {
                  const local = start + transport.current.time - t.start;
                  if (local >= 0 && local < end - 0.01) trim([local, end]);
                  else warn("Seek inside this clip to set the start.");
                }}
              >
                Set start
              </button>
              <button onClick={() => trim([0, t.duration])}>Reset trim</button>
              <button
                onClick={() => {
                  const local = start + transport.current.time - t.start;
                  if (local > start + 0.01 && local <= t.duration)
                    trim([start, local]);
                  else warn("Seek inside this clip to set the end.");
                }}
              >
                Set end
              </button>
            </div>
          </div>
          {t.video && (
            <div className="layerTools" hidden={tool !== "Layer"}>
              <button
                aria-label="Video"
                aria-pressed={t.picture}
                onClick={() => patch({ picture: !t.picture })}
              >
                {t.picture ? <Eye /> : <EyeOff />}Video
              </button>
              {videos.length > 1 && (
                <>
                  <button
                    aria-pressed={isInset(t.box)}
                    onClick={() =>
                      patch({ box: isInset(t.box) ? full : inset })
                    }
                  >
                    <PictureInPicture2 />
                    Inset
                  </button>
                  <button
                    disabled={videos.at(-1) === t}
                    onClick={() =>
                      change({ tracks: [...tracks.filter((c) => c !== t), t] })
                    }
                  >
                    <ArrowUpFromLine />
                    To front
                  </button>
                </>
              )}
            </div>
          )}
          {t.video && tool === "Layer" && (
            <div className="zoom">
              <label>
                Scale <output>{Math.round(t.box.scale * 100)}%</output>
              </label>
              <input
                type="range"
                min={10}
                max={300}
                step={1}
                aria-label="Video scale"
                value={Math.round(100 * t.box.scale)}
                style={
                  {
                    "--progress": ((t.box.scale - 0.1) / 2.9) * 100 + "%",
                  } as React.CSSProperties
                }
                onChange={(e) =>
                  patch({ box: resize(t.box, +e.target.value / 100) })
                }
              />
              <button onClick={() => patch({ box: full })}>Reset</button>
            </div>
          )}
          <div className="audioTools" hidden={tool !== "Audio"}>
            <button
              aria-label={soundLabel}
              aria-pressed={t.audible}
              onClick={() => patch({ audible: !t.audible })}
            >
              {t.audible ? <Volume2 /> : <VolumeX />}
              {soundLabel}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step=".01"
              aria-label={soundLabel + " volume"}
              disabled={!t.audible}
              style={
                { "--progress": t.gain * 100 + "%" } as React.CSSProperties
              }
              value={t.gain}
              onChange={(e) => patch({ gain: +e.target.value })}
            />
            <span>{Math.round(t.gain * 100)}%</span>
          </div>
          <small hidden={tool !== "Position" && tool !== "Layer"}>
            {t.video
              ? tool === "Layer"
                ? "Drag the picture to move it. Pinch or pull a corner to resize."
                : "Drag a clip along the timeline to change its start."
              : "Audio ends with the last video."}
          </small>
        </div>
        <div className="sizeOptions">
          Export size
          {["720p", "1080p", "Original"].map((size) => (
            <button
              key={size}
              aria-pressed={mix.size === size}
              onClick={() => change({ size })}
            >
              {size}
            </button>
          ))}
        </div>
      </div>
      <div className="dock">
        <button disabled={adding} onClick={back}>
          <ChevronLeft />
          Back
        </button>
        {[true, false].map((video) => (
          <label
            key={String(video)}
            className="add"
            onClick={() => transport.current.pause()}
          >
            {video ? <Film /> : <Music2 />}
            {video ? "Add video" : "Add sound"}
            <input
              aria-label={video ? "Add video" : "Add sound"}
              type="file"
              multiple
              disabled={adding}
              accept={video ? "video/*" : "audio/*,video/*"}
              onChange={(e) => {
                void add(Array.from(e.target.files ?? []), video);
                e.target.value = "";
              }}
            />
          </label>
        ))}
        <button
          className="export"
          disabled={adding}
          aria-label="Export MP4"
          onClick={() => {
            transport.current.pause();
            run();
          }}
        >
          <Upload />
          {adding ? "Loading…" : "Export MP4"}
        </button>
      </div>
    </div>
  );
}
