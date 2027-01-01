import { parts, schedule } from "./sound";
import type { Track, Cue } from "./tracks";
export async function recognize(
  t: Track,
  language: string,
  signal: AbortSignal,
  status: (v: string) => void,
) {
  const [from, to] = t.trim;
  const ctx = new OfflineAudioContext(1, Math.ceil((to - from) * 16000), 16000);
  let found = false;
  for await (const part of parts(t, from, to)) {
    signal.throwIfAborted();
    schedule(
      ctx,
      ctx.destination,
      t,
      part,
      -t.start,
      t.start,
      t.start + to - from,
    );
    found = true;
  }
  if (!found) throw Error("No sound in this clip.");
  const audio = (await ctx.startRendering()).getChannelData(0).slice();
  signal.throwIfAborted();
  if (!audio.some((x) => Math.abs(x) > 0.002))
    throw Error("The selected range is silent.");
  status("Loading Whisper…");
  const worker = new Worker(
    new URL("./opencut/speech.worker.ts", import.meta.url),
    { type: "module" },
  );
  try {
    return await new Promise<Cue[]>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
      worker.onerror = (e) =>
        reject(Error(e.message || "Unable to load speech engine"));
      worker.onmessage = ({ data }) => {
        if (data.status) status(data.status);
        if (data.error) reject(Error(data.error));
        if (data.cues)
          resolve(
            data.cues.map((c: Cue) => ({
              ...c,
              start: c.start + from,
              end: c.end + from,
            })),
          );
      };
      worker.postMessage({ audio, language }, [audio.buffer]);
    });
  } finally {
    worker.terminate();
  }
}
