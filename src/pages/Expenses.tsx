import { ArrowsLeftRightIcon, CopyIcon, HandCoinsIcon, PencilSimpleIcon, PlusIcon, ReceiptIcon, TrashIcon } from "@phosphor-icons/react"
import { AnimatePresence, motion } from "framer-motion"
import { useEffect, useMemo, useRef, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { useAuth } from "../auth/AuthProvider"
import { BalanceFlow, debtLabel } from "../components/Balance"
import { Toolbar } from "../components/Chrome"
import { Avatar, Kbd, Segmented } from "../components/Controls"
import type { Expense } from "../data/types"
import { useWorkspace } from "../data/workspace"
import { ExpenseSheet } from "../features/ExpenseSheet"
import { PhoneExpenses } from "../features/PhoneExpenses"
import type { ExpenseDraft } from "../features/useExpenseForm"
import { byMonth, consumedBy, debts, effectFor, euros, lastMonths, MEMBERS, memberName, monthKey, monthName, paidBy, parseAmount, totalSpent } from "../lib/expenses"
import { fmt, plural } from "../lib/format"
import { useUI } from "../ui/UIProvider"
import { useIsMobile } from "../ui/useIsMobile"

const splitText = (e: Expense) =>
  e.forWhom.length >= MEMBERS.length ? "partagé" : `pour ${e.forWhom.map(memberName).join(" et ")}`

export function Expenses() {
  const { expenses, expensesReady, store, refresh, loaded } = useWorkspace()
  const mobile = useIsMobile()
  const [collapsed, setCollapsed] = useState(false)
  const { session } = useAuth()
  const { openMenu, toast, confirm } = useUI()
  const [params, setParams] = useSearchParams()
  const me = session?.memberId ?? MEMBERS[0].id
  const [draft, setDraft] = useState<ExpenseDraft | null>(null)
  const [fresh, setFresh] = useState<Set<string>>(new Set())

  const debt = debts(expenses)[0] ?? null
  const settle = () => debt && setDraft({ mode: "new", kind: "settlement", amountCents: debt.cents, paidBy: debt.from, forWhom: [debt.to] })

  // Accueil ou palette de commandes : /depenses?nouvelle=1 ouvre directement la feuille
  useEffect(() => {
    if (!params.get("nouvelle")) return
    setDraft({ mode: "new" })
    setParams({}, { replace: true })
  }, [params, setParams])

  // En direct : une ligne qui arrive (de soi ou de l'autre compte) s'illumine un instant ; celle de l'autre est annoncée
  const known = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!loaded) return
    const before = known.current
    known.current = new Set(expenses.map((e) => e.id))
    if (!before) return
    const added = expenses.filter((e) => !before.has(e.id))
    if (!added.length) return
    setFresh(new Set(added.map((e) => e.id)))
    for (const e of added)
      if (e.createdBy && e.createdBy !== me)
        toast(
          e.kind === "settlement"
            ? `${memberName(e.createdBy)} a noté un remboursement de ${euros(e.amountCents)}`
            : `${memberName(e.createdBy)} a ajouté ${euros(e.amountCents)}${e.label ? ` · ${e.label}` : ""}`,
          "info",
        )
    const t = window.setTimeout(() => setFresh(new Set()), 2400)
    return () => window.clearTimeout(t)
  }, [expenses, loaded, me, toast])

  const groups = useMemo(() => byMonth(expenses), [expenses])

  const remove = async (e: Expense) => {
    const ok = await confirm({
      title: e.kind === "settlement" ? "Supprimer ce remboursement ?" : "Supprimer cette dépense ?",
      message: `${euros(e.amountCents)} : le solde sera recalculé.`,
      confirmLabel: "Supprimer",
      danger: true,
    })
    if (!ok) return
    await store.deleteExpense(e.id)
    await refresh()
    toast("Supprimé")
  }

  const duplicate = async (e: Expense) => {
    await store.createExpense({ kind: e.kind, amountCents: e.amountCents, label: e.label, paidBy: e.paidBy, forWhom: e.forWhom, date: fmt(new Date(), "yyyy-MM-dd") })
    await refresh()
    toast("Dupliquée à la date d'aujourd'hui")
  }

  const menuFor = (e: Expense) => [
    { label: "Modifier…", icon: <PencilSimpleIcon size={15} />, onSelect: () => setDraft({ mode: "edit", expense: e }) },
    ...(e.kind === "expense" ? [{ label: "Dupliquer aujourd'hui", icon: <CopyIcon size={15} />, onSelect: () => duplicate(e) }] : []),
    { separator: true },
    { label: "Supprimer…", icon: <TrashIcon size={15} />, danger: true, onSelect: () => remove(e) },
  ]

  const sheet = (
    <ExpenseSheet
      draft={draft}
      onClose={() => setDraft(null)}
      onSaved={(e) => {
        known.current?.add(e.id)
        setFresh(new Set([e.id]))
        window.setTimeout(() => setFresh(new Set()), 2400)
      }}
    />
  )

  if (mobile) {
    // Quand les boutons du solde sortent de l'écran, la barre du haut prend le relais : le solde et le « + »
    const showDebt = collapsed && !!debt
    return (
      <>
        <Toolbar>
          <div className="toolbar-title pay-title">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={showDebt ? "solde" : "titre"}
                initial={{ y: showDebt ? 16 : -16, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: showDebt ? -16 : 16, opacity: 0 }}
                transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
              >
                {showDebt ? (
                  <>
                    <small>{debtLabel(debt, me)}</small> <b className="tnum">{euros(debt.cents)}</b>
                  </>
                ) : (
                  "Dépenses"
                )}
              </motion.span>
            </AnimatePresence>
          </div>
          <div className="toolbar-group">
            <AnimatePresence initial={false}>
              {collapsed && (
                <motion.button
                  type="button"
                  className="btn btn--primary"
                  aria-label="Nouvelle dépense"
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.4, opacity: 0, transition: { duration: 0.14 } }}
                  transition={{ type: "spring", stiffness: 520, damping: 28 }}
                  onClick={() => setDraft({ mode: "new" })}
                >
                  <PlusIcon size={15} />
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </Toolbar>

        <div className="page-scroll">
          <PhoneExpenses
            expenses={expenses}
            ready={expensesReady}
            me={me}
            debt={debt}
            fresh={fresh}
            onAdd={() => setDraft({ mode: "new" })}
            onSettle={settle}
            onOpen={(e) => setDraft({ mode: "edit", expense: e })}
            onDelete={remove}
            onMenu={(ev, e) => {
              ev.preventDefault()
              openMenu(ev, menuFor(e))
            }}
            onCollapse={setCollapsed}
          />
        </div>
        {sheet}
      </>
    )
  }

  return (
    <>
      <Toolbar>
        <div className="toolbar-title">
          Dépenses
          <small className="tnum">{expenses.length}</small>
        </div>
        <div className="toolbar-spacer" />
        <div className="toolbar-group">
          {debt && (
            <button type="button" className="btn" onClick={settle} aria-label="Noter un remboursement">
              <HandCoinsIcon size={15} />
              Noter un remboursement
            </button>
          )}
          <button type="button" className="btn btn--primary" onClick={() => setDraft({ mode: "new" })} aria-label="Nouvelle dépense">
            <PlusIcon size={15} />
            Nouvelle dépense
          </button>
        </div>
      </Toolbar>

      <div className="page-scroll">
        <div className="xp">
          <section className="panel xp-hero">
            {expensesReady && <BalanceFlow
              expenses={expenses}
              action={
                debt && (
                  <button type="button" className="btn xp-settle" onClick={settle}>
                    <HandCoinsIcon size={15} />
                    Noter le remboursement
                  </button>
                )
              }
            />}
          </section>

          <QuickAdd me={me} />

          <div className="xp-grid">
            <aside className="xp-aside">
              <Stats expenses={expenses} me={me} />
              <Breakdown expenses={expenses} />
            </aside>

            <div className="xp-main">
              {groups.length === 0 ? expensesReady && (
                <div className="empty xp-empty">
                  <ReceiptIcon className="empty-icon" size={40} weight="thin" />
                  <strong>Aucune dépense</strong>
                  Ajoute un montant : le solde entre vous se calcule tout seul.
                </div>
              ) : (
                groups.map(([key, rows]) => (
                  <section key={key} className="xp-group">
                    <h3 className="xp-group-head">
                      <span>{monthName(key)}</span>
                      <span className="tnum">{euros(totalSpent(rows))}</span>
                    </h3>
                    <div className="xp-rows">
                      {rows.map((e) => (
                        <Row
                          key={e.id}
                          e={e}
                          me={me}
                          fresh={fresh.has(e.id)}
                          onOpen={() => setDraft({ mode: "edit", expense: e })}
                          onMenu={(ev) => {
                            ev.preventDefault()
                            openMenu(ev, menuFor(e))
                          }}
                        />
                      ))}
                    </div>
                  </section>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {sheet}
    </>
  )
}

function Row({ e, me, fresh, onOpen, onMenu }: { e: Expense; me: string; fresh: boolean; onOpen: () => void; onMenu: (ev: React.MouseEvent) => void }) {
  const effect = effectFor(e, me)
  const settlement = e.kind === "settlement"
  return (
    <button type="button" className="xp-row" data-kind={e.kind} data-fresh={fresh} onClick={onOpen} onContextMenu={onMenu}>
      {settlement ? (
        <span className="xp-row-icon">
          <ArrowsLeftRightIcon size={15} weight="bold" />
        </span>
      ) : (
        <Avatar name={memberName(e.paidBy)} size={30} />
      )}
      <span className="xp-row-main">
        <span className="xp-row-title" data-empty={!settlement && !e.label}>
          {settlement ? `${memberName(e.paidBy)} a remboursé ${memberName(e.forWhom[0] ?? "")}` : e.label || "Sans motif"}
        </span>
        <span className="xp-row-meta">
          {settlement ? "Remboursement" : `${memberName(e.paidBy)} · ${splitText(e)}`} · {fmt(e.date, "d MMM").replace(".", "")}
        </span>
      </span>
      <span className="xp-row-amount tnum">
        <b>{euros(e.amountCents)}</b>
        {effect !== 0 && (
          <small data-tone={effect > 0 ? "get" : "owe"} title="Effet sur ton solde">
            {effect > 0 ? "+" : "−"}
            {euros(Math.abs(effect))}
          </small>
        )}
      </span>
    </button>
  )
}

/** Ajout rapide (PC) : montant, motif, Entrée. */
function QuickAdd({ me }: { me: string }) {
  const { store, refresh } = useWorkspace()
  const { toast } = useUI()
  const [amount, setAmount] = useState("")
  const [label, setLabel] = useState("")
  const [payer, setPayer] = useState(me)
  const [split, setSplit] = useState<"shared" | "other">("shared")
  const [invalid, setInvalid] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)
  const other = MEMBERS.find((m) => m.id !== payer)?.id ?? payer

  useEffect(() => setPayer(me), [me])

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault()
    const cents = parseAmount(amount)
    if (!cents) {
      setInvalid(true)
      amountRef.current?.focus()
      return
    }
    setAmount("")
    setLabel("")
    setInvalid(false)
    amountRef.current?.focus()
    try {
      await store.createExpense({
        kind: "expense",
        amountCents: cents,
        label: label.trim() || null,
        paidBy: payer,
        forWhom: split === "shared" ? MEMBERS.map((m) => m.id) : [other],
        date: fmt(new Date(), "yyyy-MM-dd"),
      })
      await refresh()
      toast(`Dépense de ${euros(cents)} ajoutée`)
    } catch (err) {
      console.error(err)
      setAmount(amount)
      setLabel(label)
      toast("L'ajout n'a pas abouti. Vérifie ta connexion.", "error")
    }
  }

  return (
    <form className="panel xp-quick" onSubmit={submit}>
      <label className="xp-quick-amount" data-invalid={invalid}>
        <input
          ref={amountRef}
          className="input tnum"
          inputMode="decimal"
          autoComplete="off"
          placeholder="Montant"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value.replace(/[^\d,.\s]/g, ""))
            setInvalid(false)
          }}
          aria-label="Montant en euros"
        />
        <span>€</span>
      </label>
      <input className="input xp-quick-label" placeholder="Motif (facultatif)" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} />
      <Segmented value={payer} onChange={setPayer} options={MEMBERS.map((m) => ({ value: m.id, label: m.name }))} />
      <Segmented
        value={split}
        onChange={setSplit}
        options={[
          { value: "shared", label: "Partagé" },
          { value: "other", label: `Pour ${memberName(other)}` },
        ]}
      />
      <button type="submit" className="btn btn--primary">
        Ajouter <Kbd>↵</Kbd>
      </button>
    </form>
  )
}

function Stats({ expenses, me }: { expenses: Expense[]; me: string }) {
  const months = lastMonths(2)
  const spent = expenses.filter((e) => e.kind === "expense")
  const month = totalSpent(spent.filter((e) => monthKey(e.date) === months[1]))
  const prev = totalSpent(spent.filter((e) => monthKey(e.date) === months[0]))
  const total = totalSpent(spent)
  const mine = consumedBy(spent).get(me) ?? 0
  return (
    <div className="xp-stats">
      <div className="xp-stat">
        <span className="section-title">Total</span>
        <b className="tnum">{euros(total)}</b>
        <small>{plural(spent.length, "dépense", "dépenses")}</small>
      </div>
      <div className="xp-stat">
        <span className="section-title">Ce mois-ci</span>
        <b className="tnum">{euros(month)}</b>
        <small className="tnum">
          {euros(prev, true)} en {fmt(`${months[0]}-15`, "LLL")}
        </small>
      </div>
      <div className="xp-stat">
        <span className="section-title">Ta part</span>
        <b className="tnum">{euros(mine)}</b>
        <small className="tnum">{total ? `${Math.round((mine / total) * 100)} % du total` : "—"}</small>
      </div>
    </div>
  )
}

/** Qui a payé quoi : barre de répartition + 6 derniers mois, par personne. */
function Breakdown({ expenses }: { expenses: Expense[] }) {
  const spent = expenses.filter((e) => e.kind === "expense")
  const paid = paidBy(spent)
  const total = totalSpent(spent)
  const months = lastMonths(6)
  const perMonth = months.map((key) => ({ key, by: paidBy(spent.filter((e) => monthKey(e.date) === key)) }))
  const max = Math.max(1, ...perMonth.map((m) => [...m.by.values()].reduce((a, b) => a + b, 0)))
  const [hover, setHover] = useState<number | null>(null)
  const shownIndex = hover ?? months.length - 1
  const shown = perMonth[shownIndex]
  const shownTotal = [...shown.by.values()].reduce((a, b) => a + b, 0)

  return (
    <section className="panel xp-breakdown">
      <div className="panel-head">
        <span className="section-title">Payé de sa poche</span>
        <span className="xp-legend">
          {MEMBERS.map((m) => (
            <span key={m.id} data-member={m.id}>
              <i />
              {m.name}
            </span>
          ))}
        </span>
      </div>

      <div className="xp-share" role="img" aria-label={MEMBERS.map((m) => `${m.name} ${euros(paid.get(m.id) ?? 0)}`).join(", ")}>
        {MEMBERS.map((m) => {
          const v = paid.get(m.id) ?? 0
          return v > 0 ? <span key={m.id} data-member={m.id} style={{ flexGrow: v }} /> : null
        })}
        {total === 0 && <span className="xp-share-empty" />}
      </div>
      <div className="xp-share-labels">
        {MEMBERS.map((m) => {
          const v = paid.get(m.id) ?? 0
          return (
            <span key={m.id}>
              <b className="tnum">{euros(v)}</b>
              <small className="tnum">
                {m.name} · {total ? Math.round((v / total) * 100) : 0} %
              </small>
            </span>
          )
        })}
      </div>

      <div className="xp-chart-head">
        <span className="section-title">6 derniers mois</span>
        <span className="xp-chart-readout tnum">
          {monthName(shown.key, "LLLL")} · <b>{euros(shownTotal)}</b>
        </span>
      </div>
      <div className="xp-chart" onMouseLeave={() => setHover(null)}>
        {perMonth.map((m, i) => (
          <div
            key={m.key}
            className="xp-col"
            data-active={i === shownIndex}
            onMouseEnter={() => setHover(i)}
            onClick={() => setHover(i === hover ? null : i)}
            title={`${monthName(m.key)} : ${MEMBERS.map((p) => `${p.name} ${euros(m.by.get(p.id) ?? 0)}`).join(" · ")}`}
          >
            <div className="xp-col-bar">
              {MEMBERS.map((p) => {
                const v = m.by.get(p.id) ?? 0
                return v > 0 ? <span key={p.id} data-member={p.id} style={{ height: `${(v / max) * 100}%` }} /> : null
              })}
            </div>
            <span className="xp-col-label">{fmt(`${m.key}-15`, "LLL").replace(".", "")}</span>
          </div>
        ))}
      </div>
      <div className="xp-chart-detail tnum">
        {MEMBERS.map((p) => (
          <span key={p.id} data-member={p.id}>
            <i />
            {p.name} <b>{euros(shown.by.get(p.id) ?? 0)}</b>
          </span>
        ))}
      </div>
    </section>
  )
}
