import { ArrowRightIcon, ArrowsLeftRightIcon, ReceiptIcon, TrashIcon } from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"
import { useAuth } from "../auth/AuthProvider"
import { debtSentence } from "../components/Balance"
import { Segmented } from "../components/Controls"
import { Sheet } from "../components/Overlays"
import type { Expense, ExpenseInput } from "../data/types"
import { useWorkspace } from "../data/workspace"
import { amountText, debts, euros, MEMBERS, memberName, parseAmount } from "../lib/expenses"
import { fmt, isValidDay } from "../lib/format"
import { useUI } from "../ui/UIProvider"
import { isMobile } from "../ui/useIsMobile"

/** Ce qu'on ouvre : une nouvelle dépense (ou un remboursement pré-rempli), ou une ligne existante à modifier. */
export type ExpenseDraft =
  | { mode: "new"; kind?: Expense["kind"]; amountCents?: number; paidBy?: string; forWhom?: string[] }
  | { mode: "edit"; expense: Expense }

const others = (id: string) => MEMBERS.filter((m) => m.id !== id).map((m) => m.id)
const everyone = () => MEMBERS.map((m) => m.id)

export function ExpenseSheet({ draft, onClose, onSaved }: { draft: ExpenseDraft | null; onClose: () => void; onSaved?: (e: Expense) => void }) {
  // Pendant que la feuille se referme, on garde son contenu affiché
  const last = useRef(draft)
  if (draft) last.current = draft
  const shown = draft ?? last.current
  const key = !shown ? "none" : shown.mode === "edit" ? shown.expense.id : `new-${shown.kind ?? "expense"}-${shown.amountCents ?? 0}`

  return (
    <Sheet
      open={!!draft}
      onClose={onClose}
      width={460}
      title={
        shown?.mode === "edit"
          ? shown.expense.kind === "settlement"
            ? "Modifier le remboursement"
            : "Modifier la dépense"
          : shown?.kind === "settlement"
            ? "Noter un remboursement"
            : "Nouvelle dépense"
      }
    >
      {shown && <ExpenseForm key={key} draft={shown} onClose={onClose} onSaved={onSaved} />}
    </Sheet>
  )
}

function ExpenseForm({ draft, onClose, onSaved }: { draft: ExpenseDraft; onClose: () => void; onSaved?: (e: Expense) => void }) {
  const { session } = useAuth()
  const { store, refresh, expenses } = useWorkspace()
  const { toast, confirm } = useUI()
  const me = session?.memberId ?? MEMBERS[0].id
  const editing = draft.mode === "edit" ? draft.expense : null

  const [kind, setKind] = useState<Expense["kind"]>(editing?.kind ?? (draft.mode === "new" ? (draft.kind ?? "expense") : "expense"))
  const [amount, setAmount] = useState(() => {
    const cents = editing?.amountCents ?? (draft.mode === "new" ? draft.amountCents : undefined)
    return cents ? amountText(cents) : ""
  })
  const [label, setLabel] = useState(editing?.label ?? "")
  const [paidBy, setPaidBy] = useState(editing?.paidBy ?? (draft.mode === "new" ? (draft.paidBy ?? me) : me))
  const initialFor = editing?.forWhom ?? (draft.mode === "new" ? draft.forWhom : undefined)
  const [split, setSplit] = useState<"shared" | "other">(initialFor && initialFor.length < MEMBERS.length ? "other" : "shared")
  const [date, setDate] = useState(editing?.date ?? fmt(new Date(), "yyyy-MM-dd"))
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // Sur téléphone, le clavier ne s'ouvre qu'au toucher : on ne force pas le focus pendant que la feuille monte
    if (!isMobile()) amountRef.current?.focus()
  }, [])

  const cents = parseAmount(amount)
  const other = others(paidBy)[0] ?? paidBy
  const forWhom = kind === "settlement" ? [other] : split === "shared" ? everyone() : others(paidBy)

  // Le solde tel qu'il sera une fois la ligne enregistrée
  const preview = cents
    ? debts([
        ...expenses.filter((e) => e.id !== editing?.id),
        { id: "apercu", kind, amountCents: cents, label, paidBy, forWhom, date, createdAt: "", updatedAt: "" },
      ])[0]
    : null

  const save = async (e?: React.FormEvent) => {
    e?.preventDefault()
    setTried(true)
    if (!cents || busy) return
    setBusy(true)
    const input: ExpenseInput = {
      kind,
      amountCents: cents,
      label: kind === "settlement" ? null : label.trim() || null,
      paidBy,
      forWhom,
      date: isValidDay(date) ? date : fmt(new Date(), "yyyy-MM-dd"),
    }
    try {
      const saved = editing ? await store.updateExpense(editing.id, input) : await store.createExpense(input)
      await refresh()
      onSaved?.(saved)
      toast(editing ? "Modifié" : kind === "settlement" ? `Remboursement de ${euros(cents)} noté` : `Dépense de ${euros(cents)} ajoutée`)
      onClose()
    } catch (err) {
      console.error(err)
      toast("L'enregistrement n'a pas abouti. Vérifie ta connexion.", "error")
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!editing) return
    const ok = await confirm({
      title: editing.kind === "settlement" ? "Supprimer ce remboursement ?" : "Supprimer cette dépense ?",
      message: `${euros(editing.amountCents)} — le solde sera recalculé sans elle.`,
      confirmLabel: "Supprimer",
      danger: true,
    })
    if (!ok) return
    await store.deleteExpense(editing.id)
    await refresh()
    toast("Supprimé")
    onClose()
  }

  return (
    <form className="xp-form" onSubmit={save}>
      {!editing && (
        <Segmented
          className="xp-kind"
          value={kind}
          onChange={setKind}
          options={[
            { value: "expense", label: "Dépense", icon: <ReceiptIcon size={14} /> },
            { value: "settlement", label: "Remboursement", icon: <ArrowsLeftRightIcon size={14} /> },
          ]}
        />
      )}

      <label className="xp-amount" data-invalid={tried && !cents}>
        <input
          ref={amountRef}
          inputMode="decimal"
          enterKeyHint="done"
          autoComplete="off"
          placeholder="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/[^\d,.\s]/g, ""))}
          aria-label="Montant en euros"
          style={{ width: `${Math.max(1, amount.length || 1) + 0.6}ch` }}
        />
        <span>€</span>
      </label>
      {tried && !cents && <p className="xp-error">Indique un montant, par exemple 12,50.</p>}

      {kind === "expense" ? (
        <>
          <input className="input xp-label" placeholder="Motif (facultatif)" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} />
          <div className="xp-fields">
            <div className="field">
              <span className="field-label">Payé par</span>
              <Segmented value={paidBy} onChange={setPaidBy} options={MEMBERS.map((m) => ({ value: m.id, label: m.id === me ? `${m.name} (moi)` : m.name }))} />
            </div>
            <div className="field">
              <span className="field-label">Pour</span>
              <Segmented
                value={split}
                onChange={setSplit}
                options={[
                  { value: "shared", label: "Partagé en deux" },
                  { value: "other", label: `Pour ${memberName(other)}` },
                ]}
              />
            </div>
          </div>
        </>
      ) : (
        <div className="field">
          <span className="field-label">Qui rembourse qui</span>
          <div className="xp-transfer">
            <Segmented value={paidBy} onChange={setPaidBy} options={MEMBERS.map((m) => ({ value: m.id, label: m.id === me ? `${m.name} (moi)` : m.name }))} />
            <ArrowRightIcon size={16} className="xp-transfer-arrow" />
            <span className="xp-transfer-to">{memberName(other)}</span>
          </div>
        </div>
      )}

      <div className="field xp-date">
        <span className="field-label">Date</span>
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>

      <p className="xp-preview" data-even={!preview}>
        <span className="section-title">Après ça</span>
        {cents ? preview ? <span>{debtSentence(preview.from, preview.to, euros(preview.cents), me)}</span> : <span>Vous serez quittes</span> : <span className="muted">Le solde s'affiche ici</span>}
      </p>

      <div className="xp-actions">
        {editing && (
          <button type="button" className="btn btn--ghost xp-delete" onClick={remove}>
            <TrashIcon size={15} /> Supprimer
          </button>
        )}
        <span style={{ flex: 1 }} />
        <button type="button" className="btn desktop-only" onClick={onClose}>
          Annuler
        </button>
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {editing ? "Enregistrer" : kind === "settlement" ? "Noter le remboursement" : "Ajouter"}
        </button>
      </div>
    </form>
  )
}
