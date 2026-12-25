import { useEffect, useReducer } from "react"
import type { DataStore } from "../data/types"
import { useWorkspace } from "../data/workspace"
import { keepPhoto, photoUrl } from "../lib/photoCache"

const loading = new Map<string, Promise<void>>()

const load = (store: DataStore, path: string) => {
  const running = loading.get(path)
  if (running) return running
  const p = store
    .readPhoto(path)
    .then((blob) => keepPhoto(path, blob))
    .catch((e) => console.warn("Photo non lue :", e))
    .finally(() => loading.delete(path))
  loading.set(path, p)
  return p
}

/** Adresse affichable d'une photo ; `null` tant qu'elle n'est pas arrivée (ou s'il n'y en a pas). */
export function usePhoto(path?: string | null): string | null {
  const { store } = useWorkspace()
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!path || photoUrl(path)) return
    let on = true
    load(store, path).then(() => on && redraw())
    return () => {
      on = false
    }
  }, [store, path])
  return path ? photoUrl(path) : null
}
