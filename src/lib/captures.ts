// Captures d'écran d'une conversation : allégées sur l'appareil, lues par l'IA (/api/captures), puis fondues dans la fiche.
// Ni les captures ni le texte lu ne sont gardés : seulement ce qui finit dans la fiche.
import type { Lead, LeadInput } from "../data/types"
import type { LeadFacts } from "./leads"
import { loadImage, paint } from "./photo"
import { supabase } from "./supabase"

/** Au-delà, l'envoi serait trop lourd. */
export const MAX_CAPTURES = 10

/** Ce que l'IA a lu ; `null` = pas écrit dans la conversation. */
export interface Reading extends Omit<LeadFacts, "name"> {
  name: string | null
  /** Elle dit ou laisse comprendre qu'elle a moins de 18 ans. */
  minor: boolean
  notes: string[]
  /** Faux si les images ne montrent ni conversation ni profil. */
  readable: boolean
}

export type Known = Partial<LeadFacts> & { notes?: string }

/** `again` : relire les mêmes captures peut suffire (sinon il en faut d'autres). */
export class CaptureError extends Error {
  again: boolean
  constructor(message: string, again = false) {
    super(message)
    this.again = again
  }
}

/** Largeur suffisante pour lire le texte : captures de téléphone (en hauteur) et d'ordinateur. */
const NARROW = 760
const WIDE = 1800
/** Capture « page entière » : coupée en morceaux qui se recouvrent un peu, sinon le texte deviendrait minuscule. */
const TALL = 2.6
const OVERLAP = 0.07
const MAX_PARTS = 16

async function lighten(file: Blob): Promise<string[]> {
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    const { naturalWidth: w, naturalHeight: h } = img
    const ratio = Math.min(1, (h > w ? NARROW : WIDE) / w)
    const count = h / w > TALL ? Math.ceil(h / w / 2.1) : 1
    const part = h / (count - (count - 1) * OVERLAP)
    // toDataURL plutôt que toBlob, que le navigateur repousse quand il est occupé (jusqu'à 1 s par image)
    return Array.from({ length: count }, (_, i) => paint(img, { x: 0, y: i * part * (1 - OVERLAP), w, h: part }, w * ratio, part * ratio).toDataURL("image/jpeg", 0.74))
  } catch {
    throw new CaptureError("Une des images est illisible. Essaie avec une capture d'écran, un JPG ou un PNG.")
  } finally {
    URL.revokeObjectURL(url)
  }
}

const ATTEMPTS = 3
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = window.setTimeout(resolve, ms)
    signal.addEventListener("abort", () => (window.clearTimeout(t), resolve()), { once: true })
  })

/** Fait lire les captures. `known` : la fiche actuelle, pour ne recevoir que du nouveau. Redemande seul si l'IA est saturée. */
export async function readCaptures(files: Blob[], known: Known, signal: AbortSignal, onRetry: () => void): Promise<Reading> {
  const images = (await Promise.all(files.map(lighten))).flat()
  if (images.length > MAX_PARTS) throw new CaptureError("Trop de captures d'un coup : envoies-en moins.")
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : null
  const body = JSON.stringify({ images, known })

  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted()
    let res: Response | null = null
    try {
      res = await fetch("/api/captures", { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body, signal })
    } catch (e) {
      if (signal.aborted) throw e
    }
    const answer = res && ((await res.json().catch(() => null)) as (Reading & { error?: string; code?: string }) | null)
    if (res?.ok && answer) return answer
    // Hors ligne, IA saturée ou fonction coupée : on redemande ; une vraie erreur (quota, connexion expirée) est dite tout de suite
    const passing = !res || answer?.code === "busy" || (res.status >= 500 && !answer)
    if (passing && attempt < ATTEMPTS) {
      onRetry()
      await pause(900 * attempt, signal)
      continue
    }
    if (!res) throw new CaptureError("Pas de connexion à Internet.", true)
    if (answer?.error) throw new CaptureError(answer.error, true)
    if (res.status === 429) throw new CaptureError("Trop de lectures d'un coup : réessaie dans une minute.", true)
    throw new CaptureError(res.ok || res.status === 404 ? "La lecture des captures ne marche que sur la version en ligne du logiciel." : "Lecture impossible pour l'instant.", true)
  }
}

/** Ajoute les lignes à la suite des notes, sans répéter celles qui y sont déjà. */
export function addNotes(notes: string, lines: string[]): string {
  const have = new Set(notes.split("\n").map((l) => l.trim().toLowerCase()))
  const fresh = lines.filter((l) => !have.has(l.trim().toLowerCase()))
  return fresh.length ? [notes.trimEnd(), ...fresh].filter(Boolean).join("\n").slice(0, 4000) : notes
}

const FIELDS = [
  ["age", "âge"],
  ["city", "ville"],
  ["job", "métier"],
  ["insta", "Insta"],
  ["experience", "OnlyFans"],
] as const

/** Ce que la lecture apporte à une fiche : les cases vides se remplissent, celles déjà remplies ne changent jamais. */
export function completeLead(lead: Lead, read: Reading): { patch: LeadInput; added: string[] } {
  const patch: LeadInput = {}
  const added: string[] = []
  for (const [key, label] of FIELDS) {
    if (lead[key] || !read[key]) continue
    Object.assign(patch, { [key]: read[key] })
    added.push(label)
  }
  const notes = addNotes(lead.notes, read.notes)
  if (notes !== lead.notes) {
    patch.notes = notes
    added.push("notes")
  }
  return { patch, added }
}

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z]/g, "")

/** Vrai si les captures semblent parler de quelqu'un d'autre (« Léa » lue pour la fiche d'Inès). */
export const otherPerson = (lead: Lead, read: Reading) => {
  const [a, b] = [plain(lead.name), plain(read.name ?? "")]
  return !!a && !!b && !a.startsWith(b) && !b.startsWith(a)
}
