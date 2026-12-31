import { IdentificationCardIcon, PlusIcon, XIcon } from "@phosphor-icons/react"
import { AnimatePresence, motion } from "framer-motion"
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { Sheet } from "../components/Overlays"
import { MEDIA, pickFiles } from "../models/files"
import { kindOf } from "../models/media"
import { useUploads } from "../models/Uploads"
import { plural } from "../lib/format"
import { useMine } from "./Space"

interface Picked {
  id: string
  file: File
  url: string
}

const Context = createContext<((taskId?: string) => void) | null>(null)

const toPicked = (files: File[]): Picked[] => files.filter((f) => kindOf(f) !== "file").map((file) => ({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file) }))

/** « Envoyer » : on choisit ses photos et vidéos d'abord, la feuille s'ouvre ensuite avec ce qu'on a pris. */
export function SendProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"closed" | "adult" | "ready">("closed")
  const [picked, setPicked] = useState<Picked[]>([])
  const [taskId, setTaskId] = useState<string | null>(null)
  const { model } = useMine()
  const adult = !!model?.adultCheckedAt

  const open = useCallback(
    async (task?: string) => {
      if (!adult) return setState("adult")
      const files = toPicked(await pickFiles(MEDIA))
      if (!files.length) return
      setTaskId(task ?? null)
      setPicked(files)
      setState("ready")
    },
    [adult],
  )
  const close = useCallback(() => setState("closed"), [])
  return (
    <Context.Provider value={open}>
      {children}
      <Sheet open={state === "ready"} onClose={close} title="Envoyer" width={520} className="sheet--send">
        <Compose picked={picked} setPicked={setPicked} taskId={taskId} setTaskId={setTaskId} onClose={close} />
      </Sheet>
      <Sheet open={state === "adult"} onClose={close} title="Avant ton premier envoi" width={420}>
        <AdultFirst onClose={close} />
      </Sheet>
    </Context.Provider>
  )
}

export function useSend() {
  const open = useContext(Context)
  if (!open) throw new Error("useSend hors SendProvider")
  return open
}

function AdultFirst({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { documents } = useMine()
  const sent = documents.some((d) => d.docType === "identity" && d.path)
  return (
    <div className="sp-first">
      <IdentificationCardIcon size={40} weight="light" />
      <p>{sent ? "Ta pièce d'identité est en cours de vérification. L'envoi s'ouvre juste après." : "L'équipe doit d'abord vérifier que tu es majeure, avec ta pièce d'identité."}</p>
      <button
        type="button"
        className="btn btn--primary"
        onClick={() => {
          onClose()
          if (!sent) navigate("/moi/documents")
        }}
      >
        {sent ? "D'accord" : "Ajouter ma pièce d'identité"}
      </button>
    </div>
  )
}

function Compose({ picked, setPicked, taskId, setTaskId, onClose }: { picked: Picked[]; setPicked: (f: (p: Picked[]) => Picked[]) => void; taskId: string | null; setTaskId: (id: string | null) => void; onClose: () => void }) {
  const { model, tasks } = useMine()
  const { add } = useUploads()
  const navigate = useNavigate()
  const [note, setNote] = useState("")
  const requests = useMemo(() => tasks.filter((t) => t.kind === "content" && (t.status === "open" || t.id === taskId)), [tasks, taskId])

  useEffect(() => {
    if (!picked.length) onClose()
  }, [picked.length, onClose])
  // Les aperçus sont libérés en fermant ; les fichiers, eux, partent dans la file d'envoi
  useEffect(() => () => setPicked((all) => (all.forEach((p) => URL.revokeObjectURL(p.url)), all)), [setPicked])

  const videos = picked.filter((p) => kindOf(p.file) === "video").length
  const photos = picked.length - videos
  return (
    <div className="send">
      <div className="send-strip">
        <AnimatePresence initial={false} mode="popLayout">
          {picked.map((p) => (
            <motion.span key={p.id} layout className="send-item" exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.12 } }}>
              {kindOf(p.file) === "video" ? <video src={`${p.url}#t=0.1`} muted playsInline preload="metadata" /> : <img src={p.url} alt="" />}
              <button type="button" aria-label="Retirer" onClick={() => setPicked((all) => all.filter((x) => x.id !== p.id))}>
                <XIcon size={11} weight="bold" />
              </button>
            </motion.span>
          ))}
          <motion.button key="plus" layout type="button" className="send-more" aria-label="Ajouter d'autres fichiers" onClick={async () => {
            const more = toPicked(await pickFiles(MEDIA))
            setPicked((all) => [...all, ...more])
          }}>
            <PlusIcon size={20} />
          </motion.button>
        </AnimatePresence>
      </div>

      {requests.length > 0 && (
        <div className="field">
          <span className="field-label">Pour</span>
          <div className="send-for">
            {requests.map((t) => (
              <button key={t.id} type="button" className="choice" data-active={taskId === t.id} aria-pressed={taskId === t.id} onClick={() => setTaskId(taskId === t.id ? null : t.id)}>
                {t.title}
              </button>
            ))}
          </div>
        </div>
      )}

      <label className="field">
        <span className="field-label">Un mot pour l'équipe</span>
        <textarea className="textarea" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>

      <button
        type="button"
        className="btn btn--primary send-go"
        onClick={() => {
          add(
            picked.map((p) => p.file),
            { modelId: model.id, purpose: "content", taskId, note },
          )
          onClose()
          navigate("/contenus")
        }}
      >
        Envoyer {[photos && plural(photos, "photo", "photos"), videos && plural(videos, "vidéo", "vidéos")].filter(Boolean).join(" et ")}
      </button>
    </div>
  )
}
