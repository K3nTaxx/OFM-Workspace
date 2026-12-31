import { CalendarBlankIcon, CameraIcon, CheckIcon, ListChecksIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react"
import { useEffect, useState } from "react"
import { Segmented, Tag } from "../../components/Controls"
import { Sheet } from "../../components/Overlays"
import { fmt, plural, relativeDay } from "../../lib/format"
import { CONTENT_TYPES, limitLabel, TASK_KINDS } from "../../models/catalog"
import { useModels } from "../../models/ModelsProvider"
import { Row } from "../../models/Row"
import type { ModelTask, TaskInput, TaskKind } from "../../models/types"
import type { SectionProps } from "./ModelOverview"

const KIND_ICON = { content: CameraIcon, todo: ListChecksIcon, event: CalendarBlankIcon }
const today = () => new Date().toLocaleDateString("sv")

export function ModelTasks({ model, d, adding, setAdding }: SectionProps & { adding: boolean; setAdding: (v: boolean) => void }) {
  const { store, act } = useModels()
  const [open, setOpen] = useState<string | null>(null)
  const live = d.tasks.filter((t) => t.status === "open" || (t.kind === "event" && t.status === "done" && (t.due ?? "") >= today()))
  const past = d.tasks.filter((t) => !live.includes(t)).sort((a, b) => (b.answeredAt ?? b.createdAt).localeCompare(a.answeredAt ?? a.createdAt))
  const edited = d.tasks.find((t) => t.id === open) ?? null

  const row = (t: ModelTask) => {
    const Icon = KIND_ICON[t.kind]
    const files = d.contents.filter((f) => f.taskId === t.id).length
    const late = t.status === "open" && !!t.due && t.due < today()
    const when = t.due && [late ? `En retard, prévu ${relativeDay(t.due).toLowerCase()}` : relativeDay(t.due), t.time?.replace(":", " h ")].filter(Boolean).join(", ")
    return (
      <Row
        key={t.id}
        icon={<Icon size={18} />}
        title={t.title}
        sub={[t.answer && `« ${t.answer} »`, when, files > 0 && plural(files, "fichier reçu", "fichiers reçus")].filter(Boolean).join(" · ")}
        late={late}
        end={
          t.status === "declined" ? (
            <Tag color="red">Refusé</Tag>
          ) : t.status === "done" ? (
            <Tag color="green">{t.kind === "event" ? "Confirmé" : "Fait"}</Tag>
          ) : t.createdBy === "model" ? (
            <Tag color="orange">Proposé par elle</Tag>
          ) : undefined
        }
        onClick={() => setOpen(t.id)}
      />
    )
  }

  return (
    <div className="mo-sec mo-sec--read">
      {live.length > 0 && (
        <section className="lg">
          <h2 className="lg-title">En cours</h2>
          <div className="lg-box">{live.map(row)}</div>
        </section>
      )}
      {past.length > 0 && (
        <section className="lg">
          <h2 className="lg-title">Terminées</h2>
          <div className="lg-box">{past.map(row)}</div>
        </section>
      )}
      {!d.tasks.length && (
        <div className="empty">
          <CameraIcon className="empty-icon" size={44} weight="thin" />
          <strong>Aucune demande</strong>
          Un contenu, une tâche ou un rendez-vous : {model.name} le voit dans son espace.
          <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
            <PlusIcon size={14} weight="bold" /> Nouvelle demande
          </button>
        </div>
      )}
      <Editor
        open={adding || !!edited}
        task={edited}
        d={d}
        name={model.name}
        onClose={() => {
          setAdding(false)
          setOpen(null)
        }}
        onSave={(input) => act(() => (edited ? store.updateTask(edited.id, input) : store.addTask(model.id, input)))}
        onDelete={(t) => act(() => store.deleteTask(t.id))}
      />
    </div>
  )
}

const BLANK = { kind: "content" as TaskKind, title: "", limitKey: null as string | null, due: "", time: "", details: "" }

function Editor({ open, task, d, name, onClose, onSave, onDelete }: { open: boolean; task: ModelTask | null; d: SectionProps["d"]; name: string; onClose: () => void; onSave: (i: TaskInput) => Promise<boolean>; onDelete: (t: ModelTask) => void }) {
  const [f, setF] = useState(BLANK)
  const [seen, setSeen] = useState<ModelTask | null>(null)
  useEffect(() => {
    if (!open) return
    setSeen(task)
    setF(task ? { kind: task.kind, title: task.title, limitKey: task.limitKey, due: task.due ?? "", time: task.time?.slice(0, 5) ?? "", details: task.details ?? "" } : BLANK)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id])
  const set = (patch: Partial<typeof BLANK>) => setF((x) => ({ ...x, ...patch }))
  const limit = (key: string) => d.limits.find((l) => l.key === key)?.value
  const refused = CONTENT_TYPES.filter((t) => limit(t.key) === "no").map((t) => t.label.charAt(0).toLowerCase() + t.label.slice(1))
  // Le titre se remplit tout seul avec le type choisi, tant qu'on ne l'a pas écrit
  const auto = !f.title.trim() || CONTENT_TYPES.some((t) => t.label === f.title)
  const ready = f.title.trim() && (f.kind !== "event" || f.due)
  const hers = seen?.createdBy === "model"

  return (
    <Sheet open={open} onClose={onClose} title={hers ? `Proposé par ${name}` : seen ? "Demande" : "Nouvelle demande"} width={480}>
      <form
        className="form mo-form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!ready) return
          onClose()
          await onSave({ kind: f.kind, title: f.title.trim(), limitKey: f.kind === "content" ? f.limitKey : null, due: f.due || null, time: f.kind === "event" ? f.time || null : null, details: f.details.trim() || null, ...(hers ? { status: "done" as const } : {}) })
        }}
      >
        {!seen && <Segmented className="mo-wide" value={f.kind} options={TASK_KINDS} onChange={(kind) => set({ kind })} />}
        {f.kind === "content" && (
          <div className="field">
            <span className="field-label">Type de contenu</span>
            <div className="choice-row">
              {CONTENT_TYPES.filter((t) => limit(t.key) !== "no" || f.limitKey === t.key).map((t) => {
                const v = limit(t.key)
                return (
                  <button
                    key={t.key}
                    type="button"
                    className="choice"
                    data-active={f.limitKey === t.key}
                    title={v === "talk" ? "À discuter avec elle" : undefined}
                    onClick={() => set({ limitKey: f.limitKey === t.key ? null : t.key, ...(auto ? { title: f.limitKey === t.key ? "" : t.label } : {}) })}
                  >
                    <span className="lim-dot" data-value={v ?? "none"} />
                    {t.label}
                  </button>
                )
              })}
            </div>
            {refused.length > 0 && <p className="mo-refused">Elle a dit non : {refused.join(" · ")}</p>}
          </div>
        )}
        <label className="field">
          <span className="field-label">{f.kind === "event" ? "Quoi" : "Titre"}</span>
          <input className="input" maxLength={120} required value={f.title} placeholder={f.kind === "event" ? "Appel de la semaine" : f.kind === "todo" ? "Créer ton compte" : "Série de 10 photos"} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <div className="mo-pair">
          <label className="field">
            <span className="field-label">{f.kind === "event" ? "Jour" : "Pour le"}</span>
            <input className="input" type="date" value={f.due} onChange={(e) => set({ due: e.target.value })} />
          </label>
          {f.kind === "event" && (
            <label className="field">
              <span className="field-label">Heure</span>
              <input className="input" type="time" value={f.time} onChange={(e) => set({ time: e.target.value })} />
            </label>
          )}
        </div>
        <label className="field">
          <span className="field-label">Détails</span>
          <textarea className="textarea" rows={4} maxLength={4000} value={f.details} placeholder={f.kind === "content" ? "Tenue, lumière, cadrage, durée…" : ""} onChange={(e) => set({ details: e.target.value })} />
        </label>
        {seen?.answeredAt && (
          <p className="mo-answer">
            {name} a répondu {seen.status === "declined" ? "non" : seen.kind === "event" ? "oui" : "que c'est fait"} le {fmt(new Date(seen.answeredAt), "d MMMM")}
            {seen.answer && ` : « ${seen.answer} »`}
            {seen.limitKey && seen.status === "declined" && ` (${limitLabel(seen.limitKey)})`}
          </p>
        )}
        <div className="mo-acts">
          {seen && (
            <button
              type="button"
              className="btn btn--ghost btn--danger"
              onClick={() => {
                onClose()
                onDelete(seen)
              }}
            >
              <TrashIcon size={15} /> Supprimer
            </button>
          )}
          <button type="submit" className="btn btn--primary" disabled={!ready}>
            {hers && seen?.status === "open" ? (
              <>
                <CheckIcon size={15} weight="bold" /> Confirmer
              </>
            ) : seen ? (
              "Enregistrer"
            ) : (
              "Lui envoyer"
            )}
          </button>
        </div>
      </form>
    </Sheet>
  )
}
