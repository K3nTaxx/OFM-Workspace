import { CaretLeftIcon, EyeIcon, PlusIcon, UserCirclePlusIcon } from "@phosphor-icons/react"
import { motion } from "framer-motion"
import { useEffect, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { useAuth } from "../auth/AuthProvider"
import { SLIDE, useIndicator } from "../components/Controls"
import { InlineText } from "../components/Inputs"
import { Sheet } from "../components/Overlays"
import { Toolbar } from "../components/Toolbar"
import { ModelContents } from "../features/models/ModelContents"
import { ModelFace } from "../features/models/ModelFace"
import { ModelOverview, SECTIONS } from "../features/models/ModelOverview"
import { ModelLimits, ModelMoney, ModelPapers } from "../features/models/ModelRecords"
import { ModelTasks } from "../features/models/ModelTasks"
import { useModelActions } from "../features/models/TeamModels"
import { ago } from "../lib/format"
import { accessState, alerts, dossier, pendingCount, type Section } from "../models/catalog"
import { useModels } from "../models/ModelsProvider"
import { Thread } from "../models/Thread"
import type { Model } from "../models/types"
import { useIsMobile } from "../ui/useIsMobile"

const TABS: { id: Section; label: string }[] = [{ id: "apercu", label: "Aperçu" }, ...SECTIONS]

/** Où elle en est, en une ligne, dans la liste. */
function status(model: Model, d: ReturnType<typeof dossier>): string {
  const first = alerts(model, d)[0]
  if (first) return first.text
  const s = accessState(d.access)
  return s.tone === "ok" && d.access?.lastSeenAt ? `Vue ${ago(d.access.lastSeenAt)}` : s.label
}

export function Models() {
  const { data, ready } = useModels()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const mobile = useIsMobile()
  const [naming, setNaming] = useState(false)
  // Une demande ou un relevé à ajouter : le bouton est dans la barre du haut
  const [adding, setAdding] = useState<Section | null>(null)

  const picked = data.models.find((m) => m.id === params.get("m"))
  const model = picked ?? (mobile ? undefined : data.models[0])
  const asked = params.get("s") as Section | null
  const section: Section = TABS.some((t) => t.id === asked) ? asked! : "apercu"
  const go = (s: Section, id = model?.id) => setParams(s === "apercu" ? { m: id! } : { m: id!, s })

  useEffect(() => {
    if (params.get("nouvelle")) {
      setNaming(true)
      setParams({}, { replace: true })
    }
  }, [params, setParams])

  const add = section === "taches" || section === "revenus" ? { label: section === "taches" ? "Nouvelle demande" : "Nouveau relevé", run: () => setAdding(section) } : null
  const create = (
    <button type="button" className="btn btn--primary" onClick={() => setNaming(true)} aria-label="Nouvelle modèle">
      <PlusIcon size={15} weight="bold" /> Nouvelle modèle
    </button>
  )
  const sheet = (
    <NewModelSheet
      open={naming}
      onClose={() => setNaming(false)}
      onCreated={(id) => setParams({ m: id })}
    />
  )

  if (mobile) {
    const title = !model ? "Modèles" : section === "apercu" ? model.name : TABS.find((t) => t.id === section)!.label
    return (
      <>
        <Toolbar>
          <button
            type="button"
            className="btn btn--ghost btn--icon toolbar-back"
            aria-label="Retour"
            onClick={() => (!model ? navigate("/profils") : section === "apercu" ? setParams({}) : go("apercu"))}
          >
            <CaretLeftIcon size={22} />
          </button>
          <div className="toolbar-title">
            {title}
            {model && section !== "apercu" && <small>{model.name}</small>}
          </div>
          <div className="toolbar-spacer" />
          <div className="toolbar-group">
            {!model && create}
            {add && (
              <button type="button" className="btn btn--primary" aria-label={add.label} onClick={add.run}>
                <PlusIcon size={15} weight="bold" />
              </button>
            )}
          </div>
        </Toolbar>
        {ready && (model ? <Body key={`${model.id}-${section}`} model={model} section={section} go={go} mobile adding={adding === section} setAdding={(v) => setAdding(v ? section : null)} onRemoved={() => setParams({})} /> : <List models={data.models} onOpen={(id) => setParams({ m: id })} onAdd={() => setNaming(true)} />)}
        {sheet}
      </>
    )
  }

  return (
    <>
      <Toolbar>
        <div className="toolbar-title">
          Modèles
          {data.models.length > 0 && <small className="tnum">{data.models.length}</small>}
        </div>
        <div className="toolbar-spacer" />
        <div className="toolbar-group">
          {add && (
            <button type="button" className="btn" onClick={add.run}>
              <PlusIcon size={14} weight="bold" /> {add.label}
            </button>
          )}
          {create}
        </div>
      </Toolbar>
      {ready &&
        (model ? (
          <div className="mo">
            <div className="mo-list">
              <List models={data.models} active={model.id} onOpen={(id) => setParams(section === "apercu" ? { m: id } : { m: id, s: section })} onAdd={() => setNaming(true)} />
            </div>
            <div className="mo-main">
              <Head model={model} section={section} go={go} />
              <Body key={`${model.id}-${section}`} model={model} section={section} go={go} mobile={false} adding={adding === section} setAdding={(v) => setAdding(v ? section : null)} onRemoved={() => setParams({})} />
            </div>
          </div>
        ) : (
          <List models={[]} onOpen={() => {}} onAdd={() => setNaming(true)} />
        ))}
      {sheet}
    </>
  )
}

function List({ models, active, onOpen, onAdd }: { models: Model[]; active?: string; onOpen: (id: string) => void; onAdd: () => void }) {
  const { data } = useModels()
  if (!models.length)
    return (
      <div className="page-scroll mo-none">
        <div className="empty">
          <UserCirclePlusIcon className="empty-icon" size={44} weight="thin" />
          <strong>Aucune modèle</strong>
          Passe un profil dans « Nos modèles » : son espace et ses identifiants se créent tout seuls.
          <button type="button" className="btn btn--primary" onClick={onAdd}>
            <PlusIcon size={14} weight="bold" /> Nouvelle modèle
          </button>
        </div>
      </div>
    )
  return (
    <div className="page-scroll">
      <div className="ml">
        {models.map((m) => {
          const d = dossier(data, m.id)
          const n = pendingCount(m, d)
          return (
            <button key={m.id} type="button" className="ml-row" data-active={m.id === active} onClick={() => onOpen(m.id)}>
              <ModelFace model={m} />
              <span className="lg-text">
                <b>{m.name}</b>
                <small>{status(m, d)}</small>
              </span>
              {n > 0 && <span className="nav-badge tnum">{n}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Head({ model, section, go }: { model: Model; section: Section; go: (s: Section) => void }) {
  const { data, store, act } = useModels()
  const { preview } = useModelActions()
  const d = dossier(data, model.id)
  const state = accessState(d.access)
  const tabs = useRef<HTMLDivElement>(null)
  const line = useIndicator(tabs, '[aria-selected="true"]', section)
  const waiting = alerts(model, d)
  return (
    <header className="mo-head">
      <div className="mo-id">
        <ModelFace model={model} />
        <div>
          <InlineText className="mo-name" value={model.name} onSave={(name) => name && act(() => store.updateModel(model.id, { name }))} />
          <p className="acc-state" data-tone={state.tone}>
            <span />
            {state.label}
            {state.tone === "ok" && d.access?.lastSeenAt && <small>Vue {ago(d.access.lastSeenAt)}</small>}
          </p>
        </div>
        <button type="button" className="btn" onClick={() => preview(model.id)}>
          <EyeIcon size={15} /> Voir comme elle
        </button>
      </div>
      <div ref={tabs} className="tabs mo-tabs" role="tablist">
        {TABS.map((t) => {
          const n = waiting.filter((a) => a.section === t.id).reduce((s, a) => s + (a.count ?? 0), 0)
          return (
            <button key={t.id} type="button" role="tab" className="tab" aria-selected={section === t.id} onClick={() => go(t.id)}>
              {t.label}
              {n > 0 && <span className="nav-badge tnum">{n}</span>}
            </button>
          )
        })}
        {line && <motion.span className="tab-underline" initial={false} animate={{ x: line.x, width: line.width }} transition={SLIDE} />}
      </div>
    </header>
  )
}

interface BodyProps {
  model: Model
  section: Section
  go: (s: Section) => void
  mobile: boolean
  adding: boolean
  setAdding: (v: boolean) => void
  onRemoved: () => void
}

function Body({ model, section, go, mobile, adding, setAdding, onRemoved }: BodyProps) {
  const { data } = useModels()
  const { session } = useAuth()
  const d = dossier(data, model.id)
  const p = { model, d, go }
  if (section === "messages") return <Thread modelId={model.id} me={session?.memberId ?? "equipe"} messages={d.messages} empty={`Écris à ${model.name} : elle reçoit le message dans son espace`} />
  return (
    <div className="page-scroll mo-body">
      {section === "apercu" && <ModelOverview {...p} mobile={mobile} />}
      {section === "contenus" && <ModelContents {...p} />}
      {section === "taches" && <ModelTasks {...p} adding={adding} setAdding={setAdding} />}
      {section === "limites" && <ModelLimits {...p} />}
      {section === "revenus" && <ModelMoney {...p} adding={adding} setAdding={setAdding} />}
      {section === "dossier" && <ModelPapers {...p} onRemoved={onRemoved} />}
    </div>
  )
}

/** Une modèle sans passer par les profils : un prénom suffit, l'accès se crée avec. */
function NewModelSheet({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { create } = useModelActions()
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setName("")
  }, [open])
  return (
    <Sheet open={open} onClose={onClose} title="Nouvelle modèle" width={380}>
      <form
        className="form mo-form"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!name.trim() || busy) return
          setBusy(true)
          const id = await create(name.trim())
          setBusy(false)
          if (!id) return
          onClose()
          onCreated(id)
        }}
      >
        <label className="field">
          <span className="field-label">Prénom</span>
          <input autoFocus className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="mo-acts">
          <button type="submit" className="btn btn--primary" disabled={!name.trim() || busy}>
            {busy ? <span className="spinner" /> : "Créer son espace"}
          </button>
        </div>
      </form>
    </Sheet>
  )
}
