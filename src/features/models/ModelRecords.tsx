// Les trois sections « papiers » d'une modèle : ses limites (lecture seule), ses relevés, son dossier.
import { CheckIcon, CoinsIcon, HandPalmIcon, PlusIcon, SealCheckIcon, TrashIcon } from "@phosphor-icons/react"
import { useCallback, useEffect, useState } from "react"
import { useAuth } from "../../auth/AuthProvider"
import { Segmented, Tag } from "../../components/Controls"
import { DraftInput } from "../../components/Inputs"
import { Sheet } from "../../components/Overlays"
import { amountText, MEMBERS, parseAmount } from "../../lib/expenses"
import { fmt, isValidDay } from "../../lib/format"
import { authorName, euros, LIMIT_GROUPS, limitValue, PLATFORMS, share } from "../../models/catalog"
import { DOCS, pickFiles } from "../../models/files"
import { FileMark, MediaViewer } from "../../models/Gallery"
import { useModels } from "../../models/ModelsProvider"
import { Row } from "../../models/Row"
import type { DocType, Model, ModelPayment } from "../../models/types"
import { UploadList, useUploads } from "../../models/Uploads"
import { useUI } from "../../ui/UIProvider"
import { RoomLine } from "./ModelContents"
import type { SectionProps } from "./ModelOverview"
import { useModelActions } from "./TeamModels"

export function ModelLimits({ model, d }: SectionProps) {
  if (!d.limits.length)
    return (
      <div className="empty">
        <HandPalmIcon className="empty-icon" size={44} weight="thin" />
        <strong>Pas encore remplies</strong>
        {model.name} les remplit depuis son espace, dans « Moi ».
      </div>
    )
  return (
    <div className="mo-sec mo-sec--read">
      {LIMIT_GROUPS.map((g) => (
        <section key={g.title} className="lg">
          <h2 className="lg-title">{g.title}</h2>
          <div className="lg-box">
            {g.items.map((info) => {
              const l = d.limits.find((x) => x.key === info.key)
              const v = limitValue(l?.value)
              const before = limitValue(l?.previous)
              return (
                <div key={info.key} className="lg-row lg-row--still">
                  <span className="lg-text">
                    <b>{info.label}</b>
                    {(l?.note || (before && before !== v)) && (
                      <small className="lim-said selectable">{[l?.note, before && before !== v && `Avait dit ${before.label.toLowerCase()}, changé le ${fmt(new Date(l!.updatedAt), "d MMMM")}`].filter(Boolean).join(" · ")}</small>
                    )}
                  </span>
                  {v ? <Tag color={v.color}>{v.label}</Tag> : <span className="lg-value">Pas de réponse</span>}
                </div>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

const monthLabel = (m: string) => {
  const s = fmt(m, "MMMM yyyy")
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function ModelMoney({ model, d, adding, setAdding }: SectionProps & { adding: boolean; setAdding: (v: boolean) => void }) {
  const { store, act } = useModels()
  const [open, setOpen] = useState<string | null>(null)
  const edited = d.payments.find((p) => p.id === open) ?? null
  const sums = d.payments.map(share)
  const agency = sums.reduce((n, s) => n + s.agency, 0)
  const waiting = d.payments.reduce((n, p) => n + (p.settledOn ? 0 : share(p).agency), 0)

  return (
    <div className="mo-sec mo-sec--read">
      {d.payments.length ? (
        <>
          <div className="money">
            <span>
              <small>Pour l'agence</small>
              <strong className="tnum">{euros(agency)}</strong>
            </span>
            <span>
              <small>Reste à régler</small>
              <strong className="tnum" data-wait={waiting > 0}>
                {euros(waiting)}
              </strong>
            </span>
            <span>
              <small>Pour {model.name}</small>
              <strong className="tnum">{euros(sums.reduce((n, s) => n + s.hers, 0))}</strong>
            </span>
          </div>
          <div className="lg-box">
            {d.payments.map((p) => {
              const s = share(p)
              return (
                <button key={p.id} type="button" className="rev rev--open" onClick={() => setOpen(p.id)}>
                  <span className="rev-top">
                    <b>
                      {monthLabel(p.month)}
                      <small>{p.platform}</small>
                    </b>
                    <b className="tnum">{euros(s.agency)}</b>
                  </span>
                  <span className="rev-sub">
                    <span className="tnum">
                      {euros(p.netCents)} net, {String(p.agencyPct).replace(".", ",")} % pour l'agence, {euros(s.hers)} pour elle
                    </span>
                    {p.settledOn ? <Tag color="green">Réglé</Tag> : <Tag color="orange">À régler</Tag>}
                  </span>
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <div className="empty">
          <CoinsIcon className="empty-icon" size={44} weight="thin" />
          <strong>Aucun relevé</strong>
          Un relevé par mois : {model.name} voit le même détail que vous.
          <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
            <PlusIcon size={14} weight="bold" /> Nouveau relevé
          </button>
        </div>
      )}
      <PaymentSheet
        open={adding || !!edited}
        payment={edited}
        pct={model.agencyPct}
        onClose={() => {
          setAdding(false)
          setOpen(null)
        }}
        onSave={(input, settledOn) => act(() => (edited ? store.updatePayment(edited.id, { ...input, settledOn }) : store.addPayment(model.id, input)))}
        onDelete={(p) => act(() => store.deletePayment(p.id))}
      />
    </div>
  )
}

type PaymentFields = Pick<ModelPayment, "month" | "platform" | "netCents" | "agencyPct" | "note">
const pctText = (n: number | null) => (n === null ? "" : String(n).replace(".", ","))
const parsePct = (s: string) => {
  const n = Number(s.replace(",", ".").replace("%", "").trim())
  return s.trim() && Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n * 100) / 100 : null
}

function PaymentSheet({ open, payment, pct, onClose, onSave, onDelete }: { open: boolean; payment: ModelPayment | null; pct: number | null; onClose: () => void; onSave: (p: PaymentFields, settledOn: string | null) => void; onDelete: (p: ModelPayment) => void }) {
  const [seen, setSeen] = useState<ModelPayment | null>(null)
  const [month, setMonth] = useState("")
  const [platform, setPlatform] = useState(PLATFORMS[0])
  const [net, setNet] = useState("")
  const [part, setPart] = useState("")
  const [note, setNote] = useState("")
  const [settled, setSettled] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    const now = new Date()
    setSeen(payment)
    // Par défaut le mois qui vient de se terminer
    setMonth(payment?.month.slice(0, 7) ?? fmt(new Date(now.getFullYear(), now.getMonth() - 1, 1), "yyyy-MM"))
    setPlatform(payment?.platform ?? PLATFORMS[0])
    setNet(payment ? amountText(payment.netCents) : "")
    setPart(pctText(payment?.agencyPct ?? pct))
    setNote(payment?.note ?? "")
    setSettled(payment?.settledOn ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, payment?.id])

  const netCents = parseAmount(net)
  const agencyPct = parsePct(part)
  const ready = /^\d{4}-\d{2}$/.test(month) && netCents !== null && agencyPct !== null
  const s = ready ? share({ netCents, agencyPct }) : null
  return (
    <Sheet open={open} onClose={onClose} title={seen ? "Relevé" : "Nouveau relevé"} width={440}>
      <form
        className="form mo-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!ready) return
          onSave({ month: `${month}-01`, platform, netCents, agencyPct, note: note.trim() || null }, settled)
          onClose()
        }}
      >
        <Segmented className="mo-wide" value={platform} options={PLATFORMS.map((p) => ({ value: p, label: p }))} onChange={setPlatform} />
        <label className="field">
          <span className="field-label">Mois</span>
          <input className="input" type="month" required value={month} onChange={(e) => setMonth(e.target.value)} />
        </label>
        <div className="mo-pair">
          <label className="field">
            <span className="field-label">Reçu après commission</span>
            <span className="input-unit">
              <input className="input" inputMode="decimal" placeholder="0" value={net} onChange={(e) => setNet(e.target.value)} />
              <span>€</span>
            </span>
          </label>
          <label className="field">
            <span className="field-label">Part agence</span>
            <span className="input-unit">
              <input className="input" inputMode="decimal" placeholder="0" value={part} onChange={(e) => setPart(e.target.value)} />
              <span>%</span>
            </span>
          </label>
        </div>
        <div className="split-sum" data-on={!!s}>
          <span>
            <small>Pour l'agence</small>
            <b className="tnum">{s ? euros(s.agency) : "0 €"}</b>
          </span>
          <span>
            <small>Pour elle</small>
            <b className="tnum">{s ? euros(s.hers) : "0 €"}</b>
          </span>
        </div>
        <label className="field">
          <span className="field-label">Note, qu'elle voit aussi</span>
          <input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {seen && (
          <button type="button" className="mo-check" aria-pressed={!!settled} onClick={() => setSettled(settled ? null : new Date().toLocaleDateString("sv"))}>
            <span className="checkbox" data-checked={!!settled}>
              {settled && <CheckIcon size={11} weight="bold" />}
            </span>
            {settled ? `Réglé le ${fmt(settled, "d MMMM")}` : "Réglé"}
          </button>
        )}
        <div className="mo-acts">
          {seen && (
            <button
              type="button"
              className="btn btn--ghost btn--danger"
              onClick={() => {
                onDelete(seen)
                onClose()
              }}
            >
              <TrashIcon size={15} /> Supprimer
            </button>
          )}
          <button type="submit" className="btn btn--primary" disabled={!ready}>
            {seen ? "Enregistrer" : "Ajouter"}
          </button>
        </div>
      </form>
    </Sheet>
  )
}

const dayText = (d: string | null) => d ?? ""
const parseDayText = (s: string) => (s === "" ? null : isValidDay(s) ? s : undefined)
const pctOrNothing = (s: string) => (s.trim() === "" ? null : (parsePct(s) ?? undefined))

export function ModelPapers({ model, d, onRemoved }: SectionProps & { onRemoved: () => void }) {
  const { store, act } = useModels()
  const { confirm, openMenu, toast } = useUI()
  const { session } = useAuth()
  const { add } = useUploads()
  const { remove } = useModelActions()
  const [index, setIndex] = useState<number | null>(null)
  const close = useCallback(() => setIndex(null), [])
  const identity = d.documents.find((f) => f.docType === "identity" && f.path)

  const set = (patch: Partial<Pick<Model, "agencyPct" | "signedOn" | "owner" | "adultCheckedAt" | "adultCheckedBy">>) =>
    act(
      () => store.updateModel(model.id, patch),
      (all) => ({ ...all, models: all.models.map((m) => (m.id === model.id ? { ...m, ...patch } : m)) }),
    )

  const checkAdult = async () => {
    const ok = await confirm({
      title: `${model.name} est majeure ?`,
      message: "Tu as regardé sa pièce d'identité et sa date de naissance. Ton nom et la date sont enregistrés, et l'envoi de contenus s'ouvre.",
      confirmLabel: "Oui, j'ai vérifié",
    })
    if (ok && (await set({ adultCheckedAt: new Date().toISOString(), adultCheckedBy: session?.memberId ?? null }))) toast("Majorité vérifiée : elle peut envoyer ses contenus")
  }

  const upload = async (docType: DocType) => {
    const files = await pickFiles(DOCS)
    if (files.length) add(files, { modelId: model.id, purpose: "document", docType })
  }

  return (
    <div className="mo-sec mo-sec--read">
      <section className="lg">
        <h2 className="lg-title">Contrat</h2>
        <div className="lg-box">
          <label className="lg-row lg-row--still">
            <span className="lg-text">
              <b>Part de l'agence</b>
            </span>
            <span className="mo-pct">
              <DraftInput className="input input--bare" inputMode="decimal" placeholder="À fixer" value={model.agencyPct} format={pctText} parse={pctOrNothing} onSave={(agencyPct) => set({ agencyPct })} />
              {model.agencyPct !== null && "%"}
            </span>
          </label>
          <label className="lg-row lg-row--still">
            <span className="lg-text">
              <b>Signé le</b>
            </span>
            <DraftInput className="input input--bare mo-date" type="date" value={model.signedOn} format={dayText} parse={parseDayText} onSave={(signedOn) => set({ signedOn })} />
          </label>
          <div className="lg-row lg-row--still">
            <span className="lg-text">
              <b>Suivie par</b>
            </span>
            <Segmented value={model.owner ?? "tous"} options={[...MEMBERS.map((m) => ({ value: m.id, label: m.name })), { value: "tous", label: "Vous deux" }]} onChange={(v) => set({ owner: v === "tous" ? null : v })} />
          </div>
        </div>
      </section>

      <section className="lg">
        <h2 className="lg-title">Majorité</h2>
        <div className="lg-box">
          <div className="lg-row lg-row--still">
            <span className="lg-icon" data-ok={!!model.adultCheckedAt}>
              <SealCheckIcon size={20} weight={model.adultCheckedAt ? "fill" : "regular"} />
            </span>
            <span className="lg-text">
              <b>{model.adultCheckedAt ? "Vérifiée" : "À vérifier"}</b>
              <small>{model.adultCheckedAt ? `Par ${authorName(model.adultCheckedBy ?? "l'équipe")}, le ${fmt(new Date(model.adultCheckedAt), "d MMMM yyyy")}` : identity ? "Pièce reçue" : "Pièce d'identité pas encore reçue"}</small>
            </span>
            {model.adultCheckedAt ? (
              <button type="button" className="btn btn--ghost" onClick={() => set({ adultCheckedAt: null, adultCheckedBy: null })}>
                Annuler
              </button>
            ) : (
              <>
                {identity && (
                  <button type="button" className="btn" onClick={() => setIndex(d.documents.indexOf(identity))}>
                    Regarder
                  </button>
                )}
                <button type="button" className="btn btn--primary" onClick={checkAdult}>
                  Vérifiée
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="lg">
        <h2 className="lg-title">
          Documents
          <button
            type="button"
            onClick={(e) =>
              openMenu(e, [
                { label: "Contrat signé", onSelect: () => upload("contract") },
                { label: "Autre document", onSelect: () => upload("other") },
              ])
            }
          >
            <PlusIcon size={13} weight="bold" /> Ajouter
          </button>
        </h2>
        <UploadList of={(t) => t.modelId === model.id && t.purpose === "document"} gap={8} />
        <div className="lg-box">
          {d.documents.map((f, i) => (
            <Row
              key={f.id}
              icon={<FileMark file={f} size={20} />}
              title={f.docType === "identity" ? "Pièce d'identité" : f.name}
              sub={`${f.addedBy === "model" ? model.name : authorName(f.addedBy)}, ${fmt(new Date(f.createdAt), "d MMMM yyyy")}`}
              onClick={() => setIndex(i)}
            />
          ))}
          {!d.documents.length && <p className="lg-none">Contrat, autorisations : {model.name} les retrouve dans son espace</p>}
        </div>
      </section>
      <RoomLine />

      <button type="button" className="btn btn--ghost btn--danger mo-remove" onClick={async () => (await remove(model)) && onRemoved()}>
        <TrashIcon size={15} /> Supprimer {model.name}
      </button>

      <MediaViewer
        files={d.documents}
        index={index}
        onIndex={setIndex}
        onClose={close}
        title={(f) => (f.docType === "identity" ? "Pièce d'identité" : f.name)}
        panel={(f) => (
          <div className="mp">
            {f.docType === "identity" && !model.adultCheckedAt && (
              <button type="button" className="btn btn--primary" onClick={checkAdult}>
                <SealCheckIcon size={16} /> Elle est majeure
              </button>
            )}
            {f.docType === "identity" && model.adultCheckedAt && <p>Majorité vérifiée. Tu n'as plus besoin de garder cette pièce ici.</p>}
            <button
              type="button"
              className="btn btn--ghost btn--danger mp-out"
              onClick={async () => (await confirm({ title: "Effacer ce document ?", message: "Il est effacé pour vous et pour elle.", confirmLabel: "Effacer", danger: true })) && act(() => store.deleteFile(f))}
            >
              <TrashIcon size={15} /> Effacer
            </button>
          </div>
        )}
      />
    </div>
  )
}
