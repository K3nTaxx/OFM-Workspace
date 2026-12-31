import { CalendarBlankIcon, CameraIcon, CheckIcon, HandPalmIcon, IdentificationCardIcon, ImagesIcon, ListChecksIcon, PlusIcon, SealQuestionIcon } from "@phosphor-icons/react"
import { AnimatePresence, motion } from "framer-motion"
import { useEffect, useState, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { Checkbox, Tag } from "../components/Controls"
import { Toolbar } from "../components/Toolbar"
import { Sheet } from "../components/Overlays"
import { fmt, longDay, plural, relativeDay } from "../lib/format"
import { isRefused, LIMITS } from "../models/catalog"
import { MediaGrid } from "../models/Gallery"
import { useModels } from "../models/ModelsProvider"
import { Row } from "../models/Row"
import type { ModelTask, TaskStatus } from "../models/types"
import { UploadList } from "../models/Uploads"
import { useSend } from "./SendSheet"
import { useMine } from "./Space"

export const today = () => new Date().toLocaleDateString("sv")

const dueText = (t: ModelTask) => (t.due ? (t.due < today() ? `En retard, prévu ${relativeDay(t.due).toLowerCase()}` : `Pour ${relativeDay(t.due).toLowerCase()}`) : null)

export function SpaceHome() {
  const navigate = useNavigate()
  const send = useSend()
  const { model, tasks, contents, documents, limits } = useMine()
  const { store, act } = useModels()
  const [open, setOpen] = useState<string | null>(null)
  const [proposing, setProposing] = useState(false)

  const now = today()
  const todo = tasks.filter((t) => t.status === "open" && t.kind !== "event")
  const events = tasks.filter((t) => t.kind === "event" && t.due && t.due >= now && t.status !== "declined")
  const asked = contents.filter((f) => f.status === "ask").length
  const redo = contents.filter((f) => f.status === "redo" && !isRefused(f)).length
  const recent = contents.filter((f) => f.thumb || f.path).slice(0, 6)
  const identity = documents.some((d) => d.docType === "identity" && d.path)

  const answer = (t: ModelTask, status: TaskStatus, text?: string) =>
    act(
      () => store.answerTask(t.id, status, text),
      (d) => ({ ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, status, answer: text?.trim() || null, answeredAt: new Date().toISOString() } : x)) }),
    )

  const rows: ReactNode[] = []
  if (!model.adultCheckedAt)
    rows.push(<Row key="id" icon={<IdentificationCardIcon size={20} />} title={identity ? "Pièce d'identité envoyée" : "Ajouter ta pièce d'identité"} sub={identity ? "L'équipe la vérifie" : "Pour vérifier que tu es majeure"} onClick={() => navigate("/moi/documents")} />)
  if (limits.length < LIMITS.length)
    rows.push(<Row key="limits" icon={<HandPalmIcon size={20} />} title="Remplir tes limites" sub={limits.length ? `Il en reste ${LIMITS.length - limits.length}` : "Ce que tu veux bien faire, ou non"} onClick={() => navigate("/moi/limites")} />)
  if (asked) rows.push(<Row key="ask" icon={<SealQuestionIcon size={20} />} title={plural(asked, "contenu attend ton accord", "contenus attendent ton accord")} onClick={() => navigate("/contenus?filtre=ask")} />)
  if (redo) rows.push(<Row key="redo" icon={<ImagesIcon size={20} />} title={plural(redo, "contenu à refaire", "contenus à refaire")} onClick={() => navigate("/contenus?filtre=redo")} />)

  return (
    <>
      <Toolbar>
        <div className="toolbar-title">Mon espace</div>
      </Toolbar>
      <div className="page-scroll">
        <div className="sp-col">
          <header className="sp-head">
            <h1>{longDay(now).replace(/ \d{4}$/, "")}</h1>
          </header>

          <UploadList of={() => true} />

          <section className="lg">
            <h2 className="lg-title">À faire</h2>
            <div className="lg-box">
              {rows}
              <AnimatePresence initial={false}>
                {todo.map((t) => (
                  <motion.div key={t.id} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} style={{ overflow: "hidden" }}>
                    <Row
                      icon={<CameraIcon size={20} />}
                      check={t.kind === "todo" && <Checkbox checked={false} label={`Fait : ${t.title}`} onChange={() => answer(t, "done")} />}
                      title={t.title}
                      sub={dueText(t)}
                      late={!!t.due && t.due < now}
                      onClick={() => setOpen(t.id)}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
              {!rows.length && !todo.length && (
                <p className="lg-none">
                  <ListChecksIcon size={20} /> Rien à faire pour le moment
                </p>
              )}
            </div>
          </section>

          <section className="lg">
            <h2 className="lg-title">
              Tes dates
              <button type="button" onClick={() => setProposing(true)}>
                <PlusIcon size={13} weight="bold" /> Proposer
              </button>
            </h2>
            <div className="lg-box">
              {events.map((t) => (
                <Row
                  key={t.id}
                  icon={
                    <span className="sp-day">
                      <small>{fmt(t.due!, "MMM").replace(".", "")}</small>
                      <b className="tnum">{fmt(t.due!, "d")}</b>
                    </span>
                  }
                  title={t.title}
                  sub={[relativeDay(t.due!), t.time?.replace(":", " h ")].filter(Boolean).join(", ")}
                  end={t.status === "done" ? <Tag color="green">Confirmé</Tag> : t.createdBy === "model" ? <Tag>Proposé</Tag> : <Tag color="orange">À confirmer</Tag>}
                  onClick={() => setOpen(t.id)}
                />
              ))}
              {!events.length && (
                <p className="lg-none">
                  <CalendarBlankIcon size={20} /> Aucune date prévue
                </p>
              )}
            </div>
          </section>

          {recent.length > 0 && (
            <section className="lg">
              <h2 className="lg-title">
                Derniers contenus
                <button type="button" onClick={() => navigate("/contenus")}>
                  Tout voir
                </button>
              </h2>
              <MediaGrid files={recent} side="her" onOpen={(f) => navigate(`/contenus?voir=${f.id}`)} />
            </section>
          )}
        </div>
      </div>

      <TaskSheet
        task={tasks.find((t) => t.id === open) ?? null}
        onClose={() => setOpen(null)}
        onAnswer={(t, s, text) => {
          setOpen(null)
          answer(t, s, text)
        }}
        onSend={(t) => {
          setOpen(null)
          send(t.id)
        }}
        onCancel={(t) => {
          setOpen(null)
          act(() => store.deleteTask(t.id))
        }}
      />
      <ProposeSheet open={proposing} onClose={() => setProposing(false)} />
    </>
  )
}

function TaskSheet({ task, onClose, onAnswer, onSend, onCancel }: { task: ModelTask | null; onClose: () => void; onAnswer: (t: ModelTask, s: TaskStatus, text?: string) => void; onSend: (t: ModelTask) => void; onCancel: (t: ModelTask) => void }) {
  const { contents } = useMine()
  const [seen, setSeen] = useState(task)
  if (task && task !== seen) setSeen(task)
  const t = task ?? seen
  const [refusing, setRefusing] = useState(false)
  const [why, setWhy] = useState("")
  useEffect(() => {
    setRefusing(false)
    setWhy("")
  }, [task?.id])
  if (!t) return null
  const sent = contents.filter((f) => f.taskId === t.id)
  const event = t.kind === "event"
  const mine = t.createdBy === "model"
  return (
    <Sheet open={!!task} onClose={onClose} title={event ? "Rendez-vous" : t.kind === "content" ? "Contenu demandé" : "À faire"} width={460}>
      <div className="ts">
        <h3>{t.title}</h3>
        {t.due && (
          <p className="ts-when">
            <CalendarBlankIcon size={16} />
            {longDay(t.due).replace(/ \d{4}$/, "")}
            {t.time && ` à ${t.time.replace(":", " h ")}`}
          </p>
        )}
        {t.details && <p className="ts-details selectable">{t.details}</p>}
        {sent.length > 0 && <p className="ts-sent">{plural(sent.length, "fichier envoyé", "fichiers envoyés")}</p>}
        {refusing ? (
          <>
            <textarea autoFocus className="textarea" rows={2} maxLength={1000} placeholder="Dire pourquoi (si tu veux)" value={why} onChange={(e) => setWhy(e.target.value)} />
            <div className="ts-acts">
              <button type="button" className="btn btn--primary" onClick={() => onAnswer(t, "declined", why)}>
                {event ? "Répondre que je ne peux pas" : "Répondre non"}
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => setRefusing(false)}>
                Retour
              </button>
            </div>
          </>
        ) : mine ? (
          <div className="ts-acts">
            <button type="button" className="btn btn--danger" onClick={() => onCancel(t)}>
              Annuler ce créneau
            </button>
          </div>
        ) : (
          <div className="ts-acts">
            {t.kind === "content" && (
              <button type="button" className="btn btn--primary" onClick={() => onSend(t)}>
                <PlusIcon size={16} weight="bold" /> Envoyer mes fichiers
              </button>
            )}
            {t.status !== "done" && (
              <button type="button" className={`btn${t.kind === "content" ? "" : " btn--primary"}`} onClick={() => onAnswer(t, "done")}>
                <CheckIcon size={16} weight="bold" /> {event ? "C'est bon pour moi" : "C'est fait"}
              </button>
            )}
            <button type="button" className="btn btn--ghost" onClick={() => setRefusing(true)}>
              {event ? "Je ne peux pas" : "Je ne veux pas le faire"}
            </button>
          </div>
        )}
      </div>
    </Sheet>
  )
}

function ProposeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { store, act } = useModels()
  const { model } = useMine()
  const [title, setTitle] = useState("")
  const [due, setDue] = useState("")
  const [time, setTime] = useState("")
  useEffect(() => {
    if (!open) return
    setTitle("")
    setDue("")
    setTime("")
  }, [open])
  return (
    <Sheet open={open} onClose={onClose} title="Proposer une date" width={420}>
      <form
        className="ts"
        onSubmit={async (e) => {
          e.preventDefault()
          onClose()
          await act(() => store.addTask(model.id, { kind: "event", title: title.trim() || "Je suis dispo", due, time: time || null }))
        }}
      >
        <label className="field">
          <span className="field-label">Pour quoi</span>
          <input className="input" placeholder="Je suis dispo" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="ts-pair">
          <label className="field">
            <span className="field-label">Jour</span>
            <input className="input" type="date" required min={today()} value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Heure</span>
            <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>
        <div className="ts-acts">
          <button type="submit" className="btn btn--primary" disabled={!due}>
            Proposer
          </button>
        </div>
      </form>
    </Sheet>
  )
}
