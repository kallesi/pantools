import { memo, useEffect, useState } from "react";
import { parts } from "./sound";
import type { Track } from "./tracks";

// Peak envelopes share decoding work across the timeline and trim control.
const envelopes = new WeakMap<File, Promise<number[]>>();
async function peaks(t: Track) {
  const values = new Array<number>(180).fill(0);
  for await (const { buffer, timestamp } of parts(t, 0, t.duration)) {
    const samples = buffer.getChannelData(0);
    const scale = values.length / t.duration;
    for (
      let i = 0;
      i < samples.length;
      i += Math.max(1, Math.floor(t.duration / 2))
    ) {
      const index = Math.floor((timestamp + i / buffer.sampleRate) * scale);
      if (index >= 0 && index < values.length)
        values[index] = Math.max(values[index], Math.abs(samples[i]));
    }
  }
  return values;
}

export const Waveform = memo(function Waveform({
  track,
  full = false,
}: {
  track: Track;
  full?: boolean;
}) {
  const [values, set] = useState<number[]>([]);
  useEffect(() => {
    let alive = true;
    if (track.duration > 180) return;
    let promise = envelopes.get(track.file);
    if (!promise) {
      promise = peaks(track).catch(() => []);
      envelopes.set(track.file, promise);
    }
    promise.then((data) => {
      if (alive) set(data);
    });
    return () => {
      alive = false;
    };
  }, [track.file]);
  const left = full ? 0 : track.trim[0] / track.duration;
  const width = full ? 1 : (track.trim[1] - track.trim[0]) / track.duration;
  const max = Math.max(0.02, ...values);
  return (
    <svg
      className="waveform"
      aria-hidden="true"
      viewBox={`${left * 360} 0 ${width * 360} 32`}
      preserveAspectRatio="none"
    >
      <path
        stroke="currentColor"
        strokeWidth="1.25"
        d={values
          .map((v, i) => {
            const h = Math.max(0.6, 15 * Math.sqrt(v / max));
            return `M${2 * i} ${16 - h}v${2 * h}`;
          })
          .join("")}
      />
    </svg>
  );
});
