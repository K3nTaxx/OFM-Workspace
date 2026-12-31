// Avant l'envoi d'une photo ou d'une vidéo : on retire le lieu de prise de vue (un iPhone écrit la position GPS dans
// chaque fichier) et on fabrique une petite image d'aperçu. La qualité du fichier ne change pas.
import type { ReadyFile } from "./types"

const THUMB_SIDE = 480

export function kindOf(file: File): ReadyFile["kind"] {
  if (file.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|hei[cf]|avif)$/i.test(file.name)) return "photo"
  if (file.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(file.name)) return "video"
  return "file"
}

const ascii = (b: Uint8Array, at: number, n = 4) => String.fromCharCode(...b.subarray(at, at + n))

/** Sens de la photo (1 à 8), écrit dans le bloc Exif qu'on s'apprête à retirer. */
function orientationIn(exif: Uint8Array): number {
  const v = new DataView(exif.buffer, exif.byteOffset, exif.byteLength)
  if (exif.length < 14 || ascii(exif, 0) !== "Exif") return 1
  const little = v.getUint16(6) === 0x4949
  const dir = 6 + v.getUint32(10, little)
  if (dir + 2 > exif.length) return 1
  const n = v.getUint16(dir, little)
  for (let i = 0; i < n; i++) {
    const at = dir + 2 + i * 12
    if (at + 12 > exif.length) break
    if (v.getUint16(at, little) === 0x0112) return v.getUint16(at + 8, little)
  }
  return 1
}

/** Un bloc Exif qui ne dit que le sens de la photo. */
const orientationOnly = (value: number) =>
  new Uint8Array([0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0])

/** JPEG : retire les blocs Exif, XMP et IPTC (lieu, date, appareil) sans toucher à l'image. */
export async function cleanJpeg(file: Blob): Promise<Blob> {
  const b = new Uint8Array(await file.arrayBuffer())
  if (b[0] !== 0xff || b[1] !== 0xd8) return file
  const keep: Uint8Array<ArrayBuffer>[] = []
  let orientation = 1
  let at = 2
  while (at + 4 <= b.length && b[at] === 0xff) {
    const marker = b[at + 1]
    if (marker === 0xda) break
    const end = at + 2 + ((b[at + 2] << 8) | b[at + 3])
    if (end <= at + 2 || end > b.length) return file
    if (marker === 0xe1) orientation = Math.max(orientation, orientationIn(b.subarray(at + 4, end)))
    else if (marker !== 0xed) keep.push(b.slice(at, end))
    at = end
  }
  return new Blob([b.slice(0, 2), ...(orientation > 1 && orientation < 9 ? [orientationOnly(orientation)] : []), ...keep, b.slice(at)], { type: "image/jpeg" })
}

/** MP4 et MOV : les blocs d'informations (lieu, appareil) sont vidés sur place, l'image et le son ne bougent pas. */
export async function cleanVideo(file: Blob): Promise<Blob> {
  const read = async (from: number, n: number) => new DataView(await file.slice(from, from + n).arrayBuffer())
  let at = 0
  while (at + 8 <= file.size) {
    const h = await read(at, 16)
    if (h.byteLength < 8) return file
    const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7))
    let size = h.getUint32(0)
    if (size === 1 && h.byteLength >= 16) size = Number(h.getBigUint64(8))
    if (size === 0) size = file.size - at
    if (size < 8 || !/^[\w ©]{4}$/.test(type)) return file
    if (type === "moov") {
      if (size > 80_000_000) return file
      const moov = new Uint8Array(await file.slice(at, at + size).arrayBuffer())
      const wipe = (from: number, to: number) => {
        let p = from
        while (p + 8 <= to) {
          const len = new DataView(moov.buffer).getUint32(p)
          if (len < 8 || p + len > to) return
          const name = ascii(moov, p + 4)
          if (name === "trak") wipe(p + 8, p + len)
          else if (name === "udta" || name === "meta") {
            moov.set([0x66, 0x72, 0x65, 0x65], p + 4) // « free » : bloc à ignorer
            moov.fill(0, p + 8, p + len)
          }
          p += len
        }
      }
      wipe(8, moov.length)
      return new Blob([file.slice(0, at), moov, file.slice(at + size)], { type: file.type || "video/mp4" })
    }
    at += size
  }
  return file
}

function draw(source: CanvasImageSource, w: number, h: number, side: number, quality: number): Promise<Blob | null> {
  const ratio = Math.min(1, side / Math.max(w, h))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(w * ratio))
  canvas.height = Math.max(1, Math.round(h * ratio))
  const ctx = canvas.getContext("2d")
  if (!ctx) return Promise.resolve(null)
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality))
}

const within = <T>(ms: number, p: Promise<T>): Promise<T | null> => Promise.race([p, new Promise<null>((r) => window.setTimeout(() => r(null), ms))])

async function videoFrame(blob: Blob) {
  const url = URL.createObjectURL(blob)
  const video = document.createElement("video")
  video.muted = true
  video.playsInline = true
  video.preload = "auto"
  try {
    const ready = new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve()
      video.onerror = () => reject(new Error("Vidéo non lue"))
    })
    video.src = url
    video.load()
    if ((await within(8000, ready.then(() => true))) === null) return null
    const seconds = Number.isFinite(video.duration) ? video.duration : null
    const seeked = new Promise<boolean>((resolve) => (video.onseeked = () => resolve(true)))
    video.currentTime = Math.min(1, (seconds ?? 2) / 3)
    await within(4000, seeked)
    const { videoWidth: width, videoHeight: height } = video
    return { thumb: width ? await draw(video, width, height, THUMB_SIDE, 0.78) : null, width: width || null, height: height || null, seconds }
  } catch {
    return null
  } finally {
    video.removeAttribute("src")
    video.load()
    URL.revokeObjectURL(url)
  }
}

export async function prepare(file: File): Promise<ReadyFile> {
  const kind = kindOf(file)
  const base: ReadyFile = { blob: file, thumb: null, name: file.name || "fichier", mime: file.type || "application/octet-stream", kind, width: null, height: null, seconds: null }
  if (kind === "photo") {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null)
    const size = bitmap ? { width: bitmap.width, height: bitmap.height, thumb: await draw(bitmap, bitmap.width, bitmap.height, THUMB_SIDE, 0.8) } : { width: null, height: null, thumb: null }
    if (/jpe?g/i.test(file.type) || /\.jpe?g$/i.test(file.name)) return { ...base, ...size, blob: await cleanJpeg(file), mime: "image/jpeg" }
    // HEIC : converti en JPEG quand l'appareil sait le lire, pour que tout le monde puisse l'ouvrir
    if (bitmap && /hei[cf]/i.test(file.type + file.name)) {
      const jpeg = await draw(bitmap, bitmap.width, bitmap.height, 8000, 0.95)
      if (jpeg) return { ...base, ...size, blob: jpeg, mime: "image/jpeg", name: base.name.replace(/\.hei[cf]$/i, ".jpg") }
    }
    return { ...base, ...size }
  }
  if (kind === "video") {
    const blob = /\.webm$/i.test(file.name) ? file : await cleanVideo(file)
    return { ...base, blob, mime: file.type || "video/mp4", ...((await videoFrame(blob)) ?? {}) }
  }
  return base
}
