import { facePath, type Photo } from "./photo"

// Photos déjà lues, gardées le temps de la session (jamais écrites sur l'appareil) : une carte qui réapparaît montre
// la photo tout de suite.
const ready = new Map<string, string>()

export const photoUrl = (path: string) => ready.get(path) ?? null

export function keepPhoto(path: string, blob: Blob) {
  if (!ready.has(path)) ready.set(path, URL.createObjectURL(blob))
}

/** Photo qui vient d'être choisie : affichée sans attendre qu'elle soit envoyée. */
export function rememberPhoto(path: string, photo: Photo) {
  keepPhoto(path, photo.full)
  keepPhoto(facePath(path), photo.face)
}

/** Déconnexion : plus aucune photo en mémoire. */
export function forgetPhotos() {
  ready.forEach((url) => URL.revokeObjectURL(url))
  ready.clear()
}
