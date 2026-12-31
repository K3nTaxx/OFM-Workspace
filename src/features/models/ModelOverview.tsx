import { CameraIcon, CheckCircleIcon, CircleIcon, CoinsIcon, CopyIcon, DotsThreeIcon, EyeIcon, FolderIcon, HandPalmIcon, ImagesIcon, KeyIcon, LockIcon, LockOpenIcon, ChatCircleIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"
import { Checkbox } from "../../components/Controls"
import { ago, fmt, relativeDay } from "../../lib/format"
import { accessMessage, accessState, alerts, arrival, euros, LIMITS, share, timeline, type Dossier, type Section } from "../../models/catalog"
import { useModels } from "../../models/ModelsProvider"
import { Row } from "../../models/Row"
import type { Model } from "../../models/types"
import { useUI } from "../../ui/UIProvider"
import { Credentials, useModelActions } from "./TeamModels"

export const SECTIONS: { id: Section; label: string; Icon: typeof ImagesIcon }[] = [
  { id: "contenus", label: "Contenus", Icon: ImagesIcon },
  { id: "taches", label: "Demandes", Icon: CameraIcon },
  { id: "messages", label: "Messages", Icon: ChatCircleIcon },
  { id: "limites", label: "Limites", Icon: HandPalmIcon },
  { id: "revenus", label: "Revenus", Icon: CoinsIcon },
  { id: "dossier", label: "Dossier", Icon: FolderIcon },
]

export interface SectionProps {
  model: Model
  d: Dossier
  go: (s: Section) => void
}

export function ModelOverview({ model, d, go, mobile }: SectionProps & { mobile: boolean }) {
  const todo = alerts(model, d)
  const steps = arrival(model, d)
  const left = steps.filter((s) => !s.done).length
  const opened = !!d.access?.activatedAt

  const toTreat = todo.length > 0 && (
    <section className="lg">
      <h2 className="lg-title">À traiter</h2>
      <div className="lg-box">
        {todo.map((a) => (
          <Row key={a.key} icon={<WarningCircleIcon size={18} data-tone={a.key === "down" ? "red" : undefined} />} title={a.text} onClick={() => go(a.section)} />
        ))}
      </div>
    </section>
  )
  const arriving = left > 0 && <Arrival model={model} d={d} go={go} />

  if (mobile)
    return (
      <div className="mo-phone">
        {toTreat}
        {!opened && <AccessCard model={model} d={d} full />}
        <div className="lg-box">
          {SECTIONS.map(({ id, label, Icon }) => (
            <Row key={id} icon={<Icon size={20} />} title={label} end={<span className="lg-value tnum">{summary(id, d)}</span>} onClick={() => go(id)} />
          ))}
        </div>
        {arriving}
        <Activity model={model} d={d} go={go} />
        <Notes model={model} d={d} />
        {opened && <AccessCard model={model} d={d} full />}
      </div>
    )
  return (
    <div className="mo-over">
      <div className="mo-col">
        {toTreat}
        {arriving}
        <Activity model={model} d={d} go={go} />
      </div>
      <div className="mo-col">
        <AccessCard model={model} d={d} />
        <Notes model={model} d={d} />
      </div>
    </div>
  )
}

function summary(id: Section, d: Dossier): string {
  if (id === "contenus") return d.contents.length ? String(d.contents.length) : ""
  if (id === "taches") return String(d.tasks.filter((t) => t.status === "open").length || "")
  if (id === "messages") return String(d.messages.filter((m) => m.author === "model" && !m.readAt).length || "")
  if (id === "limites") return `${d.limits.length} sur ${LIMITS.length}`
  if (id === "revenus") return d.payments[0] ? euros(share(d.payments[0]).agency) : ""
  return d.documents.length ? String(d.documents.length) : ""
}

/** Son accès : ses identifiants et ce qu'on peut en faire. `full` : aussi l'état et l'aperçu, que l'en-tête montre déjà sur PC. */
function AccessCard({ model, d, full }: { model: Model; d: Dossier; full?: boolean }) {
  const { copy, preview, newCode, block } = useModelActions()
  const { openMenu } = useUI()
  const a = d.access
  const state = accessState(a)
  if (!a) return null
  const sendable = a.code && Date.parse(a.codeExpiresAt ?? "") > Date.now() && !a.blockedAt
  const lapsed = !sendable && !a.activatedAt && !a.blockedAt
  return (
    <section className="lg">
      <h2 className="lg-title">
        Son accès
        <button
          type="button"
          aria-label="Gérer son accès"
          onClick={(e) =>
            openMenu(e, [
              { label: a.activatedAt ? "Mot de passe oublié : nouveau code" : "Créer un autre code", icon: <KeyIcon size={15} />, onSelect: () => newCode(model) },
              a.blockedAt
                ? { label: "Rétablir l'accès", icon: <LockOpenIcon size={15} />, onSelect: () => block(model, false) }
                : { label: "Couper l'accès…", icon: <LockIcon size={15} />, danger: true, onSelect: () => block(model, true) },
            ])
          }
        >
          <DotsThreeIcon size={20} weight="bold" />
        </button>
      </h2>
      <div className="lg-box acc-card">
        {full && (
          <p className="acc-state" data-tone={state.tone}>
            <span />
            {state.label}
            {a.activatedAt && !a.blockedAt && a.lastSeenAt && <small>Vue {ago(a.lastSeenAt)}</small>}
          </p>
        )}
        <Credentials id={model.id} />
        {(full || sendable || lapsed) && (
          <div className="acc-acts">
            {sendable && (
              <button type="button" className="btn btn--primary" onClick={() => copy(accessMessage(model.name, a), `Message copié : colle-le à ${model.name}`)}>
                <CopyIcon size={15} /> Copier le message
              </button>
            )}
            {lapsed && (
              <button type="button" className="btn btn--primary" onClick={() => newCode(model)}>
                <KeyIcon size={15} /> Nouveau code
              </button>
            )}
            {full && (
              <button type="button" className="btn" onClick={() => preview(model.id)}>
                <EyeIcon size={15} /> Voir comme elle
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

const STEP_GOES: Record<string, Section> = { adult: "dossier", contract: "dossier", limits: "limites" }

/** Son arrivée, étape par étape ; la carte disparaît quand tout est fait. */
function Arrival({ model, d, go }: SectionProps) {
  const { store, act } = useModels()
  const { showAccess } = useModelActions()
  const steps = arrival(model, d)
  const tick = (key: string, on: boolean) => {
    const next = { ...d.access?.steps }
    if (on) next[key] = new Date().toISOString()
    else delete next[key]
    return act(
      () => store.updateAccess(model.id, { steps: next }),
      (all) => ({ ...all, access: all.access.map((a) => (a.modelId === model.id ? { ...a, steps: next } : a)) }),
    )
  }
  return (
    <section className="lg">
      <h2 className="lg-title">
        Son arrivée
        <small className="tnum">
          {steps.filter((s) => s.done).length} sur {steps.length}
        </small>
      </h2>
      <div className="lg-box">
        {steps.map((s) =>
          s.manual ? (
            <div key={s.key} className="lg-row step" data-done={s.done}>
              <span className="lg-icon">
                <Checkbox checked={s.done} label={s.label} onChange={(on) => tick(s.key, on)} />
              </span>
              <button type="button" className="lg-main" onClick={() => tick(s.key, !s.done)}>
                <span className="lg-text">
                  <b>{s.label}</b>
                </span>
              </button>
            </div>
          ) : s.done ? (
            <div key={s.key} className="lg-row step" data-done>
              <span className="lg-icon">
                <CheckCircleIcon size={18} weight="fill" />
              </span>
              <span className="lg-text">
                <b>{s.label}</b>
              </span>
            </div>
          ) : (
            <Row key={s.key} icon={<CircleIcon size={18} />} title={s.label} onClick={() => (STEP_GOES[s.key] ? go(STEP_GOES[s.key]) : showAccess(model.id))} />
          ),
        )}
      </div>
    </section>
  )
}

function Activity({ model, d, go }: SectionProps) {
  const [all, setAll] = useState(false)
  const events = timeline(d, model.name)
  const shown = all ? events : events.slice(0, 8)
  if (!events.length) return null
  return (
    <section className="lg">
      <h2 className="lg-title">
        Activité
        {events.length > 8 && (
          <button type="button" onClick={() => setAll(!all)}>
            {all ? "Réduire" : "Tout voir"}
          </button>
        )}
      </h2>
      <div className="lg-box feed">
        {shown.map((e) => (
          <button key={e.key} type="button" className="feed-row" data-her={e.by === "model"} onClick={() => go(e.section)}>
            <span>{e.text}</span>
            <time className="tnum">{Date.now() - Date.parse(e.at) < 86_400_000 ? fmt(new Date(e.at), "HH:mm") : relativeDay(e.at)}</time>
          </button>
        ))}
      </div>
    </section>
  )
}

/** Notes de l'équipe sur elle : elle ne les voit jamais. */
function Notes({ model, d }: { model: Model; d: Dossier }) {
  const { store, act } = useModels()
  const saved = d.access?.notes ?? ""
  const [draft, setDraft] = useState(saved)
  const editing = useRef(false)
  useEffect(() => {
    if (!editing.current) setDraft(saved)
  }, [saved])
  return (
    <section className="lg">
      <h2 className="lg-title">
        Vos notes
        <small>Elle ne les voit pas</small>
      </h2>
      <textarea
        className="textarea mo-notes"
        rows={5}
        aria-label="Vos notes"
        placeholder="Ce qu'il faut savoir sur elle"
        value={draft}
        onFocus={() => (editing.current = true)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          editing.current = false
          if (draft !== saved)
            act(
              () => store.updateAccess(model.id, { notes: draft }),
              (all) => ({ ...all, access: all.access.map((a) => (a.modelId === model.id ? { ...a, notes: draft } : a)) }),
            )
        }}
      />
    </section>
  )
}

