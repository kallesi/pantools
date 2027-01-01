import { Scan } from "lucide-react";
import { dimensions, formats, frameRates, type Format } from "./opencut/canvas";
import type { Mix, Track } from "./tracks";

export function CanvasPanel({
  mix,
  track,
  change,
  patch,
  safe,
  toggle,
  close,
}: {
  mix: Mix;
  track: Track;
  change: (patch: Partial<Mix>) => void;
  patch: (patch: Partial<Track>) => void;
  safe: boolean;
  toggle: () => void;
  close: () => void;
}) {
  const { width, height } = dimensions(mix);
  const focus = track.focus ?? 0.5;
  const horizontal = track.width * height > track.height * width;
  return (
    <div className="canvasPanel">
      <div className="canvasTitle">
        <strong>Canvas</strong>
        <small>
          {width} × {height}
        </small>
        <button aria-pressed={safe} onClick={toggle}>
          <Scan />
          Safe area
        </button>
        <button onClick={close}>Done</button>
      </div>
      <div className="canvasOptions">
        <div className="formatRow">
          <button
            aria-pressed={!mix.format}
            onClick={() => change({ format: undefined })}
          >
            <span>Auto</span>Source
          </button>
          {(Object.keys(formats) as Format[]).map((format) => (
            <button
              key={format}
              aria-pressed={mix.format === format}
              onClick={() => change({ format })}
            >
              <span>{format}</span>
              {formats[format].label}
            </button>
          ))}
        </div>
        {track.video && (
          <>
            <div className="canvasTitle">
              <small>{track.file.name}</small>
              <button
                aria-pressed={!track.fill}
                onClick={() => patch({ fill: false })}
              >
                Fit
              </button>
              <button
                aria-pressed={!!track.fill}
                onClick={() => patch({ fill: true })}
              >
                Fill
              </button>
            </div>
            {track.fill &&
              Math.abs(track.width / track.height - width / height) > 0.001 && (
                <div className="cropFocus">
                  <span>{horizontal ? "Left" : "Top"}</span>
                  <input
                    aria-label="Crop focus"
                    type="range"
                    min="0"
                    max="100"
                    value={Math.round(focus * 100)}
                    style={
                      { "--progress": focus * 100 + "%" } as React.CSSProperties
                    }
                    onChange={(e) => patch({ focus: +e.target.value / 100 })}
                  />
                  <span>{horizontal ? "Right" : "Bottom"}</span>
                  <button onClick={() => patch({ focus: 0.5 })}>Center</button>
                </div>
              )}
          </>
        )}
        <div className="fpsRow">
          <span>FPS</span>
          {[undefined, ...frameRates].map((fps) => (
            <button
              key={fps ?? 0}
              aria-pressed={mix.fps === fps}
              onClick={() => change({ fps })}
            >
              {fps ?? "Auto"}
            </button>
          ))}
        </div>
        <p>
          {safe
            ? "Shading estimates where app controls sit. Guides stay out of exports."
            : "Fit keeps the whole clip. Fill crops it to the canvas."}
        </p>
      </div>
    </div>
  );
}
