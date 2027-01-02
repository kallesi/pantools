import { rate, sourceTime, projectTime, opacity, fades } from "./effects";
import { Input, ALL_FORMATS, BlobSource, AudioBufferSink } from "mediabunny";
import { type Track, endOf } from "./tracks";

export function inputFor(file: File) {
  return new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
}
const cache = new WeakMap<File, Promise<AudioBuffer>>();
function decoded(file: File) {
  let pending = cache.get(file);
  if (!pending) {
    pending = file
      .arrayBuffer()
      .then((data) =>
        new OfflineAudioContext(2, 1, 48000).decodeAudioData(data),
      );
    cache.set(file, pending);
  }
  return pending;
}
export type Part = { buffer: AudioBuffer; timestamp: number };
// Read only the audio stream of camera files. Batch codec packets into larger
// buffers so the browser schedules a few nodes per second per track.
export async function* parts(
  track: Track,
  from: number,
  to: number,
): AsyncGenerator<Part> {
  const { file } = track;
  const input = inputFor(file);
  let emitted = false;
  try {
    if (
      !track.video &&
      file.type.startsWith("audio/") &&
      track.duration <= 90 &&
      file.size < 24e6
    ) {
      try {
        const buffer = await decoded(file);
        yield { buffer, timestamp: 0 };
        return;
      } catch {
        /* try the demuxer */
      }
    }
    const audio = await input.getPrimaryAudioTrack();
    if (!audio) {
      if (track.video) return;
      throw Error("No sound");
    }
    if (!(await audio.canDecode())) throw Error("Unsupported audio");
    let start = 0,
      frames = 0;
    const pending: AudioBuffer[] = [];
    function flush() {
      const first = pending[0];
      const buffer = new AudioBuffer({
        length: frames,
        numberOfChannels: first.numberOfChannels,
        sampleRate: first.sampleRate,
      });
      let offset = 0;
      for (const block of pending) {
        for (let i = 0; i < buffer.numberOfChannels; i++)
          buffer.copyToChannel(block.getChannelData(i), i, offset);
        offset += block.length;
      }
      pending.length = frames = 0;
      emitted = true;
      return { buffer, timestamp: start };
    }
    for await (const { buffer, timestamp } of new AudioBufferSink(
      audio,
    ).buffers(from, to)) {
      if (
        frames &&
        (frames >= buffer.sampleRate / 3 ||
          Math.abs(timestamp - start - frames / buffer.sampleRate) > 0.002 ||
          pending[0].numberOfChannels !== buffer.numberOfChannels)
      )
        yield flush();
      if (!frames) start = timestamp;
      pending.push(buffer);
      frames += buffer.length;
    }
    if (frames) yield flush();
  } catch (e) {
    if (emitted || file.size > 96e6 || track.duration > 300) throw e;
    yield { buffer: await decoded(file), timestamp: 0 };
  } finally {
    input.dispose();
  }
}

export function schedule(
  ctx: BaseAudioContext,
  output: AudioNode,
  t: Track,
  part: Part,
  origin: number,
  at: number,
  end: number,
) {
  const when = projectTime(t, part.timestamp);
  const begin = Math.max(t.start, at, when, ctx.currentTime - origin);
  const stop = Math.min(endOf(t), end, when + part.buffer.duration / rate(t));
  if (stop <= begin) return;
  const node = ctx.createBufferSource();
  node.buffer = part.buffer;
  node.playbackRate.value = rate(t);
  const { enter, exit } = fades(t, true);
  if (enter || exit) {
    const env = ctx.createGain();
    node.connect(env).connect(output);
    env.gain.setValueAtTime(
      opacity(t, begin, true),
      Math.max(0, origin + begin),
    );
    for (const time of [t.start + enter, endOf(t) - exit, stop]) {
      if (time > begin && time <= stop)
        env.gain.linearRampToValueAtTime(opacity(t, time, true), origin + time);
    }
  } else node.connect(output);
  node.start(
    Math.max(0, origin + begin),
    Math.max(0, (begin - when) * rate(t)),
    (stop - begin) * rate(t),
  );
  return node;
}

export class Mixer {
  private gains = new Map<number, GainNode>();
  private nodes = new Set<AudioBufferSourceNode>();
  private analysers = new Map<number, AnalyserNode>();
  private samples = new Float32Array(256);
  private token = 0;
  origin = 0;
  constructor(public ctx: AudioContext) {}
  level(id: number) {
    const meter = this.analysers.get(id);
    if (!meter) return 0;
    meter.getFloatTimeDomainData(this.samples);
    let peak = 0;
    for (const v of this.samples) peak = Math.max(peak, Math.abs(v));
    return Math.min(1, Math.sqrt(peak) * 1.6);
  }
  stop() {
    this.token++;
    for (const node of this.nodes) {
      node.stop();
      node.disconnect();
    }
    this.nodes.clear();
    for (const gain of this.gains.values()) gain.disconnect();
    this.gains.clear();
    for (const meter of this.analysers.values()) meter.disconnect();
    this.analysers.clear();
  }
  levels(tracks: Track[]) {
    for (const t of tracks) {
      const param = this.gains.get(t.id)?.gain;
      if (param)
        param.setTargetAtTime(
          t.audible ? t.gain : 0,
          this.ctx.currentTime,
          0.008,
        );
    }
  }
  async start(
    tracks: Track[],
    at: number,
    end: number,
    fail: (name: string) => void,
  ) {
    this.stop();
    const token = this.token;
    await this.ctx.resume();
    if (token !== this.token) return false;
    const streams = tracks
      .filter((t) => !t.still && endOf(t) > at && t.start < end)
      .map((t) => {
        const gain = this.ctx.createGain();
        gain.gain.value = t.audible ? t.gain : 0;
        const meter = this.ctx.createAnalyser();
        meter.fftSize = 256;
        gain.connect(meter).connect(this.ctx.destination);
        this.analysers.set(t.id, meter);
        this.gains.set(t.id, gain);
        const iter = parts(
          t,
          sourceTime(t, Math.max(at, t.start)),
          Math.min(t.trim[1], sourceTime(t, end)),
        );
        return { t, gain, iter };
      });
    const first = await Promise.all(
      streams.map(({ t, iter }) =>
        t.start < at + 0.5
          ? iter.next().catch(() => {
              if (token === this.token) fail(t.file.name);
              return null;
            })
          : undefined,
      ),
    );
    if (token !== this.token) {
      for (const { iter } of streams) void iter.return(undefined);
      return false;
    }
    this.origin = this.ctx.currentTime + 0.04 - at;
    const origin = this.origin;
    streams.forEach(async ({ t, gain, iter }, i) => {
      try {
        let item = first[i];
        if (item === null) return;
        while (token === this.token) {
          if (t.start > this.ctx.currentTime - origin + 1) {
            await new Promise((r) => setTimeout(r, 150));
            continue;
          }
          item ??= await iter.next();
          if (item.done || token !== this.token) break;
          const node = schedule(this.ctx, gain, t, item.value, origin, at, end);
          if (node) {
            this.nodes.add(node);
            node.onended = () => this.nodes.delete(node);
          }
          const until = projectTime(
            t,
            item.value.timestamp + item.value.buffer.duration,
          );
          while (
            token === this.token &&
            until > this.ctx.currentTime - origin + 1
          )
            await new Promise((r) => setTimeout(r, 150));
          item = undefined;
        }
      } catch {
        if (token === this.token) fail(t.file.name);
      } finally {
        await iter.return(undefined);
      }
    });
    return true;
  }
}
