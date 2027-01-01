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
  baseVideo,
  endOf,
  importTracks,
  lengthOf,
  projectLength,
  type Mix,
  type Track,
} from "./tracks";
import { filmstrip, formatTimeWithMs as stamp } from "./osivibe";
import { Player, type Transport } from "./Player";

const thumbnails = new WeakMap<File, string[]>();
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
    let close: (() => void) | undefined;
    const timer = setTimeout(() => {
      close = filmstrip(file, (frames) => {
        if (frames.length === 8) {
          thumbnails.set(file, frames);
          set(frames);
        }
      });
    }, 250);
    return () => {
      clearTimeout(timer);
      close?.();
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
  const extent = Math.max(...tracks.map(endOf));
  const transport = useRef<Transport>({
    time: 0,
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
  const isFirst = t === baseVideo(tracks);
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
    transport.current.seek(c.start);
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
    change({ tracks: next });
    focus(next[0]);
  }
  return (
    <div className="studio">
      <Player tracks={tracks} transport={transport} onPlaying={setPlaying} />
      <div className="trackPanel" ref={panel} inert={adding}>
        {(warning || error) && <p role="alert">{warning || error}</p>}
        <div className="lanes">
          {tracks.map((c, i) => (
            <button
              key={c.id}
              aria-pressed={t === c}
              className={c.video ? "lane" : "lane sound"}
              onClick={() => focus(c)}
            >
              {c.video ? <Film /> : <Music2 />}
              <span className="laneBody">
                <span
                  className="strip"
                  style={{
                    left: (c.start / extent) * 100 + "%",
                    width: (lengthOf(c) / extent) * 100 + "%",
                  }}
                />
                <span className="clipTitle">
                  {i + 1} · {c.file.name}
                </span>
              </span>
              {!c.audible && <VolumeX />}
              {c.video && !c.picture && <EyeOff />}
              <span>{stamp(c.start)}</span>
            </button>
          ))}
        </div>
        <div className="inspector" key={t.id}>
          <div className="trackTitle">
            <strong>{t.file.name}</strong>
            <button
              aria-label="Remove track"
              disabled={adding}
              onClick={remove}
            >
              <Trash2 />
            </button>
          </div>
          <div className="timing">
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
          <div className="trimLabels">
            <span>Trim</span>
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
              {t.video && <Frames file={t.file} paused={playing || dragging} />}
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
          {t.video && (
            <div className="layerTools">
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
                    aria-pressed={t.inset}
                    onClick={() => patch({ inset: !t.inset })}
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
          <div className="audioTools">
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
              value={t.gain}
              onChange={(e) => patch({ gain: +e.target.value })}
            />
            <span>{Math.round(t.gain * 100)}%</span>
          </div>
          <small>
            {t.video
              ? (isFirst ? "This clip sets the project aspect ratio. " : "") +
                "Later layers appear in front."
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
