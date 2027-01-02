import { timelineCues, lineAt, paint } from "./captions";
import { sourceTime, opacity, colorFilter, rate } from "./effects";
import type { SnapLine } from "./opencut/preview";
import { type Box } from "./placement";
import { useCanvasGestures } from "./gestures";
import { Mixer } from "./sound";
import type { Mix } from "./tracks";
import { dimensions } from "./opencut/canvas";
import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Play, Pause, SkipBack, LoaderCircle } from "lucide-react";
import { endOf, projectLength, type Track } from "./tracks";
import { formatTimeWithMs as stamp } from "./osivibe";

export type Transport = {
  seek: (at: number) => void;
  pause: () => void;
  time: number;
  meters: Map<number, HTMLElement>;
  cursor?: HTMLSpanElement | null;
};
type Channel = { el: HTMLVideoElement | HTMLImageElement; active: boolean };
const Clip = memo(function Clip({
  track,
  channels,
  selected,
}: {
  selected: boolean;
  track: Track;
  channels: Map<number, Channel>;
}) {
  const ref = useRef<HTMLVideoElement | HTMLImageElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!,
      url = URL.createObjectURL(track.file);
    el.src = url;
    const channel: Channel = { el, active: false };
    channels.set(track.id, channel);
    return () => {
      if (el instanceof HTMLVideoElement) el.pause();

      channels.delete(track.id);
      el.removeAttribute("src");
      if (el instanceof HTMLVideoElement) el.load();
      URL.revokeObjectURL(url);
    };
  }, [track.file, track.id, channels]);
  const focus = (track.focus ?? 0.5) * 100 + "%";
  const mediaStyle: React.CSSProperties = {
    objectFit: track.fill ? "cover" : "contain",
    objectPosition: track.fill ? focus + " " + focus : "center",
    background: track.still ? "transparent" : "black",
    filter: colorFilter(track),
    transform:
      "scale(" + (track.flip ? -1 : 1) + "," + (track.flipY ? -1 : 1) + ")",
  };
  return (
    <div
      data-clip={track.id}
      className="picture"
      style={{
        left: track.box.x * 100 + "%",
        top: track.box.y * 100 + "%",
        width: track.box.scale * 100 + "%",
        height: track.box.scale * 100 + "%",
      }}
    >
      {track.still ? (
        <img
          alt=""
          ref={(el) => {
            ref.current = el;
          }}
          style={mediaStyle}
        />
      ) : (
        <video
          muted
          playsInline
          preload="metadata"
          ref={(el) => {
            ref.current = el;
          }}
          style={mediaStyle}
        />
      )}
      {selected && (
        <div className="boundingBox">
          {["nw", "ne", "sw", "se"].map((corner) => (
            <span key={corner} data-corner={corner} />
          ))}
        </div>
      )}
    </div>
  );
});

// Keep the playback clock and media synchronization outside React renders.
export function Player({
  tracks,
  mix,
  safe,
  actions,
  transport,
  onPlaying,
  snapping,
  selected,
  select,
  place,
}: {
  selected: number;
  mix: Mix;
  safe: boolean;
  actions: React.ReactNode;
  snapping: boolean;
  select: (id: number) => void;
  place: (id: number, box: Box) => void;
  tracks: Track[];
  transport: RefObject<Transport>;
  onPlaying: (v: boolean) => void;
}) {
  const channels = useRef(new Map<number, Channel>()).current;
  const mixer = useRef<Mixer | null>(null);
  const seek = useRef<HTMLInputElement>(null),
    time = useRef<HTMLOutputElement>(null);
  const clock = useRef({
    playing: false,
    run: 0,
    frame: 0,
    last: 0,
    pending: false,
    lastSeek: 0,
  }).current;
  const [playing, setPlaying] = useState(false);
  const [error, warn] = useState("");
  const [loading, prepare] = useState(false);
  const latest = useRef(tracks);
  const overlay = useRef<HTMLCanvasElement>(null);
  const captions = useRef({ mix, cues: timelineCues(tracks), line: "" });

  const base = dimensions(mix);
  const duration = projectLength(tracks);
  function pause() {
    cancelAnimationFrame(clock.frame);
    clock.pending = false;
    for (const c of channels.values()) {
      if (c.el instanceof HTMLVideoElement) c.el.pause();
      c.active = false;
    }
    clock.run++;
    mixer.current?.stop();
    for (const meter of transport.current.meters.values())
      meter.style.transform = "scaleX(0)";
    prepare(false);
    clock.playing = false;
    setPlaying(false);
    onPlaying(false);
  }
  function update(at: number, force = false) {
    const list = latest.current;
    const total = projectLength(list);
    const position = (transport.current.time = Math.max(
      0,
      Math.min(at, total),
    ));
    seek.current!.value = String(position);
    transport.current.cursor?.style.setProperty(
      "left",
      (position / total) * 100 + "%",
    );
    if (clock.playing) {
      const timeline =
        transport.current.cursor?.closest<HTMLElement>(".cutScroll");
      if (timeline && timeline.scrollWidth > timeline.clientWidth) {
        const x = ((timeline.scrollWidth - 58) * position) / total;
        if (
          x < timeline.scrollLeft ||
          x > timeline.scrollLeft + timeline.clientWidth - 60
        )
          timeline.scrollLeft = Math.max(0, x - 15);
      }
    }
    seek.current!.style.setProperty(
      "--progress",
      (position / total) * 100 + "%",
    );
    time.current!.textContent = stamp(position);
    const activeAt = Math.min(position, total - 0.001);
    if (overlay.current) {
      const state = captions.current;
      const line = lineAt(state.cues, activeAt);
      if (state.line !== line) {
        const ctx = overlay.current.getContext("2d")!;
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        paint(ctx, lineAt(state.cues, activeAt), state.mix);
        state.line = line;
      }
    }
    // Audio runs independently, so fully covered pictures can stay paused.
    let covered = false;
    for (let i = list.length - 1; i >= 0; i--) {
      const t = list[i],
        c = channels.get(t.id);
      if (!c) continue;
      const inRange = activeAt >= t.start && activeAt < endOf(t);
      const show = inRange && t.picture && !covered;
      if (
        show &&
        !t.still &&
        opacity(t, activeAt) === 1 &&
        t.box.x <= 0 &&
        t.box.y <= 0 &&
        t.box.x + t.box.scale >= 1 &&
        t.box.y + t.box.scale >= 1
      )
        covered = true;
      const el = c.el;
      if (show) el.style.opacity = String(opacity(t, activeAt));
      if (el.hidden === show) el.hidden = !show;
      if (el instanceof HTMLImageElement) continue;
      if (!show) {
        if (c.active) el.pause();
        c.active = false;
        continue;
      }
      const local = sourceTime(t, activeAt);
      if (el.playbackRate !== rate(t)) el.playbackRate = rate(t);
      if (
        (!c.active ||
          (!force &&
            !el.seeking &&
            el.readyState >= 3 &&
            Math.abs(el.currentTime - local) > 0.28)) &&
        Math.abs(el.currentTime - local) > 0.005
      )
        el.currentTime = local;
      if (clock.playing && !c.active) {
        c.active = true;
        el.play().catch((e) => {
          if (e.name !== "AbortError") {
            pause();
            warn("Unable to play this clip. Try playing again.");
          }
        });
      }
    }
  }
  function jump(at: number) {
    if (clock.playing || loading) pause();
    transport.current.time = at;
    cancelAnimationFrame(clock.frame);
    clock.pending = true;
    const flush = (now: number) => {
      if (now - clock.lastSeek < 60) {
        clock.frame = requestAnimationFrame(flush);
        return;
      }
      clock.pending = false;
      clock.lastSeek = now;
      update(at, true);
    };
    clock.frame = requestAnimationFrame(flush);
  }
  function step(now: number) {
    if (!clock.playing) return;
    if (now - clock.last >= 32) {
      const at = Math.max(
        0,
        mixer.current!.ctx.currentTime - mixer.current!.origin,
      );
      for (const [id, meter] of transport.current.meters) {
        meter.style.transform = "scaleX(" + mixer.current!.level(id) + ")";
      }
      clock.last = now;
      update(at);
      if (at >= projectLength(latest.current)) {
        pause();
        return;
      }
    }
    clock.frame = requestAnimationFrame(step);
  }
  async function toggle() {
    if (playing || loading) return pause();
    cancelAnimationFrame(clock.frame);
    clock.pending = false;
    const id = ++clock.run;
    warn("");
    prepare(true);
    onPlaying(true);
    const at =
      transport.current.time >= duration - 0.01 ? 0 : transport.current.time;
    try {
      const audio = (mixer.current ??= new Mixer(new AudioContext()));
      const ok = await audio.start(tracks, at, duration, (name) =>
        warn("Can't preview audio from " + name),
      );
      if (!ok || id !== clock.run) return;
      audio.levels(latest.current);
      prepare(false);
      clock.playing = true;
      setPlaying(true);
      update(at, true);
      clock.frame = requestAnimationFrame(step);
    } catch {
      if (id === clock.run) {
        pause();
        warn("Audio couldn't start. Tap play to retry.");
      }
    }
  }
  useLayoutEffect(() => {
    latest.current = tracks;
    captions.current = { mix, cues: timelineCues(tracks), line: " " };
    transport.current.seek = jump;
    transport.current.pause = pause;
    mixer.current?.levels(tracks);
    if (!clock.pending) update(transport.current.time, true);
  }, [tracks, mix.titleStyle, mix.titlePosition, base.width, base.height]);
  useEffect(() => {
    const stop = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("visibilitychange", stop);
    return () => {
      document.removeEventListener("visibilitychange", stop);
      cancelAnimationFrame(clock.frame);
      clock.run++;
      mixer.current?.stop();
      for (const meter of transport.current.meters.values())
        meter.style.transform = "scaleX(0)";
      void mixer.current?.ctx.close();
    };
  }, []);
  const [lines, guides] = useState<SnapLine[]>([]);
  const gestures = useCanvasGestures(
    tracks,
    select,
    place,
    playing || loading,
    pause,
    snapping,
    guides,
  );
  return (
    <div className="viewer">
      <div
        className="screen"
        onClick={(e) => {
          if (e.target === e.currentTarget) void toggle();
        }}
      >
        <div
          className="canvas"
          {...gestures}
          style={{
            aspectRatio: base.width / base.height,
            width: "min(100cqw," + (base.width / base.height) * 100 + "cqh)",
            height: "auto",
          }}
        >
          {tracks
            .filter((t) => t.video)
            .map((t) => (
              <Clip
                key={t.id}
                track={t}
                channels={channels}
                selected={t.id === selected && !playing && !loading}
              />
            ))}
          {tracks.some((t) => t.captions?.length) && (
            <canvas
              className="manualText"
              ref={overlay}
              width={Math.round(
                (960 * base.width) / Math.max(base.width, base.height),
              )}
              height={Math.round(
                (960 * base.height) / Math.max(base.width, base.height),
              )}
            />
          )}
          {safe && <div aria-hidden="true" className="safeZone" />}
          {lines.map(({ type, position }) => (
            <i
              key={type}
              className={"guide " + type}
              style={{
                [type === "vertical" ? "left" : "top"]:
                  (position + 0.5) * 100 + "%",
              }}
            />
          ))}
        </div>
      </div>
      <div className="playback">
        <button aria-label="Restart" onClick={() => jump(0)}>
          <SkipBack />
        </button>
        <button
          aria-label={playing || loading ? "Pause" : "Play"}
          onClick={toggle}
        >
          {loading ? (
            <LoaderCircle className="spin" />
          ) : playing ? (
            <Pause fill="currentColor" />
          ) : (
            <Play fill="currentColor" />
          )}
        </button>
        <input
          type="range"
          min={0}
          max={duration}
          step=".01"
          defaultValue="0"
          ref={seek}
          aria-label="Seek"
          onChange={(e) => jump(+e.target.value)}
        />
        <output ref={time} /> / {stamp(duration)}
        {actions}
      </div>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
