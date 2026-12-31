import { useEffect, useReducer } from "react"
import { useModels } from "./ModelsProvider"
import type { ModelsStore } from "./types"

// Adresses temporaires (une heure) des fichiers, gardées en mémoire et demandées par lots : une grille de 60 photos
// ne fait qu'une demande.
const KEEP = 50 * 60_000
const known = new Map<string, { url: string; until: number }>()
const waiting = new Map<string, Set<() => void>>()
let batch: { store: ModelsStore; paths: Set<string> } | null = null

const fresh = (path: string) => {
  const k = known.get(path)
  return k && k.until > Date.now() ? k.url : null
}

function ask(store: ModelsStore, path: string, done: () => void) {
  const listeners = waiting.get(path)
  if (listeners) return void listeners.add(done)
  waiting.set(path, new Set([done]))
  if (!batch) {
    batch = { store, paths: new Set() }
    window.setTimeout(async () => {
      const { store: s, paths } = batch!
      batch = null
      const found = await s.urls([...paths]).catch((e) => (console.warn("Fichiers non lus", e), {}) as Record<string, string>)
      for (const p of paths) {
        if (found[p]) known.set(p, { url: found[p], until: Date.now() + KEEP })
        const list = waiting.get(p)
        waiting.delete(p)
        list?.forEach((f) => f())
      }
    }, 12)
  }
  batch.paths.add(path)
}

/** Adresse d'un fichier de l'espace modèle ; `null` tant qu'elle n'est pas arrivée. */
export function useFileUrl(path?: string | null): string | null {
  const { store } = useModels()
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!path || fresh(path)) return
    let on = true
    ask(store, path, () => on && redraw())
    return () => {
      on = false
    }
  }, [store, path])
  return path ? fresh(path) : null
}

export function forgetUrls() {
  known.forEach(({ url }) => url.startsWith("blob:") && URL.revokeObjectURL(url))
  known.clear()
}
