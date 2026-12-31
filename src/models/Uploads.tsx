import { ArrowClockwiseIcon, CheckIcon, FileIcon, XIcon } from "@phosphor-icons/react"
import { AnimatePresence, motion } from "framer-motion"
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { kindOf, prepare } from "./media"
import { useModels } from "./ModelsProvider"
import { RefusedUpload } from "./supabaseModels"
import type { FileTarget } from "./types"

export interface Job {
  id: string
  file: File
  target: FileTarget
  /** Adresse locale pour montrer le fichier avant qu'il soit parti. */
  preview: string | null
  ratio: number
  state: "wait" | "send" | "done" | "error"
  error?: string
}

interface UploadsValue {
  jobs: Job[]
  add: (files: File[], target: FileTarget) => void
  retry: (id: string) => void
  cancel: (id: string) => void
}

const Context = createContext<UploadsValue | null>(null)

/** La file d'envoi : un fichier après l'autre, et on peut continuer à se servir de l'espace pendant ce temps. */
export function UploadsProvider({ children }: { children: ReactNode }) {
  const { store, refresh } = useModels()
  const [jobs, setJobs] = useState<Job[]>([])
  const latest = useRef(jobs)
  latest.current = jobs
  const current = useRef<{ id: string; stop: AbortController } | null>(null)
  // Avance d'un cran à la fin de chaque envoi : c'est ce qui fait partir le suivant
  const [turn, setTurn] = useState(0)

  const patch = useCallback((id: string, change: Partial<Job>) => setJobs((all) => all.map((j) => (j.id === id ? { ...j, ...change } : j))), [])
  const drop = useCallback((id: string) => {
    const job = latest.current.find((j) => j.id === id)
    if (job?.preview) window.setTimeout(() => URL.revokeObjectURL(job.preview!), 400)
    setJobs((all) => all.filter((j) => j.id !== id))
  }, [])

  const add = useCallback<UploadsValue["add"]>((files, target) => {
    setJobs((all) => [
      ...all,
      ...files.map((file): Job => ({ id: crypto.randomUUID(), file, target, preview: kindOf(file) === "photo" ? URL.createObjectURL(file) : null, ratio: 0, state: "wait" })),
    ])
  }, [])
  const retry = useCallback((id: string) => patch(id, { state: "wait", ratio: 0, error: undefined }), [patch])
  const cancel = useCallback(
    (id: string) => {
      if (current.current?.id === id) current.current.stop.abort()
      drop(id)
    },
    [drop],
  )

  const next = jobs.find((j) => j.state === "wait")
  useEffect(() => {
    if (!next || current.current) return
    const stop = new AbortController()
    const { id, file, target } = next
    current.current = { id, stop }
    patch(id, { state: "send" })
    ;(async () => {
      try {
        const room = await store.room().catch(() => null)
        if (room && room.used + file.size > room.limit * 0.95) throw new Error("Il n'y a plus de place pour ce fichier.")
        const ready = await prepare(file)
        await store.addFile(target, ready, (ratio) => patch(id, { ratio }), stop.signal)
        patch(id, { state: "done", ratio: 1 })
        await refresh()
        window.setTimeout(() => drop(id), 900)
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          console.error(e)
          patch(id, { state: "error", error: e instanceof RefusedUpload ? "Refusé" : /plus de place/.test((e as Error).message) ? "Plus de place" : "Pas parti" })
        }
      } finally {
        current.current = null
        setTurn((n) => n + 1)
      }
    })()
  }, [next, turn, store, refresh, patch, drop])

  // Pendant un envoi : l'écran reste allumé (sinon le téléphone coupe), et quitter la page demande confirmation
  const active = jobs.some((j) => j.state === "wait" || j.state === "send")
  useEffect(() => {
    if (!active) return
    let lock: WakeLockSentinel | undefined
    const hold = () => document.visibilityState === "visible" && navigator.wakeLock?.request("screen").then((l) => (lock = l), () => {})
    hold()
    const leave = (e: BeforeUnloadEvent) => e.preventDefault()
    document.addEventListener("visibilitychange", hold)
    window.addEventListener("beforeunload", leave)
    return () => {
      lock?.release().catch(() => {})
      document.removeEventListener("visibilitychange", hold)
      window.removeEventListener("beforeunload", leave)
    }
  }, [active])

  const value = useMemo(() => ({ jobs, add, retry, cancel }), [jobs, add, retry, cancel])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export function useUploads() {
  const ctx = useContext(Context)
  if (!ctx) throw new Error("useUploads hors UploadsProvider")
  return ctx
}

/** Les envois en cours, avec leur avancement ; un envoi raté se relance d'un toucher. */
export function UploadList({ of, gap = 22 }: { of: (t: FileTarget) => boolean; gap?: number }) {
  const { jobs, retry, cancel } = useUploads()
  const shown = jobs.filter((j) => of(j.target))
  return (
    <AnimatePresence initial={false}>
      {shown.length > 0 && (
        <motion.div key="envois" className="ups" initial={{ height: 0, opacity: 0, marginBottom: -gap }} animate={{ height: "auto", opacity: 1, marginBottom: 0 }} exit={{ height: 0, opacity: 0, marginBottom: -gap }} transition={{ type: "spring", stiffness: 420, damping: 42 }}>
          {shown.map((j) => (
            <div key={j.id} className="up" data-state={j.state}>
              <span className="up-thumb">{j.preview ? <img src={j.preview} alt="" /> : <FileIcon size={18} />}</span>
              <span className="up-text">
                <b>{j.file.name}</b>
                <small className="tnum">{j.state === "wait" ? "En attente" : j.state === "error" ? j.error : j.state === "done" ? "Envoyé" : `${Math.round(j.ratio * 100)} %`}</small>
                <i>
                  <span style={{ transform: `scaleX(${j.ratio})` }} />
                </i>
              </span>
              {j.state === "done" ? (
                <span className="up-ok">
                  <CheckIcon size={14} weight="bold" />
                </span>
              ) : j.state === "error" ? (
                <button type="button" className="btn btn--ghost btn--icon" aria-label="Réessayer" title="Réessayer" onClick={() => retry(j.id)}>
                  <ArrowClockwiseIcon size={16} />
                </button>
              ) : null}
              {j.state !== "done" && (
                <button type="button" className="btn btn--ghost btn--icon" aria-label="Annuler l'envoi" title="Annuler" onClick={() => cancel(j.id)}>
                  <XIcon size={15} />
                </button>
              )}
            </div>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
