import { ArrowsLeftRightIcon, CaretLeftIcon, CaretRightIcon, CheckIcon, HandCoinsIcon, PlusIcon, ReceiptIcon, TrashIcon } from "@phosphor-icons/react"
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from "framer-motion"
import { useEffect, useMemo, useRef, useState } from "react"
import { debtLabel, useRollingNumber } from "../components/Balance"
import { Avatar, Segmented } from "../components/Controls"
import type { Expense } from "../data/types"
import { byMonth, consumedBy, effectFor, euros, lastMonths, MEMBERS, memberName, monthKey, monthName, paidBy, totalSpent, type Debt } from "../lib/expenses"
import { fmt } from "../lib/format"
import { useRemembered } from "../ui/remember"

const EASE = [0.2, 0.8, 0.2, 1] as const
const SWIPE = { type: "spring", stiffness: 520, damping: 42 } as const
const DELETE_W = 88

interface Props {
  expenses: Expense[]
  ready: boolean
  me: string
  debt: Debt | null
  fresh: Set<string>
  onAdd: () => void
  onSettle: () => void
  onOpen: (e: Expense) => void
  onDelete: (e: Expense) => void
  onMenu: (ev: React.MouseEvent, e: Expense) => void
  /** Les boutons du solde sont sortis de l'écran (la barre du haut prend le relais). */
  onCollapse: (collapsed: boolean) => void
}

/** La page Dépenses sur téléphone : le solde et ses deux boutons, puis l'historique ou les chiffres. */
export function PhoneExpenses(p: Props) {
  const [tab, setTab] = useRemembered<"liste" | "chiffres">("depenses.onglet", "liste")
  const side = tab === "liste" ? -1 : 1

  if (p.ready && !p.expenses.length)
    return (
      <div className="pay">
        <BalanceCard {...p} />
        <div className="empty pay-empty">
          <ReceiptIcon className="empty-icon" size={44} weight="thin" />
          <strong>Aucune dépense</strong>
          La première que vous ajoutez apparaît ici.
        </div>
      </div>
    )

  return (
    <div className="pay">
      <BalanceCard {...p} />
      <Segmented
        className="pay-tabs"
        value={tab}
        onChange={setTab}
        options={[
          { value: "liste", label: "Historique" },
          { value: "chiffres", label: "Chiffres" },
        ]}
      />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          initial={{ opacity: 0, x: side * 22 }}
          animate={{ opacity: 1, x: 0, transition: { duration: 0.26, ease: EASE } }}
          exit={{ opacity: 0, transition: { duration: 0.07 } }}
        >
          {tab === "liste" ? <History {...p} /> : <Numbers expenses={p.expenses} me={p.me} />}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

/** Le solde : qui doit, combien (une seule fois), l'argent qui va de l'un vers l'autre, et quoi faire. */
function BalanceCard({ ready, me, debt, onAdd, onSettle, onCollapse }: Props) {
  const actions = useRef<HTMLDivElement>(null)
  const cents = useRollingNumber(ready ? (debt?.cents ?? 0) : 0, 0)

  useEffect(() => {
    const el = actions.current
    if (!el) return
    const io = new IntersectionObserver(([entry]) => onCollapse(!entry.isIntersecting), { root: el.closest(".page-scroll") })
    io.observe(el)
    return () => {
      io.disconnect()
      onCollapse(false)
    }
  }, [onCollapse])

  const who = (m: (typeof MEMBERS)[number]) => (
    <span className="pay-who">
      <Avatar name={m.name} size={44} />
      <small>{m.id === me ? "Toi" : m.name}</small>
    </span>
  )
  // Quentin reste à gauche et Logan à droite : c'est le sens qui change
  const direction = !debt ? "none" : debt.to === MEMBERS[0].id ? "left" : "right"

  return (
    <section className="pay-card">
      <span className="pay-label">{ready ? debtLabel(debt, me) : "Chargement…"}</span>
      <span className="pay-amount tnum" data-long={Math.abs(debt?.cents ?? 0) >= 1_000_000}>{ready ? euros(cents) : "–"}</span>

      <div className="pay-flow" data-direction={direction}>
        {who(MEMBERS[0])}
        <span className="pay-track" aria-hidden>
          <span className="pay-rail" />
          {debt ? (
            <>
              <i />
              <i />
              <i />
              {direction === "left" ? <CaretLeftIcon size={15} weight="bold" /> : <CaretRightIcon size={15} weight="bold" />}
            </>
          ) : (
            ready && (
              <motion.b initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 480, damping: 20, delay: 0.15 }}>
                <CheckIcon size={15} weight="bold" />
              </motion.b>
            )
          )}
        </span>
        {who(MEMBERS[1])}
      </div>

      <div className="pay-actions" data-single={!debt} ref={actions}>
        <button type="button" className="btn btn--primary" onClick={onAdd}>
          <PlusIcon size={18} weight="bold" /> Dépense
        </button>
        {debt && (
          <button type="button" className="btn" onClick={onSettle}>
            <HandCoinsIcon size={19} /> Rembourser
          </button>
        )}
      </div>
    </section>
  )
}

function History({ expenses, me, fresh, onOpen, onDelete, onMenu }: Props) {
  const groups = useMemo(() => byMonth(expenses), [expenses])
  const [swiped, setSwiped] = useState<string | null>(null)
  const thisYear = String(new Date().getFullYear())

  return (
    <div className="pay-list">
      {groups.map(([key, rows]) => (
        <section key={key}>
          <h3 className="pay-group-head">
            <span>{monthName(key, key.startsWith(thisYear) ? "LLLL" : "LLLL yyyy")}</span>
            <span className="tnum">{euros(totalSpent(rows))}</span>
          </h3>
          <div className="pay-rows">
            <AnimatePresence initial={false}>
              {rows.map((e) => (
                <SwipeRow
                  key={e.id}
                  e={e}
                  me={me}
                  fresh={fresh.has(e.id)}
                  open={swiped === e.id}
                  onSwipe={(o) => setSwiped(o ? e.id : null)}
                  onOpen={() => onOpen(e)}
                  onDelete={() => {
                    setSwiped(null)
                    onDelete(e)
                  }}
                  onMenu={(ev) => onMenu(ev, e)}
                />
              ))}
            </AnimatePresence>
          </div>
        </section>
      ))}
    </div>
  )
}

/** Une ligne : toucher pour modifier, glisser vers la gauche pour supprimer (comme dans Mail). */
function SwipeRow({
  e,
  me,
  fresh,
  open,
  onSwipe,
  onOpen,
  onDelete,
  onMenu,
}: {
  e: Expense
  me: string
  fresh: boolean
  open: boolean
  onSwipe: (open: boolean) => void
  onOpen: () => void
  onDelete: () => void
  onMenu: (ev: React.MouseEvent) => void
}) {
  const x = useMotionValue(0)
  const reveal = useTransform(x, [-DELETE_W, -12, 0], [1, 0.3, 0])
  const dragged = useRef(false)
  const settlement = e.kind === "settlement"
  const effect = effectFor(e, me)
  const shared = e.forWhom.length >= MEMBERS.length

  useEffect(() => {
    const c = animate(x, open ? -DELETE_W : 0, SWIPE)
    return () => c.stop()
  }, [open, x])

  return (
    <motion.div
      className="pay-row-wrap"
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.32, ease: EASE }}
    >
      <motion.button type="button" className="pay-row-delete" style={{ opacity: reveal }} tabIndex={open ? 0 : -1} aria-hidden={!open} onClick={onDelete}>
        <TrashIcon size={20} />
        Supprimer
      </motion.button>
      <motion.button
        type="button"
        className="pay-row"
        data-fresh={fresh}
        style={{ x }}
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -DELETE_W, right: 0 }}
        dragElastic={{ left: 0.12, right: 0 }}
        dragMomentum={false}
        onPointerDown={() => (dragged.current = false)}
        onDragStart={() => (dragged.current = true)}
        onDragEnd={(_, info) => {
          const next = info.velocity.x < -250 || (info.velocity.x < 250 && x.get() < -DELETE_W / 2)
          animate(x, next ? -DELETE_W : 0, SWIPE)
          onSwipe(next)
        }}
        onClick={() => {
          if (dragged.current) return
          if (open) onSwipe(false)
          else onOpen()
        }}
        onContextMenu={onMenu}
      >
        {settlement ? (
          <span className="pay-row-icon">
            <ArrowsLeftRightIcon size={17} weight="bold" />
          </span>
        ) : (
          <Avatar name={memberName(e.paidBy)} size={36} />
        )}
        <span className="pay-row-main">
          <span className="pay-row-title" data-empty={!settlement && !e.label}>
            {settlement ? "Remboursement" : e.label || "Sans motif"}
          </span>
          <span className="pay-row-meta">
            {settlement ? `${memberName(e.paidBy)} à ${memberName(e.forWhom[0] ?? "")}` : memberName(e.paidBy)}
            {!settlement && !shared && `, pour ${e.forWhom.map(memberName).join(" et ")}`} · {fmt(e.date, "d MMM").replace(".", "")}
          </span>
        </span>
        <span className="pay-row-amount tnum">
          <b data-settlement={settlement}>{euros(e.amountCents)}</b>
          {!settlement && effect !== 0 && (
            <small data-tone={effect > 0 ? "get" : "owe"}>
              {effect > 0 ? "+" : "−"}
              {euros(Math.abs(effect))}
            </small>
          )}
        </span>
      </motion.button>
    </motion.div>
  )
}

/** Les chiffres : un mois à la fois (toucher une barre pour en changer), puis le total depuis le début. */
function Numbers({ expenses, me }: { expenses: Expense[]; me: string }) {
  const spent = useMemo(() => expenses.filter((e) => e.kind === "expense"), [expenses])
  const months = lastMonths(6)
  const data = months.map((key) => {
    const by = paidBy(spent.filter((e) => monthKey(e.date) === key))
    return { key, by, total: [...by.values()].reduce((a, b) => a + b, 0) }
  })
  const [index, setIndex] = useState(months.length - 1)
  const max = Math.max(1, ...data.map((m) => m.total))
  const month = data[index]
  const before = data[index - 1]
  const gap = before ? month.total - before.total : 0
  const cents = useRollingNumber(month.total)
  const all = paidBy(spent)
  const total = totalSpent(spent)

  return (
    <div className="pay-numbers">
      <section className="pay-card pay-month">
        <span className="pay-month-name">{monthName(month.key)}</span>
        <span className="pay-month-total tnum">{euros(cents)}</span>
        <span className="pay-month-gap tnum">
          {!before
            ? "Dépensé ce mois-là"
            : gap === 0
              ? `Comme en ${fmt(`${before.key}-15`, "LLLL")}`
              : `${euros(Math.abs(gap))} de ${gap > 0 ? "plus" : "moins"} qu'en ${fmt(`${before.key}-15`, "LLLL")}`}
        </span>

        <div className="pay-bars">
          {data.map((m, i) => (
            <button
              key={m.key}
              type="button"
              className="pay-bar"
              aria-pressed={i === index}
              aria-label={`${monthName(m.key)} : ${euros(m.total)}`}
              onClick={() => setIndex(i)}
            >
              <span className="pay-bar-stack">
                {MEMBERS.map((p) => {
                  const v = m.by.get(p.id) ?? 0
                  return v > 0 ? (
                    <motion.i
                      key={p.id}
                      data-member={p.id}
                      initial={{ height: 0 }}
                      animate={{ height: `${(v / max) * 100}%` }}
                      transition={{ type: "spring", stiffness: 240, damping: 26, delay: i * 0.04 }}
                    />
                  ) : null
                })}
              </span>
              <small>{fmt(`${m.key}-15`, "LLL").replace(".", "")}</small>
            </button>
          ))}
        </div>

        <div className="pay-split">
          {MEMBERS.map((p) => {
            const v = month.by.get(p.id) ?? 0
            return (
              <div key={p.id} className="pay-split-row" data-member={p.id}>
                <Avatar name={p.name} size={28} />
                <span className="pay-split-main">
                  <span>
                    {p.id === me ? "Payé par toi" : `Payé par ${p.name}`}
                    <b className="tnum">{euros(v)}</b>
                  </span>
                  <span className="pay-split-track">
                    <motion.i initial={false} animate={{ width: `${month.total ? (v / month.total) * 100 : 0}%` }} transition={{ type: "spring", stiffness: 240, damping: 30 }} />
                  </span>
                </span>
              </div>
            )
          })}
        </div>
      </section>

      <section>
        <h3 className="pay-group-head">
          <span>Depuis le début</span>
        </h3>
        <dl className="pay-rows pay-totals tnum">
          <div>
            <dt>Total dépensé</dt>
            <dd>{euros(total)}</dd>
          </div>
          {MEMBERS.map((p) => (
            <div key={p.id}>
              <dt>{p.id === me ? "Payé par toi" : `Payé par ${p.name}`}</dt>
              <dd>{euros(all.get(p.id) ?? 0)}</dd>
            </div>
          ))}
          <div>
            <dt>Ta part</dt>
            <dd>{euros(consumedBy(spent).get(me) ?? 0)}</dd>
          </div>
        </dl>
      </section>
    </div>
  )
}
