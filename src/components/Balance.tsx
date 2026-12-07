import { CheckIcon } from "@phosphor-icons/react"
import { animate } from "framer-motion"
import { useEffect, useRef, useState } from "react"
import { useAuth } from "../auth/AuthProvider"
import type { Expense } from "../data/types"
import { balances, debts, euros, MEMBERS, memberName } from "../lib/expenses"
import { Avatar } from "./Controls"

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

/** Nombre qui défile jusqu'à sa nouvelle valeur (le solde change en direct quand quelqu'un ajoute une dépense). */
export function useRollingNumber(target: number) {
  const [shown, setShown] = useState(target)
  const from = useRef(target)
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

/** Phrase du solde, à la deuxième personne pour le compte connecté. */
export function debtSentence(from: string, to: string, amount: string, me?: string) {
  if (from === me) return <>Tu dois <b>{amount}</b> à {memberName(to)}</>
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
