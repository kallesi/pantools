import { useEffect, useRef, useState } from "react";
import * as Slider from "@radix-ui/react-slider";
import {
  Play,
  Pause,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Music2,
  Scissors,
  X,
} from "lucide-react";
import type { Mix } from "./media";

function useURL(file?: File) {
  const [url, set] = useState("");
  useEffect(() => {
    if (!file) {
      set("");
      return;
    }
    const src = URL.createObjectURL(file);
    set(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return url;
}
function stamp(t: number) {
  return Math.floor(t / 60) + ":" + (t % 60).toFixed(2).padStart(5, "0");
}

export function Editor({
  file,
  mix,
  change,
}: {
  file: File;
  mix: Mix;
  change: (patch: Partial<Mix>) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const sound = useRef<HTMLAudioElement>(null);
  const url = useURL(file),
    track = useURL(mix.sound);
  const [playing, play] = useState(false);
  const [time, tick] = useState(0);
  const [duration, setDuration] = useState(0);
  const [warning, warn] = useState("");
  const [start, end] = mix.trim;
  useEffect(() => {
    video.current!.volume = mix.volume;
    sound.current!.volume = mix.gain;
  }, [mix.volume, mix.gain, track]);
  function toggle() {
    const v = video.current!;
    if (v.paused)
      v.play().catch(() => warn("This browser cannot play this video."));
    else v.pause();
  }
  function sync() {
    const v = video.current!,
      a = sound.current!;
    if (v.currentTime < start || v.currentTime >= end) v.currentTime = start;
    if (!track || !mix.added || v.paused) {
      a.pause();
      return;
    }
    const offset = Math.max(0, v.currentTime - start);
    if (offset >= a.duration) {
      a.pause();
      return;
    }
    a.currentTime = offset;
    a.play().catch(() => {});
  }
  useEffect(() => {
    if (duration) sync();
  }, [mix.added, track]);
  function row(
    key: "picture" | "original" | "added",
    label: string,
    level?: "volume" | "gain",
  ) {
    const Icon = level
      ? mix[key]
        ? Volume2
        : VolumeX
      : mix[key]
        ? Eye
        : EyeOff;
    return (
      <div className="row">
        <button
          type="button"
          className="plain"
          aria-label={label}
          aria-pressed={mix[key]}
          onClick={() => change({ [key]: !mix[key] })}
        >
          <Icon />
          {label}
        </button>
        {level && (
          <input
            type="range"
            aria-label={label + " volume"}
            disabled={!mix[key]}
            value={mix[level]}
            min="0"
            max="1"
            step=".01"
            onChange={(e) => change({ [level]: +e.target.value })}
          />
        )}
        {key === "added" && (
          <button
            aria-label="Remove sound"
            onClick={() => change({ sound: undefined })}
          >
            <X />
          </button>
        )}
      </div>
    );
  }
  return (
    <section className="editor">
      <video
        playsInline
        onClick={toggle}
        ref={video}
        src={url || undefined}
        muted={!mix.original}
        style={{ filter: mix.picture ? "" : "brightness(0)" }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d)) {
            setDuration(d);
            if (!end) change({ trim: [0, d] });
          }
        }}
        onError={() =>
          warn("This browser cannot preview the video. Try an H.264 MP4.")
        }
        onPlay={() => {
          play(true);
          sync();
        }}
        onSeeked={sync}
        onPause={() => {
          play(false);
          sound.current!.pause();
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          tick(v.currentTime);
          if (end && v.currentTime >= end && !v.paused) {
            v.pause();
            v.currentTime = start;
          }
        }}
      />
      <div className="playback">
        <button aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
          {playing ? <Pause /> : <Play />}
        </button>
        <input
          type="range"
          aria-label="Seek"
          min={start}
          max={end}
          step={0.01}
          value={time}
          onChange={(e) => (video.current!.currentTime = +e.target.value)}
        />
        {stamp(time)}
      </div>
      <audio
        ref={sound}
        src={track || undefined}
        onError={() => warn("Unable to preview this sound. Try MP3 or WAV.")}
      />
      {warning && <p role="alert">{warning}</p>}
      <div className="row">
        <Scissors />
        Trim{" "}
        <span>
          {stamp(start)} – {stamp(end)}
        </span>
      </div>
      {duration > 0 && (
        <Slider.Root
          className="slider"
          value={mix.trim}
          max={duration}
          step={0.01}
          minStepsBetweenThumbs={1}
          onValueChange={(trim) => {
            const v = video.current!;
            v.pause();
            v.currentTime =
              trim[0] !== start ? trim[0] : Math.max(trim[0], trim[1] - 0.05);
            change({ trim });
          }}
        >
          <Slider.Track className="rail">
            <Slider.Range className="fill" />
          </Slider.Track>
          <Slider.Thumb aria-label="Trim start" />
          <Slider.Thumb aria-label="Trim end" />
        </Slider.Root>
      )}
      {row("picture", "Video")}
      {row("original", "Original audio", "volume")}
      {mix.sound && (
        <>
          <small>{mix.sound.name}</small>
          {row("added", "Added sound", "gain")}
        </>
      )}
      <label className="add">
        <Music2 />
        {mix.sound ? "Replace sound" : "Add sound"}
        <input
          type="file"
          accept="audio/*,.m4a,.mp3,.wav"
          onChange={(e) => {
            const sound = e.target.files?.[0];
            if (sound) {
              video.current!.pause();
              video.current!.currentTime = start;
              warn("");
              change({ sound, added: true });
            }
            e.target.value = "";
          }}
        />
      </label>
    </section>
  );
}
