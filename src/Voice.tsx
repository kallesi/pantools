import { useRef, useState, useEffect } from "react";
import { Mic, Square } from "lucide-react";
import type { Transport } from "./Player";
export function Voice({
  clock,
  add,
}: {
  clock: Transport;
  add: (files: File[], video: boolean) => Promise<void>;
}) {
  const addCurrent = useRef(add);
  addCurrent.current = add;
  const recorder = useRef<MediaRecorder | null>(null);
  const [status, set] = useState("");
  const [error, warn] = useState("");
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      const r = recorder.current;
      if (r) {
        r.onstop = null;
        if (r.state !== "inactive") r.stop();
        r.stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);
  async function start() {
    clock.pause();
    set("Waiting for microphone…");
    warn("");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!live.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const r = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.current = r;
      const at = clock.time;
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      r.onstop = () => {
        r.stream.getTracks().forEach((t) => t.stop());
        recorder.current = null;
        set("");
        if (!chunks.length) {
          warn("No audio recorded.");
          return;
        }
        clock.seek(at);
        const type = r.mimeType || chunks[0].type;
        void addCurrent.current(
          [
            new File(
              chunks,
              "Voiceover." + (type.includes("mp4") ? "m4a" : "webm"),
              { type },
            ),
          ],
          false,
        );
      };
      r.start();
      set("Recording");
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      warn("Microphone unavailable. Check your browser permissions.");
      set("");
    }
  }
  return (
    <>
      <p>
        Record a voice track at the current playhead. Closing this panel
        discards the recording.
      </p>
      <div className="toolRow">
        {status === "Recording" ? (
          <button className="action" onClick={() => recorder.current?.stop()}>
            <Square />
            Stop and add
          </button>
        ) : (
          <button disabled={!!status} onClick={start}>
            <Mic />
            {status || "Start recording"}
          </button>
        )}
      </div>
      {error && <p>{error}</p>}
    </>
  );
}
