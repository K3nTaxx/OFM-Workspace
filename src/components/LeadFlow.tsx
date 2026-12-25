import { motion } from "framer-motion"
import type { Lead, LeadStage } from "../data/types"
import { atStage, STAGES } from "../lib/leads"

/**
 * Les quatre étapes côte à côte avec leur nombre : où en sont tous les profils, d'un coup d'œil. Sur la page du
 * téléphone, toucher une étape n'affiche qu'elle (`selected`).
 */
export function LeadFlow({ leads, selected, onSelect }: { leads: Lead[]; selected?: LeadStage | null; onSelect: (s: LeadStage) => void }) {
  return (
    <div className="flow" data-filtered={!!selected}>
      {STAGES.map((s) => {
        const count = atStage(leads, s.id).length
        return (
          <button key={s.id} type="button" className="flow-step" data-color={s.color} data-empty={!count} aria-pressed={selected === undefined ? undefined : selected === s.id} onClick={() => onSelect(s.id)}>
            <motion.b key={count} className="tnum" initial={{ y: -6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 520, damping: 30 }}>
              {count}
            </motion.b>
            <span>{s.short}</span>
          </button>
        )
      })}
    </div>
  )
}
