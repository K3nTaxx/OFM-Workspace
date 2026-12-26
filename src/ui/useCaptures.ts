import { useCallback, useEffect, useRef, useState } from "react"
import { CaptureError, MAX_CAPTURES, readCaptures, type Known, type Reading } from "../lib/captures"
import { pickImages } from "../lib/photo"

export interface Shot {
  url: string
  file: File
}

interface Options {
  /** La fiche telle qu'elle est maintenant (l'IA n'ajoute que du nouveau). */
  known: () => Known
  /** Range ce qui a été lu et renvoie la phrase à afficher (`null` : rien à dire, retour au bouton). Peut lever une CaptureError. */
  onRead: (read: Reading) => string | null | Promise<string | null>
  /** Présent : la lecture continue même si la fenêtre se ferme, et le résultat est annoncé ici. Sinon elle s'arrête. */
  onAway?: (text: string, ok: boolean) => void
}

/** Le parcours d'un lot de captures : choisies ou collées, lues, puis rangées ; l'erreur garde les captures pour réessayer. */
export function useCaptures(options: Options) {
  const [status, setStatus] = useState<"idle" | "reading" | "done" | "error">("idle")
  const [shots, setShots] = useState<Shot[]>([])
  const [text, setText] = useState("")
  const [again, setAgain] = useState(false)
  const latest = useRef(options)
  latest.current = options
  const running = useRef<AbortController | null>(null)
  const files = useRef<File[]>([])
  const here = useRef(true)

  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
      if (!latest.current.onAway) running.current?.abort()
    }
  }, [])
  useEffect(() => () => shots.forEach((s) => URL.revokeObjectURL(s.url)), [shots])

  const run = useCallback(async () => {
    running.current?.abort()
    const ctrl = new AbortController()
    running.current = ctrl
    const { signal } = ctrl
    const count = files.current.length
    const waiting = count > 1 ? `Lecture de ${count} captures` : "Lecture de la capture"
    setStatus("reading")
    setText(waiting)
    try {
      const read = await readCaptures(files.current, latest.current.known(), signal, () => setText("Google est très demandé, nouvel essai"))
      signal.throwIfAborted()
      if (!read.readable) throw new CaptureError("Rien à lire sur ces images. Il faut la conversation ou son profil.")
      const said = await latest.current.onRead(read)
      if (signal.aborted) return
      files.current = []
      setText(said ?? "")
      setStatus(said ? "done" : "idle")
      if (said && !here.current) latest.current.onAway?.(said, true)
    } catch (e) {
      if (signal.aborted) return
      console.error(e)
      const known = e instanceof CaptureError
      const said = known ? e.message : "Lecture impossible pour l'instant."
      setText(said)
      setAgain(known ? e.again : true)
      // Images inutilisables : les prochaines les remplacent au lieu de s'y ajouter
      if (known && !e.again) files.current = []
      setStatus("error")
      if (!here.current) latest.current.onAway?.(said, false)
    }
  }, [])

  /** Lit ces images ; si une lecture est en cours (ou à refaire), elles s'y ajoutent. */
  const read = useCallback(
    (images: File[]) => {
      if (!images.length) return
      files.current = [...(running.current?.signal.aborted ? [] : files.current), ...images].slice(0, MAX_CAPTURES)
      setShots(files.current.map((file) => ({ file, url: URL.createObjectURL(file) })))
      run()
    },
    [run],
  )

  const reset = useCallback(() => {
    running.current?.abort()
    files.current = []
    setStatus("idle")
  }, [])

  const choose = useCallback(async () => read(await pickImages()), [read])

  return { status, shots, text, again, read, choose, retry: run, reset }
}

export type Captures = ReturnType<typeof useCaptures>
