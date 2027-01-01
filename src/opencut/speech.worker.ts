// Adapted from OpenCut services/transcription/worker.ts and lib/transcription/caption.ts (MIT).
import { pipeline, env } from "@huggingface/transformers";
import wasm from "../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.wasm?url";
import mjs from "../../node_modules/@huggingface/transformers/dist/ort-wasm-simd-threaded.jsep.mjs?url";
import type { Cue } from "../tracks";
env.allowLocalModels = false;
const backend = env.backends.onnx.wasm!;
backend.numThreads = 1;
backend.wasmPaths = {
  wasm: new URL(wasm, self.location.href).href,
  mjs: new URL(mjs, self.location.href).href,
};
self.onmessage = async ({
  data,
}: {
  data: { audio: Float32Array; language: string };
}) => {
  try {
    const files = new Map<string, number>();
    const transcribe = await pipeline(
      "automatic-speech-recognition",
      "Xenova/whisper-tiny",
      {
        dtype: "q8",
        device: "wasm",
        progress_callback(info) {
          if (info.status === "progress") {
            files.set(info.file, info.loaded);
            self.postMessage({
              status:
                "Loading model · " +
                Math.round(
                  [...files.values()].reduce((a, b) => a + b, 0) / 1e6,
                ) +
                " MB",
            });
          }
        },
      },
    );
    self.postMessage({ status: "Transcribing on device…" });
    const result = await transcribe(data.audio, {
      language: data.language || undefined,
      task: "transcribe",
      return_timestamps: true,
      chunk_length_s: 28,
      stride_length_s: 4,
    });
    const output = Array.isArray(result) ? result[0] : result;
    const duration = data.audio.length / 16000;
    const cues: Cue[] = [];
    let globalEndTime = 0;
    const segments = output.chunks?.length
      ? output.chunks
      : [{ timestamp: [0, duration], text: output.text }];
    for (const [index, segment] of segments.entries()) {
      const text = segment.text.trim();
      if (!text) continue;
      const start = Math.max(globalEndTime, segment.timestamp[0] ?? 0);
      const end = Math.min(
        duration,
        segment.timestamp[1] ?? segments[index + 1]?.timestamp[0] ?? duration,
      );
      if (end <= start) continue;
      const chinese = /[\u3400-\u9fff]/u.test(text);
      const words = chinese ? Array.from(text) : text.split(/\s+/);
      const count = chinese ? 16 : 7;
      for (let i = 0; i < words.length; i += count) {
        const chunk = words.slice(i, i + count);
        const at = (n: number) => start + ((end - start) * n) / words.length;
        globalEndTime = at(i + chunk.length);
        cues.push({
          text: chunk.join(chinese ? "" : " "),
          start: at(i),
          end: globalEndTime,
        });
      }
    }
    self.postMessage({ cues });
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
