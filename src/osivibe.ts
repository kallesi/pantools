// Adapted from JemaOS/osivibe, src/utils/helpers.ts and ffmpeg.ts
// Copyright (c) 2025 Jema Technology. MIT, see public/OSIVIBE-LICENSE.txt.
export function formatTimeWithMs(seconds: number): string {
  if (Number.isNaN(seconds) || seconds < 0) return "00:00:00";

  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 100 + 1e-8);

  return `${minutes.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}.${ms.toString().padStart(2, "0")}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return "0 B";

  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return (
    Number.parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i]
  );
}

export function getFileType(
  file: File,
): "video" | "audio" | "image" | "unknown" {
  const mimeType = file.type.toLowerCase();

  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  if (mimeType.startsWith("image/")) return "image";

  // Check by extension
  const ext = file.name.split(".").pop()?.toLowerCase();

  const videoExtensions = ["mp4", "webm", "mov", "avi", "mkv", "m4v"];
  const audioExtensions = ["mp3", "wav", "ogg", "aac", "m4a", "flac"];
  const imageExtensions = ["jpg", "jpeg", "png", "gif", "webp", "svg"];

  if (ext && videoExtensions.includes(ext)) return "video";
  if (ext && audioExtensions.includes(ext)) return "audio";
  if (ext && imageExtensions.includes(ext)) return "image";

  return "unknown";
}

// Reuse one decoder across the filmstrip instead of opening a file per frame.
export function filmstrip(file: File, update: (frames: string[]) => void) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;
  // WebKit can return black pixels for a detached video even after seeked.
  video.setAttribute("aria-hidden", "true");
  video.style.cssText =
    "position:fixed;top:0;left:0;width:2px;height:2px;opacity:0.01;pointer-events:none";
  document.body.append(video);
  const canvas = document.createElement("canvas");
  canvas.width = 108;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  const frames: string[] = [];
  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    video.onloadeddata = video.onseeked = video.onerror = null;
    video.removeAttribute("src");
    video.load();
    video.remove();
    URL.revokeObjectURL(url);
  };
  const timer = setTimeout(cleanup, 12000);
  function seek() {
    if (!Number.isFinite(video.duration) || frames.length >= 8)
      return cleanup();
    video.currentTime = ((frames.length + 0.5) * video.duration) / 8;
  }
  video.onloadeddata = seek;
  video.onerror = cleanup;
  video.onseeked = () => {
    // WebKit can fire seeked before the decoded frame is ready for drawImage.
    requestAnimationFrame(() => requestAnimationFrame(capture));
  };
  function capture() {
    if (closed) return;
    if (!ctx || !video.videoWidth) return cleanup();
    const scale = Math.max(
      canvas.width / video.videoWidth,
      canvas.height / video.videoHeight,
    );
    const w = video.videoWidth * scale,
      h = video.videoHeight * scale;
    ctx.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    frames.push(canvas.toDataURL("image/jpeg", 0.75));
    update([...frames]);
    seek();
  }
  video.src = url;
  return cleanup;
}
