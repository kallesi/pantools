import { Tools } from "./Tools";
import { rate } from "./effects";
import { Blocks, Image as ImageIcon } from "lucide-react";
import { CanvasPanel } from "./CanvasPanel";
import { toggleBookmarkInArray, isBookmarkAtTime } from "./opencut/bookmarks";
import { BookmarkPlus, Ratio } from "lucide-react";
import { EditSession, splitElement } from "./opencut/session";
import { Ruler } from "./Ruler";
import { Frames } from "./Frames";
import { clipId } from "./tracks";
import {
  Undo2,
  Redo2,
  Scissors,
  CopyPlus,
  Magnet,
  ZoomIn,
  ZoomOut,
  Scaling,
  AudioLines,
  MoveHorizontal,
  ScanLine,
  ArrowUpRight,
} from "lucide-react";
import { full, inset, isInset, resize } from "./placement";
import { useLaneGestures } from "./gestures";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
} from "lucide-react";
import {
  endOf,
  importTracks,
  lengthOf,
  projectLength,
  type Mix,
  type Track,
} from "./tracks";
import { formatTimeWithMs as stamp } from "./osivibe";
import { Waveform } from "./Waveform";
import { Player, type Transport } from "./Player";

export function Editor({
  mix,
  session,
  change: publish,
  back,
  run,
  error,
}: {
  mix: Mix;
  session: EditSession;
  change: (next: Mix) => void;
  back: () => void;
  run: () => void;
  error: string;
}) {
  const { tracks } = mix;
  const [selected, setSelected] = useState(session.selected ?? tracks[0].id);
  function select(id: number) {
    session.selected = id;
    setSelected(id);
  }
  const [safe, setSafe] = useState(false);
  const [tools, showTools] = useState(false);
  const [canvasOpen, setCanvasOpen] = useState(false);
  const bookmarks = mix.bookmarks ?? [];
  function marker() {
    const fps = mix.fps ?? 30;
    const at = transport.current.time;
    // A marker created at a different FPS must still be removable after seeking.
    const frameTime = isBookmarkAtTime({ bookmarks, frameTime: at })
      ? at
      : Math.min(duration, Math.round(at * fps) / fps);
    change({ bookmarks: toggleBookmarkInArray({ bookmarks, frameTime }) });
  }
  const [zoom, setZoom] = useState(1);
  const [scroll, setScroll] = useState(0);
  const [snapping, snap] = useState(true);
  const { commands } = session;
  function change(patch: Partial<Mix>, id = t.id) {
    const next = { ...mix, ...patch };
    if (!next.tracks.length) {
      session.commands.clear();
      publish(next);
      return;
    }
    session.commit({ mix, id: t.id }, { mix: next, id }, ({ mix, id }) => {
      session.selected = id;
      publish(mix);
    });
    select(id);
  }
  function history(redo: boolean) {
    transport.current.pause();
    session.finish();
    if (redo) commands.redo();
    else commands.undo();
    setDraft(undefined);
    setSelected(session.selected ?? tracks[0].id);
    warn("");
    setTool("Trim");
  }
  useEffect(() => {
    const up = (e: PointerEvent) => session.up(e.pointerId);
    const finish = () => session.finish();
    function keyboard(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "z" &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        history(e.shiftKey);
      }
    }
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", finish);
    window.addEventListener("keydown", keyboard);
    return () => {
      session.time = transport.current.time;
      finish();
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", finish);
      window.removeEventListener("keydown", keyboard);
    };
  }, [session]);
  function cut() {
    transport.current.pause();
    const pieces = splitElement(t, transport.current.time);
    if (!pieces) {
      warn("Move the playhead inside the selected clip to split it.");
      return;
    }
    change(
      { tracks: tracks.flatMap((c) => (c === t ? pieces : [c])) },
      pieces[1].id,
    );
    focus(pieces[1]);
  }
  function duplicate() {
    transport.current.pause();
    const copy = {
      ...t,
      id: clipId(),
      start: !t.video && endOf(t) >= duration ? t.start : endOf(t),
    };
    change(
      { tracks: tracks.flatMap((c) => (c === t ? [c, copy] : [c])) },
      copy.id,
    );
    focus(copy);
  }
  function magnify(next: number) {
    const el = panel.current!;
    const playhead = transport.current.time / duration;
    const old = (el.scrollWidth - 58) * playhead - el.scrollLeft;
    setZoom(next);
    requestAnimationFrame(() => {
      el.scrollLeft =
        (el.scrollWidth - 58) * playhead -
        Math.max(0, Math.min(el.clientWidth - 60, old));
    });
  }
  const t = tracks.find((t) => t.id === selected) ?? tracks[0];
  const duration = projectLength(tracks);
  const [frozen, freeze] = useState<number>();
  const extent = frozen ?? duration;
  const [tool, setTool] = useState("Trim");
  const transport = useRef<Transport>({
    time: session.time,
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
  // Position a newly selected lane before the first paint, so it stays
  // under the user's finger when a drag starts immediately after import.
  const previousCount = useRef(tracks.length);
  useLayoutEffect(() => {
    if (tracks.length > previousCount.current)
      panel.current?.querySelector(".lane[aria-pressed=true]")?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: "instant",
      });
    previousCount.current = tracks.length;
  }, [tracks.length]);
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
      t.start +
        (fromStart ? 0 : Math.max(0, (values[1] - values[0]) / rate(t) - 0.05)),
    );
  }
  function move(at: number) {
    const start = Math.min(86400, Math.max(0, Math.round(at * 100) / 100));
    patch({ start });
    transport.current.seek(start);
  }
  async function add(files: File[], video: boolean, overlay = false) {
    if (!files.length) return;
    transport.current.pause();
    busy(true);
    warn("");
    try {
      const at =
        video && !overlay
          ? duration
          : transport.current.time >= duration
            ? 0
            : transport.current.time;
      const next = await importTracks(files, video, at);
      if (overlay) next[0].box = inset;
      showTools(false);
      change({ tracks: [...tracks, ...next] }, next[0].id);
      focus(next[0]);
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
    change({ tracks: next }, next[0].id);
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
      change(
        {
          tracks: tracks.map((item) =>
            item.id === c.id ? { ...item, ...patch } : item,
          ),
        },
        c.id,
      );
      transport.current.seek(at);
    },
    () => {
      freeze(undefined);
      drag(false);
    },
    tracks,
    snapping,
    () => transport.current.time,
    bookmarks,
  );
  return (
    <div
      className="studio"
      onPointerDownCapture={(e) => session.down(e.pointerId)}
    >
      <Player
        mix={mix}
        safe={safe}
        actions={
          <>
            <button
              aria-label="Toggle beat marker"
              title="Toggle beat marker"
              className="beatButton"
              onClick={marker}
            >
              <BookmarkPlus />
            </button>
            <button
              aria-label="Canvas"
              className="formatButton"
              aria-pressed={canvasOpen}
              onClick={() => {
                transport.current.pause();
                showTools(false);
                setCanvasOpen(!canvasOpen);
              }}
            >
              {mix.format ?? <Ratio />}
            </button>
          </>
        }
        snapping={snapping}
        selected={t.id}
        select={(id) => {
          select(id);
          setTool("Layer");
          setDraft(undefined);
        }}
        place={(id, box) =>
          change(
            {
              tracks: tracks.map((item) =>
                item.id === id ? { ...item, box } : item,
              ),
            },
            id,
          )
        }
        tracks={tracks}
        transport={transport}
        onPlaying={setPlaying}
      />
      <section className="cutWorkspace" inert={adding}>
        {tools && (
          <Tools
            key={"tools-" + t.id}
            {...{ mix, t, patch, change, add }}
            clock={transport.current}
            close={() => {
              showTools(false);
              setTool("Trim");
            }}
          />
        )}
        {canvasOpen && (
          <CanvasPanel
            mix={mix}
            track={t}
            change={change}
            patch={patch}
            safe={safe}
            toggle={() => setSafe(!safe)}
            close={() => setCanvasOpen(false)}
          />
        )}
        <div className="cutBar">
          <button
            aria-label="Undo"
            disabled={!commands.canUndo()}
            onClick={() => history(false)}
          >
            <Undo2 />
          </button>
          <button
            aria-label="Redo"
            disabled={!commands.canRedo()}
            onClick={() => history(true)}
          >
            <Redo2 />
          </button>
          <b />
          <button onClick={cut}>
            <Scissors />
            Split
          </button>
          <button aria-label="Duplicate clip" onClick={duplicate}>
            <CopyPlus />
          </button>
          <button aria-label="Remove track" onClick={remove}>
            <Trash2 />
          </button>
          <b />
          <button
            aria-label="Snapping"
            aria-pressed={snapping}
            onClick={() => snap(!snapping)}
          >
            <Magnet />
          </button>
          <button
            aria-label="Zoom out"
            disabled={zoom === 1}
            onClick={() => magnify(zoom / 2)}
          >
            <ZoomOut />
          </button>
          <button
            aria-label="Zoom in"
            disabled={zoom === 32}
            onClick={() => magnify(zoom * 2)}
          >
            <ZoomIn />
          </button>
        </div>
        {(warning || error) && (
          <button role="alert" onClick={() => warn("")}>
            {warning || error}
          </button>
        )}
        <div
          className="cutScroll"
          ref={panel}
          onScroll={(e) => {
            const el = e.currentTarget;
            if (zoom > 1)
              setScroll(
                el.scrollLeft / Math.max(1, el.scrollWidth - el.clientWidth),
              );
          }}
        >
          <div
            className="lanes"
            style={{
              width: "calc(" + zoom * 100 + "% - " + (zoom - 1) * 58 + "px)",
            }}
          >
            <Ruler
              bookmarks={bookmarks}
              fps={mix.fps ?? 30}
              duration={extent}
              clock={transport.current}
            />
            <div className="needle">
              <span
                ref={(el) => {
                  transport.current.cursor = el;
                }}
              />
            </div>
            {tracks.map((c) => (
              <div className={"layer " + (c.video ? "" : "sound")} key={c.id}>
                <button
                  className="mute"
                  disabled={!!c.still}
                  aria-label={(c.audible ? "Mute " : "Unmute ") + c.file.name}
                  onClick={() =>
                    change({
                      tracks: tracks.map((item) =>
                        item === c ? { ...item, audible: !item.audible } : item,
                      ),
                    })
                  }
                >
                  {c.still ? (
                    <ImageIcon />
                  ) : c.audible ? (
                    <Volume2 />
                  ) : (
                    <VolumeX />
                  )}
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
                  {...gestures(c)}
                  onClick={() => focus(c)}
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
                    {c.video && !c.still && (c === videos[0] || c === t) && (
                      <Frames
                        file={c.file}
                        paused={playing || dragging}
                        range={[
                          c.trim[0] / c.duration,
                          (Math.min(lengthOf(c), extent - c.start) * rate(c)) /
                            c.duration,
                        ]}
                      />
                    )}
                    <span className="clipTitle">
                      {c.video ? c.picture ? <Film /> : <EyeOff /> : <Music2 />}
                      {rate(c) !== 1 ? rate(c) + "× " : ""}
                      {c.file.name}
                    </span>
                  </span>
                </button>
              </div>
            ))}
          </div>
        </div>
        <div className="properties" key={t.id}>
          {zoom > 1 && (
            <div className="panTrack">
              <span>{zoom}×</span>
              <input
                type="range"
                aria-label="Scroll timeline"
                min={0}
                max={1}
                step={0.001}
                value={scroll}
                onChange={(e) => {
                  const el = panel.current!;
                  el.scrollLeft =
                    +e.target.value * (el.scrollWidth - el.clientWidth);
                }}
              />
            </div>
          )}
          <div className="cutTabs">
            {(
              [
                ["Trim", ScanLine],
                ...(!t.still ? [["Audio", AudioLines] as const] : []),
                ["Position", MoveHorizontal],
                ...(t.video ? [["Layer", Scaling] as const] : []),
              ] as const
            ).map(([label, Icon]) => (
              <button
                key={String(label)}
                aria-pressed={tool === label}
                onClick={() => setTool(String(label))}
              >
                <Icon />
                {String(label)}
              </button>
            ))}
          </div>
          <div className="cutFields">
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
                  {t.still ? (
                    <span />
                  ) : t.video ? (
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
                    const local =
                      start + (transport.current.time - t.start) * rate(t);
                    if (local >= 0 && local < end - 0.01) trim([local, end]);
                    else warn("Seek inside this clip to set the start.");
                  }}
                >
                  Set start
                </button>
                <button onClick={() => trim([0, t.duration])}>
                  Reset trim
                </button>
                <button
                  onClick={() => {
                    const local =
                      start + (transport.current.time - t.start) * rate(t);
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
                        change({
                          tracks: [...tracks.filter((c) => c !== t), t],
                        })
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
          </div>
        </div>
      </section>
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
            {video ? "Media" : "Sound"}
            <input
              aria-label={video ? "Add video" : "Add sound"}
              type="file"
              multiple
              disabled={adding}
              accept={video ? "video/*,image/*" : "audio/*,video/*"}
              onChange={(e) => {
                void add(Array.from(e.target.files ?? []), video);
                e.target.value = "";
              }}
            />
          </label>
        ))}
        <button
          aria-pressed={tools}
          onClick={() => {
            transport.current.pause();
            setCanvasOpen(false);
            showTools(!tools);
          }}
        >
          <Blocks />
          Tools
        </button>
        <label className="quality">
          {mix.size}
          <select
            aria-label="Export size"
            value={mix.size}
            onChange={(e) => change({ size: e.target.value })}
          >
            {["720p", "1080p", "Original"].map((size) => (
              <option key={size}>{size}</option>
            ))}
          </select>
        </label>
        <button
          className="export"
          disabled={adding}
          aria-label="Export MP4"
          onClick={() => {
            transport.current.pause();
            run();
          }}
        >
          <ArrowUpRight />
          {adding ? "Loading…" : "Export"}
        </button>
      </div>
    </div>
  );
}
