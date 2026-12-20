"use client";

import { MAX_UPLOAD_BYTES } from "./media";

/** Size we aim for, leaving headroom under the bucket limit for container overhead and encoder drift. */
const TARGET_BYTES = MAX_UPLOAD_BYTES * 0.85;
const AUDIO_BITRATE = 128_000;
const MAX_VIDEO_BITRATE = 8_000_000;
const MIN_VIDEO_BITRATE = 350_000;
const PLAYABLE_CODECS = ["avc", "vp8", "vp9", "av1"];
const MP4_AUDIO = ["aac", "mp3", "opus"];
const SAFE_MIMES = ["video/mp4", "video/webm"];

export class VideoPrepError extends Error {}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
const mp4Name = (name: string) => `${name.replace(/\.[^.]+$/, "") || "video"}.mp4`;

/**
 * Returns a file that fits in mib_media and plays everywhere: the original when it already does,
 * otherwise an H.264/AAC MP4 re-encoded on the device (WebCodecs) at a bitrate sized for the limit.
 */
export async function prepareVideo(file: File, onProgress: (p: number) => void): Promise<File> {
  const fits = file.size <= MAX_UPLOAD_BYTES;
  if (typeof VideoEncoder === "undefined" || typeof VideoDecoder === "undefined") {
    if (fits && SAFE_MIMES.concat("video/quicktime").includes(file.type)) return file;
    throw new VideoPrepError("Browserul acesta nu poate comprima video. Folosește Chrome actualizat sau aplicația MIB.");
  }

  const mb = await import("mediabunny");
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const video = await input.getPrimaryVideoTrack().catch(() => null);
    if (!video) throw new VideoPrepError("Fișierul nu conține video sau formatul nu e recunoscut.");
    const audio = await input.getPrimaryAudioTrack();
    const codec = video.codec ?? "";

    if (fits && SAFE_MIMES.includes(file.type) && PLAYABLE_CODECS.includes(codec)) return file;

    const duration = await input.computeDuration();
    if (!duration || !Number.isFinite(duration)) throw new VideoPrepError("Nu pot citi durata clipului.");

    const audioOptions = !audio
      ? undefined
      : audio.codec && MP4_AUDIO.includes(audio.codec)
        ? {}
        : {
            codec: (await mb.getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 2, sampleRate: 48000, quality: new mb.Quality({ bitrate: AUDIO_BITRATE }) })) ?? undefined,
            numberOfChannels: 2,
            quality: new mb.Quality({ bitrate: AUDIO_BITRATE }),
          };
    if (audioOptions && "codec" in audioOptions && !audioOptions.codec) {
      throw new VideoPrepError("Telefonul nu poate codifica sunetul clipului.");
    }

    const run = async (scale: number): Promise<File> => {
      // Remux only: small H.264 clips in a .mov/.3gp container just need an MP4 wrapper.
      const remux = fits && codec === "avc" && scale === 1;
      let videoOptions: import("mediabunny").ConversionVideoOptions = {};
      if (!remux) {
        const budget = (TARGET_BYTES * 8 * scale) / duration - (audio ? AUDIO_BITRATE : 0);
        const bitrate = Math.round(Math.min(MAX_VIDEO_BITRATE, budget));
        if (bitrate < MIN_VIDEO_BITRATE) {
          throw new VideoPrepError(`Clipul e prea lung (${Math.round(duration / 60)} min) ca să încapă în ${MAX_UPLOAD_BYTES / 1024 / 1024} MB. Taie-l mai scurt.`);
        }
        const maxShort = bitrate >= 3_500_000 ? 1080 : bitrate >= 1_500_000 ? 720 : 540;
        const w = video.displayWidth;
        const h = video.displayHeight;
        const k = Math.min(1, maxShort / Math.min(w, h));
        const size = { width: even(w * k), height: even(h * k) };
        if (!(await mb.canEncodeVideo("avc", { ...size, quality: new mb.Quality({ bitrate }) }))) {
          throw new VideoPrepError("Telefonul nu poate comprima acest clip. Exportă-l din editor la 720p și încearcă din nou.");
        }
        videoOptions = { codec: "avc", ...size, fit: "fill", quality: new mb.Quality({ bitrate }), forceTranscode: true, frameRate: 30 };
      }

      const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
      const conversion = await mb.Conversion.init({ input, output, tracks: "primary", video: videoOptions, audio: audioOptions, showWarnings: false });
      if (!conversion.isValid) throw new VideoPrepError("Formatul acestui clip nu poate fi convertit pe telefon.");
      conversion.onProgress = (p) => onProgress(Math.min(1, p));
      await conversion.execute();
      const buffer = output.target.buffer;
      if (!buffer) throw new VideoPrepError("Conversia nu a produs niciun fișier.");
      return new File([buffer], mp4Name(file.name), { type: "video/mp4" });
    };

    let result = await run(1);
    if (result.size > MAX_UPLOAD_BYTES) result = await run((0.8 * MAX_UPLOAD_BYTES) / result.size);
    if (result.size > MAX_UPLOAD_BYTES) throw new VideoPrepError("Clipul comprimat tot depășește limita. Taie-l mai scurt.");
    return result;
  } finally {
    input.dispose();
  }
}
