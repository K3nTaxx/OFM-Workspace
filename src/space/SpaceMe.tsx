import { CaretLeftIcon, CoinsIcon, DeviceMobileIcon, FolderIcon, HandPalmIcon, IdentificationCardIcon, KeyIcon, NoteIcon, PlusIcon, SignOutIcon, TrashIcon } from "@phosphor-icons/react"
import { useCallback, useEffect, useState, type ReactNode } from "react"
import { useNavigate } from "react-router-dom"
import { Tag } from "../components/Controls"
import { Sheet } from "../components/Overlays"
import { Toolbar } from "../components/Toolbar"
import { fmt } from "../lib/format"
import { euros, LIMIT_GROUPS, LIMIT_VALUES, LIMITS, share, type LimitInfo } from "../models/catalog"
import { DOCS, MEDIA, pickFiles } from "../models/files"
import { FileMark, MediaViewer } from "../models/Gallery"
import { useModels } from "../models/ModelsProvider"
import { Row } from "../models/Row"
import type { DocType, LimitValue, ModelLimit } from "../models/types"
import { UploadList, useUploads } from "../models/Uploads"
import { useUI } from "../ui/UIProvider"
import { auth } from "./auth"
import { PASSWORD_MIN, Secret } from "./SpaceLogin"
import { useMine } from "./Space"

const monthName = (m: string) => {
  const s = fmt(m, "MMMM yyyy")
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Une page de « Moi », avec son retour. */
function Sub({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  const navigate = useNavigate()
  return (
    <>
      <Toolbar>
        <button type="button" className="btn btn--ghost btn--icon toolbar-back" onClick={() => navigate("/moi")} aria-label="Moi">
          <CaretLeftIcon size={18} />
        </button>
        <div className="toolbar-title">{title}</div>
        <div className="toolbar-spacer" />
        {action && <div className="toolbar-group">{action}</div>}
      </Toolbar>
      <div className="page-scroll">
        <div className="sp-col">{children}</div>
      </div>
    </>
  )
}

export function SpaceAccount({ login, onOut }: { login: string | null; onOut: () => void }) {
  const navigate = useNavigate()
  const { confirm } = useUI()
  const { model, limits, payments, documents } = useMine()
  const [sheet, setSheet] = useState<"password" | "phone" | null>(null)
  const standalone = window.matchMedia("(display-mode: standalone)").matches
  const value = (v: string) => <span className="lg-value tnum">{v}</span>
  const last = payments[0]
  return (
    <>
      <Toolbar>
        <div className="toolbar-title">Moi</div>
      </Toolbar>
      <div className="page-scroll">
        <div className="sp-col">
          <header className="sp-me">
            <span className="sp-face">{model.name.charAt(0).toUpperCase()}</span>
            <span>
              <strong>{model.name}</strong>
              <small className="selectable">{login ?? "Aperçu"}</small>
            </span>
          </header>
          <div className="lg-box">
            <Row icon={<HandPalmIcon size={20} />} title="Mes limites" end={value(`${limits.length} sur ${LIMITS.length}`)} onClick={() => navigate("/moi/limites")} />
            <Row icon={<CoinsIcon size={20} />} title="Mes revenus" end={value(last ? euros(share(last).hers) : "")} onClick={() => navigate("/moi/revenus")} />
            <Row icon={<FolderIcon size={20} />} title="Mes documents" end={value(documents.length ? String(documents.length) : "")} onClick={() => navigate("/moi/documents")} />
          </div>
          {login && (
            <div className="lg-box">
              <Row icon={<KeyIcon size={20} />} title="Changer mon mot de passe" onClick={() => setSheet("password")} />
              {!standalone && <Row icon={<DeviceMobileIcon size={20} />} title="Mettre sur mon écran d'accueil" onClick={() => setSheet("phone")} />}
            </div>
          )}
          {login && (
            <div className="lg-box">
              <button
                type="button"
                className="lg-row lg-row--danger"
                onClick={async () => (await confirm({ title: "Te déconnecter ?", message: `Ton identifiant : ${login}`, confirmLabel: "Me déconnecter" })) && onOut()}
              >
                <span className="lg-icon">
                  <SignOutIcon size={20} />
                </span>
                <span className="lg-text">
                  <b>Me déconnecter</b>
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
      <PasswordSheet open={sheet === "password"} login={login} onClose={() => setSheet(null)} />
      <Sheet open={sheet === "phone"} onClose={() => setSheet(null)} title="Sur ton écran d'accueil" width={420}>
        <ol className="sp-steps">
          <li>
            Sur iPhone, ouvre cette page dans Safari et touche le bouton <b>Partager</b>. Sur Android, touche les <b>trois points</b> de Chrome.
          </li>
          <li>
            Choisis <b>Sur l'écran d'accueil</b>.
          </li>
          <li>
            L'icône s'appelle <b>Mon espace</b>, rien d'autre n'est écrit.
          </li>
        </ol>
      </Sheet>
    </>
  )
}

function PasswordSheet({ open, login, onClose }: { open: boolean; login: string | null; onClose: () => void }) {
  const { toast } = useUI()
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setPassword("")
    setError("")
  }, [open])
  return (
    <Sheet open={open} onClose={onClose} title="Nouveau mot de passe" width={400}>
      <form
        className="ts"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          try {
            await auth.setPassword(password)
            toast("Mot de passe changé")
            onClose()
          } catch {
            setError("Ça n'a pas marché. Essaie un autre mot de passe.")
          }
          setBusy(false)
        }}
      >
        <input hidden readOnly value={login ?? ""} autoComplete="username" />
        <Secret aria-label="Nouveau mot de passe" autoComplete="new-password" minLength={PASSWORD_MIN} value={password} onChange={setPassword} />
        <p className={error ? "gate-error" : "gate-rule"}>{error || `${PASSWORD_MIN} caractères au moins`}</p>
        <div className="ts-acts">
          <button type="submit" className="btn btn--primary" disabled={password.length < PASSWORD_MIN || busy}>
            {busy ? <span className="spinner" /> : "Enregistrer"}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

/** Ses limites : elle répond, elle change quand elle veut, l'équipe est prévenue. */
export function SpaceLimits() {
  const { store, act } = useModels()
  const { model, limits } = useMine()
  const set = (key: string, value: LimitValue, note?: string | null) =>
    act(
      () => store.setLimit(model.id, key, value, note),
      (d) => {
        const old = d.limits.find((l) => l.modelId === model.id && l.key === key)
        const next: ModelLimit = { modelId: model.id, key, value, previous: old?.previous ?? null, note: note === undefined ? (old?.note ?? null) : note, updatedAt: new Date().toISOString() }
        return { ...d, limits: [...d.limits.filter((l) => l !== old), next] }
      },
    )
  return (
    <Sub title="Mes limites">
      <p className="sp-lead">Tu peux changer d'avis à tout moment. Ce que tu refuses ne peut plus t'être demandé.</p>
      {LIMIT_GROUPS.map((g) => (
        <section key={g.title} className="lg">
          <h2 className="lg-title">{g.title}</h2>
          <div className="lg-box">
            {g.items.map((info) => (
              <LimitRow key={info.key} info={info} limit={limits.find((l) => l.key === info.key) ?? null} onSet={(v, note) => set(info.key, v, note)} />
            ))}
          </div>
        </section>
      ))}
    </Sub>
  )
}

function LimitRow({ info, limit, onSet }: { info: LimitInfo; limit: ModelLimit | null; onSet: (v: LimitValue, note?: string | null) => void }) {
  const [note, setNote] = useState<string | null>(null)
  const save = () => {
    if (limit && note !== null && note.trim() !== (limit.note ?? "")) onSet(limit.value, note.trim() || null)
    setNote(null)
  }
  return (
    <div className="lim">
      <div className="lim-text">
        <b>{info.label}</b>
        {info.hint && <small>{info.hint}</small>}
      </div>
      <div className="lim-set" role="group" aria-label={info.label}>
        {LIMIT_VALUES.map((v) => (
          <button key={v.value} type="button" data-value={v.value} aria-pressed={limit?.value === v.value} onClick={() => onSet(v.value)}>
            {v.short}
          </button>
        ))}
      </div>
      {limit &&
        (note === null ? (
          <button type="button" className="lim-note" data-empty={!limit.note} onClick={() => setNote(limit.note ?? "")}>
            {limit.note ?? (
              <>
                <NoteIcon size={14} /> Préciser
              </>
            )}
          </button>
        ) : (
          <textarea autoFocus className="textarea" rows={2} maxLength={500} aria-label={`Préciser : ${info.label}`} value={note} onChange={(e) => setNote(e.target.value)} onBlur={save} />
        ))}
    </div>
  )
}

export function SpaceMoney() {
  const { payments } = useMine()
  const total = payments.reduce((n, p) => n + share(p).hers, 0)
  return (
    <Sub title="Mes revenus">
      {payments.length ? (
        <>
          <header className="sp-sum">
            <small>Pour toi, en tout</small>
            <strong className="tnum">{euros(total)}</strong>
          </header>
          <div className="lg-box">
            {payments.map((p) => {
              const s = share(p)
              return (
                <div key={p.id} className="rev">
                  <span className="rev-top">
                    <b>{monthName(p.month)}</b>
                    <b className="tnum">{euros(s.hers)}</b>
                  </span>
                  <span className="rev-sub">
                    <span className="tnum">
                      {p.platform} : {euros(p.netCents)}, dont {euros(s.agency)} pour l'agence ({String(p.agencyPct).replace(".", ",")} %)
                    </span>
                    {p.settledOn ? <Tag color="green">Réglé le {fmt(p.settledOn, "d MMM").replace(".", "")}</Tag> : <Tag>À régler</Tag>}
                  </span>
                  {p.note && <span className="rev-note">{p.note}</span>}
                </div>
              )
            })}
          </div>
        </>
      ) : (
        <div className="empty">
          <CoinsIcon className="empty-icon" size={44} weight="thin" />
          <strong>Pas encore de revenus</strong>
          Chaque mois, le détail s'affiche ici.
        </div>
      )}
    </Sub>
  )
}

export function SpaceDocuments() {
  const { store, act } = useModels()
  const { confirm, openMenu } = useUI()
  const { add } = useUploads()
  const { model, documents } = useMine()
  const [index, setIndex] = useState<number | null>(null)
  const close = useCallback(() => setIndex(null), [])
  const identity = documents.some((d) => d.docType === "identity" && d.path)

  const send = async (docType: DocType) => {
    const files = await pickFiles(docType === "identity" ? `${MEDIA.split(",")[0]},application/pdf` : DOCS)
    if (files.length) add(files, { modelId: model.id, purpose: "document", docType })
  }
  const choose = (e: React.MouseEvent) =>
    openMenu(e, [
      { label: "Ma pièce d'identité", icon: <IdentificationCardIcon size={16} />, onSelect: () => send("identity") },
      { label: "Un autre document", icon: <FolderIcon size={16} />, onSelect: () => send("other") },
    ])

  return (
    <Sub
      title="Mes documents"
      action={
        <button type="button" className="btn btn--primary" aria-label="Ajouter un document" onClick={choose}>
          <PlusIcon size={15} weight="bold" /> Ajouter
        </button>
      }
    >
      {!model.adultCheckedAt && !identity && (
        <button type="button" className="sp-id" onClick={() => send("identity")}>
          <IdentificationCardIcon size={30} weight="light" />
          <span>
            <b>Ajouter ma pièce d'identité</b>
            <small>Elle sert à vérifier que tu es majeure. Tu peux l'effacer ensuite.</small>
          </span>
        </button>
      )}
      <UploadList of={(t) => t.purpose === "document"} />
      {documents.length > 0 && (
        <div className="lg-box">
          {documents.map((d, i) => (
            <Row
              key={d.id}
              icon={<FileMark file={d} size={22} />}
              title={d.docType === "identity" ? "Pièce d'identité" : d.name}
              sub={d.addedBy === "model" ? `Ajouté le ${fmt(new Date(d.createdAt), "d MMMM")}` : `Déposé par l'équipe le ${fmt(new Date(d.createdAt), "d MMMM")}`}
              end={d.docType === "identity" ? model.adultCheckedAt ? <Tag color="green">Vérifiée</Tag> : <Tag color="orange">En vérification</Tag> : undefined}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
      )}
      {!documents.length && identity === false && model.adultCheckedAt && (
        <div className="empty">
          <FolderIcon className="empty-icon" size={44} weight="thin" />
          Aucun document
        </div>
      )}
      <MediaViewer
        files={documents}
        index={index}
        onIndex={setIndex}
        onClose={close}
        title={(d) => (d.docType === "identity" ? "Pièce d'identité" : d.name)}
        panel={(d) =>
          d.addedBy === "model" ? (
            <div className="mp">
              <button
                type="button"
                className="btn btn--ghost btn--danger mp-out"
                onClick={async () => (await confirm({ title: "Effacer ce document ?", message: "Il est effacé pour toi et pour l'équipe.", confirmLabel: "Effacer", danger: true })) && act(() => store.deleteFile(d))}
              >
                <TrashIcon size={16} /> Effacer
              </button>
            </div>
          ) : null
        }
      />
    </Sub>
  )
}

