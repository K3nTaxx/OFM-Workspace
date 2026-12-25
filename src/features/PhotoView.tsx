import { CropIcon, ImageIcon, TrashIcon, XIcon } from "@phosphor-icons/react"
import { AnimatePresence, motion } from "framer-motion"
import { createPortal } from "react-dom"
import type { Lead } from "../data/types"
import { facePath } from "../lib/photo"
import { useLayer } from "../ui/layers"
import { usePhoto } from "../ui/usePhoto"
import { useLeadActions } from "./useLeadActions"

const SPRING = { type: "spring", stiffness: 380, damping: 34 } as const

/** La photo en grand : elle sort du rond de la fiche et y retourne. Sur téléphone, on la referme en la tirant. */
export function PhotoView({ lead, from, onClose }: { lead: Lead; from: DOMRect | null; onClose: () => void }) {
  const open = !!from && !!lead.photo
  useLayer(open, onClose)
  return createPortal(<AnimatePresence>{open && <Viewer key="photo" lead={lead} from={from} onClose={onClose} />}</AnimatePresence>, document.body)
}

function Viewer({ lead, from, onClose }: { lead: Lead; from: DOMRect; onClose: () => void }) {
  const { changePhoto, recropPhoto, removePhoto } = useLeadActions()
  const full = usePhoto(lead.photo)
  const face = usePhoto(lead.photo ? facePath(lead.photo) : null)
  // Point de départ : le rond de la fiche, par rapport au centre de l'écran
  const origin = { x: from.left + from.width / 2 - window.innerWidth / 2, y: from.top + from.height / 2 - window.innerHeight / 2, scale: 0.12, opacity: 0 }

  return (
    <motion.div className="photo-view" role="dialog" aria-modal aria-label={`Photo de ${lead.name}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
      <header className="photo-view-head">
        <strong>{lead.name}</strong>
        <button type="button" className="btn btn--ghost btn--icon" aria-label="Fermer" onClick={onClose}>
          <XIcon size={18} />
        </button>
      </header>
      <div className="photo-view-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <motion.img
          className="photo-view-img selectable"
          src={full ?? face ?? undefined}
          alt={`Photo de ${lead.name}`}
          draggable={false}
          initial={origin}
          animate={{ x: 0, y: 0, scale: 1, opacity: 1 }}
          exit={{ ...origin, transition: { duration: 0.2, ease: [0.4, 0, 0.6, 1] } }}
          transition={SPRING}
          drag="y"
          dragSnapToOrigin
          dragElastic={0.8}
          onDragEnd={(_, info) => (Math.abs(info.offset.y) > 110 || Math.abs(info.velocity.y) > 650) && onClose()}
        />
      </div>
      <footer className="photo-view-foot">
        <button type="button" className="btn" onClick={() => changePhoto(lead)}>
          <ImageIcon size={17} />
          Changer
        </button>
        <button type="button" className="btn" onClick={() => recropPhoto(lead)}>
          <CropIcon size={17} />
          Recadrer
        </button>
        <button type="button" className="btn btn--danger" onClick={async () => (await removePhoto(lead)) && onClose()}>
          <TrashIcon size={17} />
          Retirer
        </button>
      </footer>
    </motion.div>
  )
}
