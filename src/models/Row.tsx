import { CaretRightIcon } from "@phosphor-icons/react"
import type { ReactNode } from "react"

/** Une ligne de liste groupée. `check` : une case à cocher à gauche, qu'on touche sans ouvrir la ligne. */
export function Row({ icon, check, title, sub, late, end, onClick }: { icon?: ReactNode; check?: ReactNode; title: ReactNode; sub?: ReactNode; late?: boolean; end?: ReactNode; onClick: () => void }) {
  const text = (
    <>
      <span className="lg-text">
        <b>{title}</b>
        {sub && <small data-late={late}>{sub}</small>}
      </span>
      {end}
      <CaretRightIcon className="lg-go" size={13} weight="bold" />
    </>
  )
  if (check)
    return (
      <div className="lg-row">
        <span className="lg-icon">{check}</span>
        <button type="button" className="lg-main" onClick={onClick}>
          {text}
        </button>
      </div>
    )
  return (
    <button type="button" className="lg-row" onClick={onClick}>
      {icon && <span className="lg-icon">{icon}</span>}
      {text}
    </button>
  )
}
