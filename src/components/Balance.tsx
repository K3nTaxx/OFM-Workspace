import { ArrowRightIcon, CaretRightIcon, CheckIcon } from "@phosphor-icons/react"
import { animate } from "framer-motion"
import { useEffect, useRef, useState } from "react"
import { useAuth } from "../auth/AuthProvider"
import type { Expense } from "../data/types"
import { balances, debts, euros, MEMBERS, memberName, type Debt } from "../lib/expenses"
import { Avatar } from "./Controls"

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

/**
 * Nombre qui défile jusqu'à sa nouvelle valeur (le solde change en direct quand quelqu'un ajoute une dépense).
 * `start` : valeur d'où il part à l'affichage (0 pour le faire compter à l'arrivée sur la page).
 */
export function useRollingNumber(target: number, start = target) {
  const [shown, setShown] = useState(start)
  const from = useRef(start)
  useEffect(() => {
    if (reduced() || from.current === target) {
      from.current = target
      setShown(target)
      return
    }
    const controls = animate(from.current, target, {
      duration: 0.7,
      ease: [0.2, 0.8, 0.2, 1],
      onUpdate: (v) => {
        from.current = v
        setShown(v)
      },
    })
    return () => controls.stop()
  }, [target])
  return Math.round(shown)
}

/** Phrase du solde, à la deuxième personne pour le compte connecté (`inline` : au milieu d'une phrase, sans majuscule). */
export function debtSentence(from: string, to: string, amount: string, me?: string, inline = false) {
  if (from === me) return <>{inline ? "tu" : "Tu"} dois <b>{amount}</b> à {memberName(to)}</>
  if (to === me) return <>{memberName(from)} te doit <b>{amount}</b></>
  return <>{memberName(from)} doit <b>{amount}</b> à {memberName(to)}</>
}

/**
 * Le solde entre Quentin (à gauche) et Logan (à droite) : le montant, et une flèche qui part de celui qui doit vers
 * celui à qui il doit. Chacun garde sa place et sa couleur, seule la flèche change de sens.
 */
export function BalanceFlow({ expenses, compact = false, action }: { expenses: Expense[]; compact?: boolean; action?: React.ReactNode }) {
  const { session } = useAuth()
  const me = session?.memberId
  const debt = debts(expenses)[0] ?? null
  const bal = balances(expenses)
  const cents = useRollingNumber(debt?.cents ?? 0)
  const [left, right] = MEMBERS
  // La flèche pointe vers la gauche quand c'est la personne de droite qui doit
  const direction = !debt ? "none" : debt.to === left.id ? "left" : "right"

  const person = (m: (typeof MEMBERS)[number]) => {
    const v = bal.get(m.id) ?? 0
    return (
      <div className="bal-person" data-member={m.id}>
        <Avatar name={m.name} size={compact ? 34 : 52} />
        <strong>{m.id === me && !compact ? `${m.name} (toi)` : m.name}</strong>
        <span className="bal-person-state tnum" data-tone={v > 0 ? "get" : v < 0 ? "owe" : "even"}>
          {v === 0 ? (
            "à jour"
          ) : (
            <>
              <b>{v > 0 ? `+${euros(v)}` : euros(-v)}</b> <small>{v > 0 ? "à recevoir" : "à rendre"}</small>
            </>
          )}
        </span>
      </div>
    )
  }

  return (
    <div className="bal" data-compact={compact} data-direction={direction}>
      {person(left)}
      <div className="bal-flow">
        {debt ? (
          <>
            <span className="bal-amount tnum">{euros(cents)}</span>
            <span className="bal-line" aria-hidden>
              <i />
            </span>
            <span className="bal-caption">{debtSentence(debt.from, debt.to, euros(debt.cents), me)}</span>
          </>
        ) : (
          <>
            <span className="bal-even-icon">
              <CheckIcon size={compact ? 16 : 22} weight="bold" />
            </span>
            <span className="bal-line bal-line--even" aria-hidden />
            <span className="bal-caption">
              <b>Vous êtes quittes</b>
            </span>
          </>
        )}
      </div>
      {person(right)}
      {action && <div className="bal-action">{action}</div>}
    </div>
  )
}

/** « Logan te doit », « Tu dois à Logan » : le solde sans le montant. */
export function debtLabel(debt: Debt | null, me?: string) {
  if (!debt) return "Vous êtes quittes"
  if (debt.from === me) return `Tu dois à ${memberName(debt.to)}`
  if (debt.to === me) return `${memberName(debt.from)} te doit`
  return `${memberName(debt.from)} doit à ${memberName(debt.to)}`
}

/** Le solde en une ligne (accueil du téléphone) : celui qui doit, une flèche, celui à qui il doit, et le montant. */
export function BalanceLine({ expenses }: { expenses: Expense[] }) {
  const { session } = useAuth()
  const debt = debts(expenses)[0] ?? null
  const cents = useRollingNumber(debt?.cents ?? 0)
  const pair = debt ? [debt.from, debt.to] : MEMBERS.map((m) => m.id)
  return (
    <div className="pay-line">
      <span className="pay-line-pair">
        <Avatar name={memberName(pair[0])} size={34} />
        {debt ? <ArrowRightIcon size={15} weight="bold" /> : <CheckIcon size={15} weight="bold" className="pay-line-ok" />}
        <Avatar name={memberName(pair[1])} size={34} />
      </span>
      <span className="pay-line-text">
        <small>{debtLabel(debt, session?.memberId)}</small>
        <b className="tnum">{debt ? euros(cents) : "Rien à rendre"}</b>
      </span>
      <CaretRightIcon size={16} className="pay-line-go" />
    </div>
  )
}
