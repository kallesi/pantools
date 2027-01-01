import { baseVideo } from "./tracks";
import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Play, Pause, SkipBack } from "lucide-react";
import { endOf, projectLength, type Track } from "./tracks";
import { formatTimeWithMs as stamp } from "./osivibe";

export type Transport = {
  seek: (at: number) => void;
  pause: () => void;
  time: number;
};
type Channel = { el: HTMLMediaElement; gain?: GainNode; active: boolean };
const Clip = memo(function Clip({
  track,
  channels,
}: {
  track: Track;
  channels: Map<number, Channel>;
}) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!,
      url = URL.createObjectURL(track.file);
    el.src = url;
    const channel: Channel = { el, active: false };
    channels.set(track.id, channel);
    return () => {
      el.pause();
      channel.gain?.disconnect();
      channels.delete(track.id);
      el.removeAttribute("src");
      el.load();
      URL.revokeObjectURL(url);
    };
  }, [track.file, track.id, channels]);
  return track.video ? (
    <video
      playsInline
      preload="metadata"
      ref={ref}
      className={track.inset ? "inset" : ""}
    />
  ) : (
    <audio hidden preload="metadata" ref={ref} />
  );
});

// Keep the playback clock and media synchronization outside React renders.
export function Player({
  tracks,
  transport,
  onPlaying,
}: {
  tracks: Track[];
  transport: RefObject<Transport>;
  onPlaying: (v: boolean) => void;
}) {
  const channels = useRef(new Map<number, Channel>()).current;
  const context = useRef<AudioContext | null>(null);
  const seek = useRef<HTMLInputElement>(null),
    time = useRef<HTMLOutputElement>(null);
  const clock = useRef({
    playing: false,
    origin: 0,
    frame: 0,
    last: 0,
    pending: false,
    lastSeek: 0,
  }).current;
  const [playing, setPlaying] = useState(false);
  const [error, warn] = useState(false);
  const latest = useRef(tracks);
  const base = baseVideo(tracks);
  const duration = projectLength(tracks);
  function pause() {
    cancelAnimationFrame(clock.frame);
    clock.pending = false;
    for (const c of channels.values()) {
      c.el.pause();
      c.active = false;
    }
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
    time.current!.textContent = stamp(position);
    const activeAt = Math.min(position, total - 0.001);
    // Don't decode covered video unless its audio is needed.
    let covered = false;
    for (let i = list.length - 1; i >= 0; i--) {
      const t = list[i],
        c = channels.get(t.id);
      if (!c) continue;
      const inRange = activeAt >= t.start && activeAt < endOf(t);
      const show = inRange && t.picture && !covered;
      if (show && !t.inset) covered = true;
      const el = c.el;
      if (el.hidden === show) el.hidden = !show;
      const gain = t.audible ? t.gain : 0;
      if (force) {
        if (c.gain) {
          c.gain.gain.setTargetAtTime(gain, c.gain.context.currentTime, 0.008);
        } else if (el.volume !== gain) el.volume = gain;
        if (el.muted !== !gain) el.muted = !gain;
      }
      if (!inRange || (!show && !gain)) {
        if (c.active) el.pause();
        c.active = false;
        continue;
      }
      const local = t.trim[0] + activeAt - t.start;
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
            warn(true);
          }
        });
      }
    }
  }
  function jump(at: number) {
    if (clock.playing) pause();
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
      // Use the playing video as the time reference. A busy phone may not
      // present its first frame until well after the Play gesture.
      let at = (performance.now() - clock.origin) / 1000;
      for (const track of latest.current) {
        const c = channels.get(track.id);
        if (
          !track.video ||
          !c?.active ||
          c.el.seeking ||
          c.el.ended ||
          c.el.paused
        )
          continue;
        const local = c.el.currentTime - track.trim[0];
        if (local < 0) continue;
        at = track.start + local;
        clock.origin = performance.now() - at * 1000;
        break;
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
  function toggle() {
    if (playing) return pause();
    cancelAnimationFrame(clock.frame);
    clock.pending = false;
    warn(false);
    if (window.AudioContext) {
      const ctx = (context.current ??= new AudioContext());
      void ctx.resume();
      for (const c of channels.values())
        if (!c.gain) {
          c.el.volume = 1;
          c.gain = ctx.createGain();
          ctx
            .createMediaElementSource(c.el)
            .connect(c.gain)
            .connect(ctx.destination);
        }
    }
    const at =
      transport.current.time >= duration - 0.01 ? 0 : transport.current.time;
    clock.origin = performance.now() - at * 1000;
    clock.playing = true;
    setPlaying(true);
    onPlaying(true);
    update(at, true);
    clock.frame = requestAnimationFrame(step);
  }
  useLayoutEffect(() => {
    const previous = latest.current;
    latest.current = tracks;
    transport.current.seek = jump;
    transport.current.pause = pause;
    // Route level adjustments straight to the mixer, skipping the timeline.
    if (tracks !== previous && tracks.length === previous.length) {
      const changed = tracks.filter((t, i) => t !== previous[i]);
      if (changed.length === 1) {
        const track = changed[0],
          old = previous[tracks.indexOf(track)];
        const channel = channels.get(track.id);
        if (
          channel?.gain &&
          track.id === old.id &&
          track.gain > 0 &&
          old.gain > 0 &&
          track.gain !== old.gain
        ) {
          channel.gain.gain.setTargetAtTime(
            track.gain,
            channel.gain.context.currentTime,
            0.008,
          );
          return;
        }
      }
    }
    if (!clock.pending) update(transport.current.time, true);
  }, [tracks]);
  useEffect(() => {
    const stop = () => {
      if (document.hidden) pause();
    };
    document.addEventListener("visibilitychange", stop);
    return () => {
      document.removeEventListener("visibilitychange", stop);
      cancelAnimationFrame(clock.frame);
      void context.current?.close();
    };
  }, []);
  return (
    <div className="viewer">
      <div className="screen" onClick={toggle}>
        <div
          className="canvas"
          style={{
            aspectRatio: base.width / base.height,
            width: "min(100cqw," + (base.width / base.height) * 100 + "cqh)",
            height: "auto",
          }}
        >
          {tracks.map((t) => (
            <Clip key={t.id} track={t} channels={channels} />
          ))}
        </div>
      </div>
      <div className="playback">
        <button aria-label="Restart" onClick={() => jump(0)}>
          <SkipBack />
        </button>
        <button aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
          {playing ? <Pause /> : <Play />}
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
      </div>
      {error && (
        <small role="alert">
          Playback stopped. Try playing again or muting a track.
        </small>
      )}
    </div>
  );
}
