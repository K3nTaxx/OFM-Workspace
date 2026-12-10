import { ArrowRightIcon, ArrowsLeftRightIcon, ReceiptIcon, TrashIcon } from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"
import { debtSentence } from "../components/Balance"
import { Segmented } from "../components/Controls"
import { Sheet } from "../components/Overlays"
import type { Expense } from "../data/types"
import { euros, MEMBERS, memberName } from "../lib/expenses"
import { useIsMobile } from "../ui/useIsMobile"
import { ExpensePad } from "./ExpensePad"
import { draftKind, useExpenseForm, type ExpenseDraft, type ExpenseFormProps } from "./useExpenseForm"

/** Nouvelle dépense, remboursement ou ligne à modifier : formulaire sur PC, clavier de montant sur téléphone. */
export function ExpenseSheet({ draft, onClose, onSaved }: { draft: ExpenseDraft | null; onClose: () => void; onSaved?: (e: Expense) => void }) {
  const mobile = useIsMobile()
  // Pendant que la feuille se referme, son contenu reste affiché ; chaque ouverture repart d'un formulaire neuf
  const [seen, setSeen] = useState(draft)
  const [opening, setOpening] = useState(0)
  const [kind, setKind] = useState<Expense["kind"]>(draft ? draftKind(draft) : "expense")
  if (draft && draft !== seen) {
    setSeen(draft)
    setOpening(opening + 1)
    setKind(draftKind(draft))
  }
  const shown = draft ?? seen

  const kinds = (
    <Segmented
      className="xp-kind"
      value={kind}
      onChange={setKind}
      options={[
        { value: "expense", label: "Dépense", icon: mobile ? undefined : <ReceiptIcon size={14} /> },
        { value: "settlement", label: "Remboursement", icon: mobile ? undefined : <ArrowsLeftRightIcon size={14} /> },
      ]}
    />
  )

  const title =
    shown?.mode === "edit"
      ? kind === "settlement"
        ? "Modifier le remboursement"
        : "Modifier la dépense"
      : kind === "settlement"
        ? "Noter un remboursement"
        : "Nouvelle dépense"

  return (
    <Sheet
      open={!!draft}
      onClose={onClose}
      width={460}
      className={mobile ? "sheet--pad" : ""}
      // Téléphone : le choix dépense / remboursement prend la place du titre (un toucher ne doit pas tirer la feuille)
      title={mobile && shown?.mode === "new" ? <span onPointerDown={(e) => e.stopPropagation()}>{kinds}</span> : title}
    >
      {shown &&
        (mobile ? (
          <ExpensePad key={opening} draft={shown} kind={kind} onClose={onClose} onSaved={onSaved} />
        ) : (
          <>
            {shown.mode === "new" && <div className="xp-kinds">{kinds}</div>}
            <ExpenseForm key={opening} draft={shown} kind={kind} onClose={onClose} onSaved={onSaved} />
          </>
        ))}
    </Sheet>
  )
}

function ExpenseForm(props: ExpenseFormProps) {
  const { kind, onClose } = props
  const f = useExpenseForm(props)
  const amountRef = useRef<HTMLInputElement>(null)

  useEffect(() => amountRef.current?.focus(), [])

  const people = MEMBERS.map((m) => ({ value: m.id, label: m.id === f.me ? `${m.name} (moi)` : m.name }))

  return (
    <form
      className="xp-form"
      onSubmit={(e) => {
        e.preventDefault()
        f.save()
      }}
    >
      <label className="xp-amount" data-invalid={f.tried && !f.cents}>
        <input
          ref={amountRef}
          inputMode="decimal"
          enterKeyHint="done"
          autoComplete="off"
          placeholder="0"
          value={f.amount}
          onChange={(e) => f.setAmount(e.target.value.replace(/[^\d,.\s]/g, ""))}
          aria-label="Montant en euros"
          style={{ width: `${Math.max(1, f.amount.length) + 0.6}ch` }}
        />
        <span>€</span>
      </label>
      {f.tried && !f.cents && <p className="xp-error">Indique un montant, par exemple 12,50.</p>}

      {kind === "expense" ? (
        <>
          <input className="input xp-label" placeholder="Motif (facultatif)" value={f.label} onChange={(e) => f.setLabel(e.target.value)} maxLength={120} />
          <div className="xp-fields">
            <div className="field">
              <span className="field-label">Payé par</span>
              <Segmented value={f.paidBy} onChange={f.setPaidBy} options={people} />
            </div>
            <div className="field">
              <span className="field-label">Pour</span>
              <Segmented
                value={f.split}
                onChange={f.setSplit}
                options={[
                  { value: "shared", label: "Partagé en deux" },
                  { value: "other", label: `Pour ${memberName(f.other)}` },
                ]}
              />
            </div>
          </div>
        </>
      ) : (
        <div className="field">
          <span className="field-label">Qui rembourse qui</span>
          <div className="xp-transfer">
            <Segmented value={f.paidBy} onChange={f.setPaidBy} options={people} />
            <ArrowRightIcon size={16} className="xp-transfer-arrow" />
            <span className="xp-transfer-to">{memberName(f.other)}</span>
          </div>
        </div>
      )}

      <div className="field xp-date">
        <span className="field-label">Date</span>
        <input className="input" type="date" value={f.date} onChange={(e) => f.setDate(e.target.value)} />
      </div>

      <p className="xp-preview">
        <span className="section-title">Après ça</span>
        {!f.cents ? (
          <span className="muted">Le solde s'affiche ici</span>
        ) : f.preview ? (
          <span>{debtSentence(f.preview.from, f.preview.to, euros(f.preview.cents), f.me)}</span>
        ) : (
          <span>Vous serez quittes</span>
        )}
      </p>

      <div className="xp-actions">
        {f.editing && (
          <button type="button" className="btn btn--ghost xp-delete" onClick={f.remove}>
            <TrashIcon size={15} /> Supprimer
          </button>
        )}
        <span style={{ flex: 1 }} />
        <button type="button" className="btn" onClick={onClose}>
          Annuler
        </button>
        <button type="submit" className="btn btn--primary" disabled={f.busy}>
          {f.editing ? "Enregistrer" : kind === "settlement" ? "Noter le remboursement" : "Ajouter"}
        </button>
      </div>
    </form>
  )
}
