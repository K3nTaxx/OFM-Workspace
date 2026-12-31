// Récupérer un fichier de l'espace modèle : d'un seul coup, ou recollé quand il a été envoyé en plusieurs morceaux.
import { partPaths } from "./supabaseModels"
import type { ModelFile, ModelsStore } from "./types"

export async function readFile(store: ModelsStore, file: ModelFile, onProgress?: (ratio: number) => void): Promise<Blob> {
  const paths = partPaths(file)
  const urls = await store.urls(paths)
  const parts: Blob[] = []
  for (const [i, p] of paths.entries()) {
    const res = await fetch(urls[p])
    if (!res.ok) throw new Error("Fichier non lu")
    parts.push(await res.blob())
    onProgress?.((i + 1) / paths.length)
  }
  return new Blob(parts, { type: file.mime ?? undefined })
}

function save(href: string, name: string) {
  const a = document.createElement("a")
  a.href = href
  a.download = name
  a.rel = "noopener"
  document.body.append(a)
  a.click()
  a.remove()
  if (href.startsWith("blob:")) window.setTimeout(() => URL.revokeObjectURL(href), 60_000)
}

export async function downloadFile(store: ModelsStore, file: ModelFile) {
  save(file.parts === 1 ? await store.downloadUrl(partPaths(file)[0], file.name) : URL.createObjectURL(await readFile(store, file)), file.name)
}

/** Plusieurs fichiers d'un coup, dans un .zip (sans recompression : photos et vidéos le sont déjà). */
export async function downloadZip(store: ModelsStore, files: ModelFile[], name: string, onProgress: (done: number) => void) {
  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()
  const used = new Set<string>()
  for (const [i, f] of files.entries()) {
    let label = f.name
    for (let n = 2; used.has(label); n++) label = f.name.replace(/(\.[^.]*)?$/, (ext) => ` (${n})${ext}`)
    used.add(label)
    zip.file(label, await readFile(store, f), { compression: "STORE", date: new Date(f.createdAt) })
    onProgress(i + 1)
  }
  save(URL.createObjectURL(await zip.generateAsync({ type: "blob" })), `${name}.zip`)
}

/** Ouvre le choix de fichiers de l'appareil ; vide si on annule. */
export function pickFiles(accept: string, multiple = true): Promise<File[]> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement("input"), { type: "file", accept, multiple, hidden: true })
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

export const MEDIA = "image/*,video/*"
export const DOCS = "image/*,application/pdf,.doc,.docx"
