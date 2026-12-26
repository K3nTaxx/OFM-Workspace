import { ImagesIcon, PlusIcon, WarningCircleIcon, XIcon } from "@phosphor-icons/react"
import { motion } from "framer-motion"
import type { Captures } from "../ui/useCaptures"
import { useIsMobile } from "../ui/useIsMobile"

/**
 * Captures de la conversation : un bouton, qui devient la pile de captures pendant la lecture, puis le résultat. Garde
 * la même hauteur d'un bout à l'autre. `onUndo` : la fiche est déjà modifiée, on peut revenir en arrière.
 */
export function CaptureBox({ label, captures, onUndo }: { label: string; captures: Captures; onUndo?: () => void }) {
  const { status, shots, text, again, choose, retry, reset } = captures
  const mobile = useIsMobile()
  // Cases de la pile : la dernière compte le reste quand il y a trop de captures
  const slots = mobile ? 3 : 4
  const shown = shots.length > slots ? slots - 1 : shots.length

  if (status === "idle")
    return (
      <button type="button" className="shots shots--pick" title="Choisir, glisser ou coller des captures d'écran" onClick={choose}>
        <ImagesIcon size={mobile ? 23 : 17} />
        <span>{label}</span>
        <span className="kbd desktop-only">Ctrl V</span>
      </button>
    )

  return (
    <div className="shots" data-status={status}>
      <span className="shots-pile" data-error={status === "error" || undefined} aria-hidden>
        {shots.slice(0, shown).map((s, i) => (
          <motion.span
            key={s.url}
            className="shot"
            initial={{ opacity: 0, y: 10, scale: 0.8 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 520, damping: 30, delay: i * 0.04 }}
          >
            <img src={s.url} alt="" draggable={false} />
            {status === "reading" && <i style={{ animationDelay: `${i * -0.35}s` }} />}
          </motion.span>
        ))}
        {shots.length > shown && <span className="shot shot--more tnum">+{shots.length - shown}</span>}
      </span>
      <motion.span key={status + text} className="shots-text" role="status" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}>
        {status === "error" && <WarningCircleIcon size={mobile ? 17 : 14} weight="fill" />}
        <span>{text}</span>
      </motion.span>
      {status === "reading" ? (
        <button type="button" className="btn btn--ghost btn--icon" aria-label="Arrêter la lecture" title="Arrêter" onClick={reset}>
          <XIcon size={mobile ? 18 : 14} />
        </button>
      ) : status === "error" ? (
        <button type="button" className="btn btn--sm" onClick={again ? retry : choose}>
          {again ? "Réessayer" : "Changer"}
        </button>
      ) : onUndo ? (
        <button type="button" className="btn btn--sm" onClick={onUndo}>
          Annuler
        </button>
      ) : (
        <button type="button" className="btn btn--ghost btn--icon" aria-label="Ajouter d'autres captures" title="Ajouter d'autres captures" onClick={choose}>
          <PlusIcon size={mobile ? 19 : 15} />
        </button>
      )}
    </div>
  )
}
