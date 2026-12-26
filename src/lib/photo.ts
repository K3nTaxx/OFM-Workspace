// Photo d'un profil : réduite et recadrée sur l'appareil avant l'envoi. Repasser par une image neuve retire aussi tout
// ce que le fichier d'origine cache (lieu et date de la prise de vue, modèle du téléphone).

/** Les deux images gardées pour un profil : la photo entière et le visage cadré (rond des cartes). */
export interface Photo {
  full: Blob
  face: Blob
}

/** Carré choisi dans l'image, en pixels de l'image : son centre et son côté. */
export interface Crop {
  cx: number
  cy: number
  size: number
}

const FULL_SIDE = 1400
const FACE_SIDE = 320

/** Un chemin par version : une photo changée ne peut pas être confondue avec l'ancienne gardée en mémoire. */
export const photoPath = (leadId: string) => `leads/${leadId}/${Date.now()}.jpg`
export const facePath = (path: string) => path.replace(/\.jpg$/, "-visage.jpg")

/** Images d'un collage ou d'un dépôt. */
export const imagesIn = (data: DataTransfer | null) => [...(data?.files ?? [])].filter((f) => f.type.startsWith("image/") || /\.hei[cf]$/i.test(f.name))
export const imageIn = (data: DataTransfer | null) => imagesIn(data)[0] ?? null

export const hasFiles = (data: DataTransfer | null) => !!data && [...data.types].includes("Files")

/** Ouvre le choix d'images de l'appareil (photothèque ou appareil photo sur téléphone) ; vide si on annule. */
export function pickImages(multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = "image/*"
    input.multiple = multiple
    input.hidden = true
    const done = (files: File[]) => {
      input.remove()
      resolve(files)
    }
    input.addEventListener("change", () => done([...(input.files ?? [])]))
    input.addEventListener("cancel", () => done([]))
    document.body.append(input)
    input.click()
  })
}

export const pickImage = async (): Promise<File | null> => (await pickImages(false))[0] ?? null

export async function loadImage(url: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = url
  await img.decode()
  if (!img.naturalWidth) throw new Error("Image vide")
  return img
}

export const minSide = (img: HTMLImageElement) => Math.min(img.naturalWidth, img.naturalHeight)

/** Le plus petit carré qu'on peut choisir : au-delà, le visage deviendrait flou. */
const smallest = (img: HTMLImageElement) => Math.max(minSide(img) / 6, Math.min(minSide(img), 90))

export const clampCrop = (img: HTMLImageElement, c: Crop): Crop => {
  const size = Math.min(minSide(img), Math.max(smallest(img), c.size))
  const keep = (v: number, max: number) => Math.min(max - size / 2, Math.max(size / 2, v))
  return { size, cx: keep(c.cx, img.naturalWidth), cy: keep(c.cy, img.naturalHeight) }
}

/** Cadrage proposé : toute la largeur, un peu au-dessus du milieu (là où se trouve le visage sur un portrait). */
export const firstCrop = (img: HTMLImageElement): Crop => clampCrop(img, { size: minSide(img), cx: img.naturalWidth / 2, cy: img.naturalHeight * (img.naturalHeight > img.naturalWidth ? 0.38 : 0.5) })

/** Position du curseur de zoom (0 = tout, 1 = au plus près) et l'inverse : progressif, pas brusque à la fin. */
export const zoomOf = (img: HTMLImageElement, size: number) => {
  const range = Math.log(minSide(img) / smallest(img))
  return range > 0.01 ? Math.log(minSide(img) / size) / range : 0
}
export const sizeAt = (img: HTMLImageElement, zoom: number) => minSide(img) * (smallest(img) / minSide(img)) ** zoom

/** Un morceau de l'image, redessiné à la taille voulue. */
export function paint(img: HTMLImageElement, from: { x: number; y: number; w: number; h: number }, w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(w))
  canvas.height = Math.max(1, Math.round(h))
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Image non traitée")
  ctx.fillStyle = "#1d1d20"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(img, from.x, from.y, from.w, from.h, 0, 0, canvas.width, canvas.height)
  return canvas
}

const jpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Image non traitée"))), "image/jpeg", quality))

export async function makePhoto(img: HTMLImageElement, crop: Crop): Promise<Photo> {
  const { naturalWidth: w, naturalHeight: h } = img
  const ratio = Math.min(1, FULL_SIDE / Math.max(w, h))
  const [full, face] = await Promise.all([
    jpeg(paint(img, { x: 0, y: 0, w, h }, w * ratio, h * ratio), 0.85),
    jpeg(paint(img, { x: crop.cx - crop.size / 2, y: crop.cy - crop.size / 2, w: crop.size, h: crop.size }, Math.min(FACE_SIDE, crop.size), Math.min(FACE_SIDE, crop.size)), 0.88),
  ])
  return { full, face }
}
