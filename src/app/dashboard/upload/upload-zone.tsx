"use client";

import { CheckCircle2, CloudUpload, Film, ImageIcon, Loader2, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui";
import { createPost } from "@/lib/actions/posts";
import {
  extensionFor,
  formatBytes,
  isVideoFile,
  MAX_SOURCE_VIDEO_BYTES,
  MAX_UPLOAD_BYTES,
  mediaTypeFor,
  UPLOAD_ACCEPT_ATTR,
  videoNeedsPrep,
} from "@/lib/media";
import type { MediaType } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/client";
import { MEDIA_BUCKET, SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase/env";

const REDIRECT_MS = 2000;

type Status = "ready" | "converting" | "uploading" | "saving" | "done" | "error";
type Item = {
  id: string;
  file: File;
  type: MediaType;
  preview: string;
  caption: string;
  status: Status;
  progress: number;
  /** Will be compressed / converted to MP4 on the device before upload. */
  compress: boolean;
  error?: string;
};

/** Compresses or rewraps videos that are too big or won't play everywhere; small playable files pass through. */
async function readyFile(item: Item, onProgress: (p: number) => void): Promise<File> {
  if (item.type !== "video") return item.file;
  const { prepareVideo } = await import("@/lib/video-compress");
  try {
    return await prepareVideo(item.file, onProgress);
  } catch (e) {
    if (!item.compress) return item.file;
    throw e;
  }
}

/** Upload straight to Storage (RLS: own folder, publisher roles) with progress reporting. */
function uploadWithProgress(path: string, file: File, token: string, onProgress: (p: number) => void) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const encoded = path.split("/").map(encodeURIComponent).join("/");
    xhr.open("POST", `${SUPABASE_URL}/storage/v1/object/${MEDIA_BUCKET}/${encoded}`);
    xhr.setRequestHeader("authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", SUPABASE_KEY);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("cache-control", "max-age=31536000");
    xhr.setRequestHeader("content-type", file.type);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let message = `Eroare ${xhr.status}`;
      try {
        message = JSON.parse(xhr.responseText).message ?? message;
      } catch {}
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error("Conexiune întreruptă."));
    xhr.send(file);
  });
}

export function UploadZone({ userId }: { userId: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [rejected, setRejected] = useState<string[]>([]);
  const [isPublic, setIsPublic] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState(0);
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef(items);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => () => itemsRef.current.forEach((i) => URL.revokeObjectURL(i.preview)), []);

  const update = (id: string, patch: Partial<Item>) => setItems((list) => list.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const addFiles = useCallback((files: FileList | File[]) => {
    const accepted: Item[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      const type = mediaTypeFor(file.type) ?? (isVideoFile(file) ? "video" : null);
      if (!type) errors.push(`${file.name}: format neacceptat`);
      else if (type === "image" && file.size > MAX_UPLOAD_BYTES) errors.push(`${file.name}: depășește ${formatBytes(MAX_UPLOAD_BYTES)}`);
      else if (file.size > MAX_SOURCE_VIDEO_BYTES) errors.push(`${file.name}: depășește ${formatBytes(MAX_SOURCE_VIDEO_BYTES)}`);
      else
        accepted.push({
          id: crypto.randomUUID(),
          file,
          type,
          preview: URL.createObjectURL(file),
          caption: "",
          status: "ready",
          progress: 0,
          compress: type === "video" && videoNeedsPrep(file),
        });
    }
    setRejected(errors);
    setPublished(0);
    setItems((list) => [...list.filter((i) => i.status !== "done"), ...accepted]);
  }, []);

  const remove = (id: string) =>
    setItems((list) => {
      const item = list.find((i) => i.id === id);
      if (item) URL.revokeObjectURL(item.preview);
      return list.filter((i) => i.id !== id);
    });

  async function publishAll() {
    const pending = items.filter((i) => i.status === "ready" || i.status === "error");
    if (!pending.length) return;
    setBusy(true);
    const { data } = await createClient().auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setRejected(["Sesiunea a expirat. Autentifică-te din nou."]);
      setBusy(false);
      return;
    }
    // Compression can take minutes on a phone; keep the screen on so the WebView isn't paused.
    const wakeLock = await navigator.wakeLock?.request("screen").catch(() => null);
    const doneIds: string[] = [];
    for (const item of pending) {
      update(item.id, { status: item.type === "video" ? "converting" : "uploading", progress: 0, error: undefined });
      try {
        const file = await readyFile(item, (progress) => update(item.id, { progress }));
        const path = `${userId}/${Date.now()}-${crypto.randomUUID()}.${extensionFor(file.type)}`;
        update(item.id, { status: "uploading", progress: 0 });
        await uploadWithProgress(path, file, token, (progress) => update(item.id, { progress }));
        update(item.id, { status: "saving", progress: 1 });
        const result = await createPost({ storagePath: path, mime: file.type, caption: item.caption, isPublic });
        if (!result.ok) throw new Error(result.error);
        update(item.id, { status: "done" });
        doneIds.push(item.id);
      } catch (e) {
        update(item.id, { status: "error", error: e instanceof Error ? e.message : "Eroare necunoscută." });
      }
    }
    await wakeLock?.release().catch(() => {});
    setBusy(false);
    if (!doneIds.length) return;
    setPublished((n) => n + doneIds.length);
    // Show the "Publicat" state briefly, then clear the published files and captions.
    setTimeout(() => {
      itemsRef.current.filter((i) => doneIds.includes(i.id)).forEach((i) => URL.revokeObjectURL(i.preview));
      setItems((list) => list.filter((i) => !doneIds.includes(i.id)));
      if (pending.length === doneIds.length) setIsPublic(true);
    }, 1200);
  }

  useEffect(() => {
    if (!published) return;
    const timer = setTimeout(() => router.push("/feed"), REDIRECT_MS);
    return () => clearTimeout(timer);
  }, [published, router]);

  function resetForm() {
    itemsRef.current.forEach((i) => URL.revokeObjectURL(i.preview));
    setItems([]);
    setRejected([]);
    setIsPublic(true);
    setPublished(0);
  }

  function postAgain() {
    resetForm();
    inputRef.current?.click();
  }

  function close() {
    resetForm();
    if (window.history.length > 1) router.back();
    else router.push("/feed");
  }

  const pendingCount = items.filter((i) => i.status === "ready" || i.status === "error").length;

  return (
    <div className="space-y-6">
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addFiles(e.dataTransfer.files);
        }}
        className={`glass group flex cursor-pointer flex-col items-center justify-center gap-4 rounded-3xl border-2 border-dashed p-10 text-center transition sm:p-14 ${
          dragging ? "border-neon-green bg-neon-green/5" : "border-white/15 hover:border-neon-orange/60 hover:shadow-neon"
        }`}
      >
        <span
          className={`flex size-16 items-center justify-center rounded-2xl transition ${
            dragging ? "bg-neon-green/15 text-neon-green" : "bg-neon-orange/10 text-neon-orange group-hover:scale-110"
          }`}
        >
          <CloudUpload className="size-8" />
        </span>
        <div>
          <p className="font-display text-xl font-bold">{dragging ? "Eliberează pentru a adăuga" : "Trage fișierele aici"}</p>
          <p className="mt-1 text-sm text-white/50">sau apasă pentru a alege din dispozitiv</p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={UPLOAD_ACCEPT_ATTR}
          multiple
          hidden
          data-testid="upload-input"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {rejected.length > 0 && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {rejected.map((r) => (
            <p key={r} className="flex items-center gap-2">
              <TriangleAlert className="size-4 shrink-0" /> {r}
            </p>
          ))}
        </div>
      )}

      {published > 0 && (
        <div className="relative overflow-hidden rounded-3xl border border-neon-green/40 bg-neon-green/10 p-6 text-center sm:p-8" role="status" data-testid="upload-success">
          <button type="button" onClick={close} aria-label="Închide" className="absolute right-3 top-3 rounded-full p-2 text-white/70 transition hover:bg-white/10 hover:text-white" data-testid="upload-close">
            <X className="size-5" />
          </button>
          <CheckCircle2 className="mx-auto size-12 text-neon-green" />
          <p className="mt-3 font-display text-xl font-bold text-neon-green">
            {published === 1 ? "Postarea a fost publicată!" : `${published} postări au fost publicate!`}
          </p>
          <p className="mt-1 text-sm text-white/60">Te ducem în AcroMib în câteva secunde…</p>
          <div className="mt-5 flex flex-col justify-center gap-3 sm:flex-row">
            <Button onClick={postAgain} data-testid="upload-again">
              <RotateCcw className="size-4" /> Postează din nou
            </Button>
            <ButtonLink href="/feed" variant="ghost">
              Vezi în AcroMib
            </ButtonLink>
          </div>
          <div className="absolute inset-x-0 bottom-0 h-1 origin-left animate-[shrink_2s_linear_forwards] bg-neon-green/70" />
        </div>
      )}

      {items.length > 0 && (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => (
              <li key={item.id} className="glass overflow-hidden rounded-2xl">
                <div className="relative aspect-[4/5] bg-black">
                  {item.type === "video" ? (
                    <video src={item.preview} muted playsInline loop autoPlay className="size-full object-cover" />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                    <img src={item.preview} alt={item.file.name} className="size-full object-cover" />
                  )}
                  <span className="theme-dark absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-xs backdrop-blur">
                    {item.type === "video" ? <Film className="size-3.5" /> : <ImageIcon className="size-3.5" />}
                    {formatBytes(item.file.size)}
                  </span>
                  {item.compress && item.status === "ready" && (
                    <span className="theme-dark absolute bottom-3 left-3 rounded-full bg-neon-orange/90 px-2.5 py-1 text-xs font-semibold text-black">
                      Se va comprima automat
                    </span>
                  )}
                  {(item.status === "ready" || item.status === "error") && !busy && (
                    <button
                      type="button"
                      onClick={() => remove(item.id)}
                      className="theme-dark absolute right-3 top-3 rounded-full bg-black/60 p-1.5 text-white/80 backdrop-blur hover:text-white"
                      aria-label="Elimină"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                  {(item.status === "converting" || item.status === "uploading" || item.status === "saving") && (
                    <div className="theme-dark absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 backdrop-blur-sm">
                      <Loader2 className="size-8 animate-spin text-neon-orange" />
                      <p className="text-sm font-semibold">
                        {item.status === "saving"
                          ? "Se publică…"
                          : `${item.status === "converting" ? "Se optimizează" : "Se încarcă"} ${Math.round(item.progress * 100)}%`}
                      </p>
                      <div className="h-1.5 w-2/3 overflow-hidden rounded-full bg-white/10">
                        <div className={`h-full transition-[width] ${item.status === "converting" ? "bg-neon-green" : "bg-neon-orange"}`} style={{ width: `${item.progress * 100}%` }} />
                      </div>
                    </div>
                  )}
                  {item.status === "done" && (
                    <div className="theme-dark absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 backdrop-blur-sm">
                      <CheckCircle2 className="size-10 text-neon-green" />
                      <p className="text-sm font-semibold text-neon-green">Publicat</p>
                    </div>
                  )}
                </div>
                <div className="space-y-2 p-3">
                  <textarea
                    value={item.caption}
                    onChange={(e) => update(item.id, { caption: e.target.value })}
                    disabled={item.status !== "ready" && item.status !== "error"}
                    maxLength={2200}
                    rows={2}
                    placeholder="Descriere (opțional)…"
                    className="w-full resize-none rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm outline-none placeholder:text-white/30 focus:border-neon-orange/70 disabled:opacity-60"
                  />
                  {item.error && <p className="text-xs text-red-300">{item.error}</p>}
                </div>
              </li>
            ))}
          </ul>

          <div className="glass sticky bottom-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4">
            <label className="flex cursor-pointer items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                disabled={busy}
                className="size-4 accent-[var(--color-neon-green)]"
              />
              <span>
                Public <span className="text-white/50">— apare și pe pagina principală, nu doar în AcroMib</span>
              </span>
            </label>
            <div className="flex items-center gap-3">
              <Button onClick={publishAll} disabled={busy || pendingCount === 0}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <CloudUpload className="size-4" />}
                {busy ? "Se încarcă…" : `Publică ${pendingCount || ""}`.trim()}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
