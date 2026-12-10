import { useState } from "react"
import { useAuth } from "../auth/AuthProvider"
import type { Expense, ExpenseInput } from "../data/types"
import { useWorkspace } from "../data/workspace"
import { amountText, debts, euros, MEMBERS, parseAmount } from "../lib/expenses"
import { fmt, isValidDay } from "../lib/format"
import { useUI } from "../ui/UIProvider"

/** Ce qu'on ouvre : une nouvelle dépense (ou un remboursement pré-rempli), ou une ligne existante à modifier. */
export type ExpenseDraft =
  | { mode: "new"; kind?: Expense["kind"]; amountCents?: number; paidBy?: string; forWhom?: string[] }
  | { mode: "edit"; expense: Expense }

export const draftKind = (d: ExpenseDraft): Expense["kind"] => (d.mode === "edit" ? d.expense.kind : (d.kind ?? "expense"))

export interface ExpenseFormProps {
  draft: ExpenseDraft
  kind: Expense["kind"]
  onClose: () => void
  onSaved?: (e: Expense) => void
}

const today = () => fmt(new Date(), "yyyy-MM-dd")

/** Tout le fonctionnement du formulaire de dépense, commun à la version PC (ExpenseForm) et téléphone (ExpensePad). */
export function useExpenseForm({ draft, kind, onClose, onSaved }: ExpenseFormProps) {
  const { session } = useAuth()
  const { store, refresh, expenses } = useWorkspace()
  const { toast, confirm } = useUI()
  const me = session?.memberId ?? MEMBERS[0].id
  const editing = draft.mode === "edit" ? draft.expense : null
  const start = draft.mode === "edit" ? draft.expense : draft

  const [amount, setAmount] = useState(start.amountCents ? amountText(start.amountCents) : "")
  const [label, setLabel] = useState(editing?.label ?? "")
  const [paidBy, setPaidBy] = useState<string>(start.paidBy ?? me)
  const [split, setSplit] = useState<"shared" | "other">(start.forWhom && start.forWhom.length < MEMBERS.length && kind === "expense" ? "other" : "shared")
  const [date, setDate] = useState(editing?.date ?? today())
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)

  const cents = parseAmount(amount)
  const others = MEMBERS.filter((m) => m.id !== paidBy).map((m) => m.id)
  const other = others[0] ?? paidBy
  const forWhom = kind === "settlement" ? [other] : split === "shared" ? MEMBERS.map((m) => m.id) : others

  // Le solde tel qu'il sera une fois la ligne enregistrée
  const preview = cents
    ? (debts([
        ...expenses.filter((e) => e.id !== editing?.id),
        { id: "apercu", kind, amountCents: cents, label, paidBy, forWhom, date, createdAt: "", updatedAt: "" },
      ])[0] ?? null)
    : null

  /** Faux si le montant manque (à signaler à l'écran). */
  const save = async () => {
    setTried(true)
    if (!cents) return false
    if (busy) return true
    setBusy(true)
    const input: ExpenseInput = {
      kind,
      amountCents: cents,
      label: kind === "settlement" ? null : label.trim() || null,
      paidBy,
      forWhom,
      date: isValidDay(date) ? date : today(),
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
    return true
  }

  const remove = async () => {
    if (!editing) return
    const ok = await confirm({
      title: editing.kind === "settlement" ? "Supprimer ce remboursement ?" : "Supprimer cette dépense ?",
      message: `${euros(editing.amountCents)} : le solde sera recalculé.`,
      confirmLabel: "Supprimer",
      danger: true,
    })
    if (!ok) return
    await store.deleteExpense(editing.id)
    await refresh()
    toast("Supprimé")
    onClose()
  }

  return { me, editing, amount, setAmount, label, setLabel, paidBy, setPaidBy, split, setSplit, date, setDate, tried, busy, cents, other, preview, save, remove }
}
