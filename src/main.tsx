import { EditSession } from "./opencut/session";
import { useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowRight,
  ArrowRightLeft,
  ChevronDown,
  Clapperboard,
  Download,
  FileAudio,
  Film,
  History,
  Moon,
  Music2,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  X,
  Share,
  Check,
} from "lucide-react";
import { FFmpeg } from "@ffmpeg/ffmpeg";
import { render } from "./media";
import { baseVideo, importTracks, type Mix } from "./tracks";
import { Editor } from "./Editor";
import { formatFileSize, getFileType } from "./osivibe";
import { Settings, rates, sizes } from "./Settings";
import "./style.css";

const defaults: Mix = {
  tracks: [],
  size: "720p",
};
type Result = { file: File; url: string };
function Select({
  value,
  options,
  set,
  label,
}: {
  value: string;
  options: string[];
  set: (s: string) => void;
  label: string;
}) {
  return (
    <label className="select">
      {value}
      <ChevronDown />
      <select
        aria-label={label}
        value={value}
        onChange={(e) => set(e.target.value)}
      >
        {options.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
    </label>
  );
}
function App() {
  const [dark, theme] = useState(localStorage.theme === "dark");
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = dark ? "dark" : "light";
    const color = getComputedStyle(root).getPropertyValue("--card").trim();
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", color);
  }, [dark]);
  const [editing, mode] = useState(true);
  const [input, source] = useState("Video");
  const [format, target] = useState("MP3");
  const [quality, rate] = useState(
    () => rates.find((r) => r === localStorage.mp3Rate) ?? "192 kbps",
  );
  const [size, setSize] = useState(
    () => sizes.find((s) => s === localStorage.exportSize) ?? "720p",
  );
  function toggleTheme() {
    localStorage.theme = dark ? "light" : "dark";
    theme(!dark);
  }
  function setRate(s: string) {
    localStorage.mp3Rate = s;
    rate(s);
  }
  const [file, choose] = useState<File>();
  const [drag, over] = useState(false);
  const [mix, setMix] = useState(defaults);
  const session = useRef(new EditSession());
  const [error, warn] = useState("");
  const [progress, report] = useState<number>();
  const [history, save] = useState<Result[]>([]);
  const [result, finish] = useState<Result>();
  const cancel = useRef<AbortController | null>(null);
  const [stage, setStage] = useState("");
  const worker = useRef<FFmpeg | null>(null);
  const busy = progress !== undefined;
  const audio = !editing && input === "Audio";
  const title = editing ? "Video editor" : "File converter";
  const [studio, open] = useState(false);
  const [loading, setLoading] = useState(false);
  const active = studio && editing && mix.tracks.length > 0;
  async function pickFiles(files: File[]) {
    if (!editing) return pick(files[0]);
    if (!files.length) return;
    if (
      mix.tracks.length &&
      !confirm("Start a new project and replace the current tracks?")
    )
      return;
    setLoading(true);
    warn("");
    over(false);
    try {
      const tracks = await importTracks(files, true, 0);
      session.current = new EditSession();
      setMix({ size, tracks });
      open(true);
    } catch {
      warn(
        "Could not open this file. Try a photo, MOV or MP4 with H.264 video.",
      );
    } finally {
      setLoading(false);
    }
  }
  function reset() {
    choose(undefined);
    finish(undefined);
    warn("");
  }
  function pick(f?: File) {
    over(false);
    if (!f) return;
    if (getFileType(f) !== (audio ? "audio" : "video")) {
      warn("Choose a supported " + (audio ? "audio" : "video") + " file.");
      return;
    }
    reset();
    choose(f);
  }
  async function run() {
    const inputFile = editing ? baseVideo(mix.tracks).file : file;
    if (!inputFile || busy) return;
    document
      .querySelectorAll("video,audio")
      .forEach((el) => (el as HTMLMediaElement).pause());
    warn("");
    report(0);
    const engine = (worker.current = new FFmpeg());
    const controller = (cancel.current = new AbortController());
    setStage(editing ? "Preparing video" : "Converting audio");
    try {
      let output: File | undefined;
      if (editing) {
        try {
          const { nativeExport } = await import("./native");
          setStage("Encoding MP4");
          let last = 0;
          output = await nativeExport(mix, controller.signal, (percent) => {
            if (worker.current === engine && percent > last) {
              last = percent;
              report(Math.min(99, percent));
            }
          });
        } catch (e) {
          controller.signal.throwIfAborted();
          console.info("Using compatibility encoder", e);
          setStage("Encoding in compatibility mode");
          report(0);
        }
      }
      controller.signal.throwIfAborted();
      output ??= await render(
        engine,
        inputFile,
        editing ? "MP4" : format,
        quality.split(" ")[0],
        mix,
        (p) => {
          if (worker.current === engine) report(p);
        },
      );
      controller.signal.throwIfAborted();
      const item = { file: output, url: URL.createObjectURL(output) };
      save((prev) => [item, ...prev]);
      finish(item);
    } catch (e) {
      if (worker.current === engine) {
        console.error(e);
        warn(
          editing
            ? "Export failed. Try a shorter clip or a different sound."
            : "Conversion failed. Make sure the file contains playable audio.",
        );
      }
    } finally {
      engine.terminate();
      if (worker.current === engine) {
        worker.current = null;
        report(undefined);
      }
    }
  }
  if (active && !result && !busy)
    return (
      <Editor
        session={session.current}
        mix={mix}
        change={(next) => {
          warn("");
          setMix(next);
        }}
        back={() => {
          warn("");
          open(false);
        }}
        error={error}
        run={run}
      />
    );
  return (
    <>
      {!active && (
        <header>
          <div className="bar">
            <strong>
              <img
                src={import.meta.env.BASE_URL + "icon.svg"}
                width="36"
                alt=""
              />
              Pantools
            </strong>
            <div className="tools">
              <Dialog.Root>
                <Dialog.Trigger aria-label="History">
                  <History />
                  <span>History</span>
                </Dialog.Trigger>
                <Dialog.Portal>
                  <Dialog.Overlay className="shade" />
                  <Dialog.Content className="modal">
                    <div className="row">
                      <Dialog.Title>History</Dialog.Title>
                      <Dialog.Close aria-label="Close">
                        <X />
                      </Dialog.Close>
                    </div>
                    <Dialog.Description>
                      {history.length
                        ? "Downloads from this session"
                        : "Your converted files will appear here until you close or reload this tab."}
                    </Dialog.Description>
                    {history.map(({ file, url }) => (
                      <a
                        className="row"
                        key={url}
                        download={file.name}
                        href={url}
                      >
                        {file.name}
                        <Download />
                      </a>
                    ))}
                  </Dialog.Content>
                </Dialog.Portal>
              </Dialog.Root>
              <i />
              <button aria-label="Toggle theme" onClick={toggleTheme}>
                {dark ? <Sun /> : <Moon />}
              </button>
              <Settings
                dark={dark}
                toggle={toggleTheme}
                size={size}
                setSize={(s) => {
                  localStorage.exportSize = s;
                  setSize(s);
                }}
                quality={quality}
                setRate={setRate}
                hasWork={!!(mix.tracks.length || file || history.length)}
                disabled={busy || loading}
              />
            </div>
          </div>
        </header>
      )}
      <main
        key={title}
        className={active ? "output" : editing ? "startPage" : "convertPage"}
      >
        <h1>{active ? (busy ? "Exporting MP4" : "Export ready") : title}</h1>
        <p>
          {active
            ? busy
              ? "Keep Pantools open while exporting."
              : "Save or share your video."
            : editing
              ? "Cut footage, layer clips and mix sound."
              : "Extract high-quality audio from your files."}
        </p>
        <article>
          <fieldset disabled={busy || loading} hidden={!!result || active}>
            {editing && mix.tracks.length > 0 && (
              <button className="resume" onClick={() => open(true)}>
                <Clapperboard />
                Resume project · {mix.tracks.length} tracks
                <ArrowRight />
              </button>
            )}
            {!editing && (
              <div className="formats">
                <div className="field">
                  <b>{audio ? <FileAudio /> : <Film />}</b>
                  <div>
                    From
                    <Select
                      label="From"
                      value={input}
                      options={["Video", "Audio"]}
                      set={(s) => {
                        source(s);
                        reset();
                      }}
                    />
                  </div>
                </div>
                <ArrowRight />
                <div className="field">
                  <b>
                    <Music2 />
                  </b>
                  <div>
                    To
                    <Select
                      label="To"
                      value={format}
                      options={["MP3", "WAV"]}
                      set={target}
                    />
                  </div>
                </div>
              </div>
            )}
            {!file ? (
              <label
                className={"zone " + (drag ? "drag" : "")}
                onDragOver={(e) => {
                  e.preventDefault();
                  over(true);
                }}
                onDragLeave={() => over(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  void pickFiles(Array.from(e.dataTransfer.files));
                }}
              >
                {editing ? (
                  <img
                    className="cover"
                    src={import.meta.env.BASE_URL + "coast.svg"}
                    alt=""
                  />
                ) : (
                  <img
                    src={import.meta.env.BASE_URL + "folder.svg"}
                    alt=""
                    width="182"
                  />
                )}
                {!editing && (
                  <h2>
                    {editing
                      ? "Start with a video"
                      : audio
                        ? "Drop your audio here"
                        : "Drop your video here"}
                  </h2>
                )}
                <small>
                  {audio
                    ? "MP3, WAV, M4A, AAC, OGG, FLAC"
                    : editing
                      ? "Select photos or videos from your device"
                      : "MOV, MP4, M4V, WebM, MKV"}
                </small>
                <span className="primary">
                  <Plus />
                  {loading
                    ? "Opening…"
                    : audio
                      ? "Choose audio"
                      : editing
                        ? "New project"
                        : "Choose video"}
                </span>
                <input
                  aria-label="Choose file"
                  type="file"
                  accept={
                    editing ? "video/*,image/*" : audio ? "audio/*" : "video/*"
                  }
                  multiple={editing}
                  onChange={(e) => {
                    void pickFiles(Array.from(e.target.files ?? []));
                    e.target.value = "";
                  }}
                />
              </label>
            ) : (
              <>
                <div className="row file">
                  {audio ? <FileAudio /> : <Film />}
                  <div>
                    {file.name}
                    <small>{formatFileSize(file.size)}</small>
                  </div>
                  <button aria-label="Remove file" onClick={reset}>
                    <X />
                  </button>
                </div>
              </>
            )}
            {!editing && (
              <div className="row quality">
                <SlidersHorizontal />
                Audio quality
                {format === "MP3" ? (
                  <Select
                    label="Audio quality"
                    value={quality}
                    options={rates}
                    set={setRate}
                  />
                ) : (
                  <span>PCM 16-bit</span>
                )}
              </div>
            )}
            {file && !busy && (
              <button
                className="primary full"

                onClick={run}
              >
                {"Convert to " + format}
                <ArrowRight />
              </button>
            )}
          </fieldset>
          {busy && (
            <div className="exportStatus">
              <strong>{stage}</strong>
              <div className="row">
                <progress max="100" value={progress} />
                {progress ? progress + "%" : "Preparing…"}
                <button
                  onClick={() => {
                    cancel.current?.abort();
                    worker.current?.terminate();
                    worker.current = null;
                    report(undefined);
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
          {result && (
            <div className="result">
              <Check />
              <h2>{result.file.name}</h2>
              {editing ? (
                <video playsInline controls src={result.url} />
              ) : (
                <audio controls src={result.url} />
              )}
              <a
                className="primary"
                href={result.url}
                download={result.file.name}
              >
                <Download />
                Download
              </a>
              {navigator.canShare?.({ files: [result.file] }) && (
                <button
                  onClick={() =>
                    navigator.share({ files: [result.file] }).catch(() => {})
                  }
                >
                  <Share />
                  Share
                </button>
              )}
              <button onClick={() => finish(undefined)}>
                Back to {editing ? "editor" : "converter"}
              </button>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
        </article>
        {editing && !active && history.length > 0 && (
          <section className="recents">
            <h2>Recent exports</h2>
            {history.slice(0, 3).map(({ file, url }) => (
              <a key={url} download={file.name} href={url}>
                {file.type.startsWith("video") ? <Film /> : <Music2 />}
                <span>{file.name}</span>
                <small>{formatFileSize(file.size)}</small>
                <Download />
              </a>
            ))}
          </section>
        )}
        <footer>
          <ShieldCheck />
          Your files stay on your device
        </footer>
      </main>
      {!active && (
        <nav>
          {[true, false].map((editor) => {
            const Icon = editor ? Clapperboard : ArrowRightLeft;
            return (
              <button
                key={String(editor)}
                disabled={busy || loading}
                aria-pressed={editor === editing}
                onClick={() => {
                  if (editor === editing) return;
                  if (editor && file && !audio && !result && !mix.tracks.length)
                    void importTracks([file], true, 0)
                      .then((tracks) => {
                        session.current = new EditSession();
                        setMix({ size, tracks });
                        open(true);
                      })
                      .catch(() => warn("Cannot preview this file."));
                  reset();
                  source("Video");
                  mode(editor);
                  warn("");
                }}
              >
                <Icon />
                {editor ? "Video editor" : "Converter"}
              </button>
            );
          })}
        </nav>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
