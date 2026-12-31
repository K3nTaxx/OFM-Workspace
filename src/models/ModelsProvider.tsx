import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useUI } from "../ui/UIProvider"
import { friendly } from "./errors"
import type { ModelsData, ModelsStore } from "./types"
import { forgetUrls } from "./urls"

export const EMPTY: ModelsData = { models: [], access: [], limits: [], tasks: [], files: [], messages: [], payments: [] }

interface ModelsValue {
  store: ModelsStore
  data: ModelsData
  /** Vrai dès que les données ont pu être lues une fois. */
  ready: boolean
  refresh: () => Promise<void>
  /**
   * Fait une action : `show` modifie l'affichage tout de suite, puis `run` enregistre et on relit la base.
   * Renvoie faux si ça n'a pas marché (un message le dit, et l'affichage revient à la vérité).
   */
  act: (run: () => Promise<unknown>, show?: (d: ModelsData) => ModelsData) => Promise<boolean>
}

const Context = createContext<ModelsValue | null>(null)

export function ModelsProvider({ store, children }: { store: ModelsStore; children: ReactNode }) {
  const { toast } = useUI()
  const [data, setData] = useState(EMPTY)
  const [ready, setReady] = useState(false)
  const last = useRef(0)
  const latest = useRef(data)
  latest.current = data
  // Actions en cours : une relecture lancée avant leur fin remettrait l'ancienne valeur à l'écran
  const running = useRef(0)

  const refresh = useCallback(async () => {
    const id = ++last.current
    try {
      const next = await store.load()
      if (id !== last.current || running.current) return
      setData(next)
      setReady(true)
    } catch (e) {
      console.error("Espace modèle non lu", e)
    }
  }, [store])

  const act = useCallback<ModelsValue["act"]>(
    async (run, show) => {
      running.current++
      const before = latest.current
      if (show) setData(show)
      try {
        await run()
        return true
      } catch (e) {
        console.error(e)
        if (show) setData(before)
        toast(friendly(e), "error")
        return false
      } finally {
        running.current--
        await refresh()
      }
    },
    [refresh, toast],
  )

  useEffect(() => {
    refresh()
    let timer: number | undefined
    const later = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(refresh, 80)
    }
    const unsubscribe = store.subscribe(later)
    // Le téléphone coupe la liaison en arrière-plan : on relit au retour
    const back = () => document.visibilityState === "visible" && later()
    document.addEventListener("visibilitychange", back)
    window.addEventListener("online", back)
    return () => {
      window.clearTimeout(timer)
      unsubscribe()
      document.removeEventListener("visibilitychange", back)
      window.removeEventListener("online", back)
      forgetUrls()
    }
  }, [store, refresh])

  const value = useMemo(() => ({ store, data, ready, refresh, act }), [store, data, ready, refresh, act])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useModels() {
  const ctx = useContext(Context)
  if (!ctx) throw new Error("useModels hors ModelsProvider")
  return ctx
}
