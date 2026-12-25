import { useRef } from "react"
import type { Lead } from "../data/types"
import { stageInfo } from "../lib/leads"
import { facePath } from "../lib/photo"
import { usePhoto } from "../ui/usePhoto"

/** Rond d'un profil : sa photo, ou son initiale à la couleur de l'étape. */
export function Face({ lead }: { lead: Lead }) {
  const url = usePhoto(lead.photo ? facePath(lead.photo) : null)
  // Déjà en mémoire à l'affichage : pas de fondu, la photo est simplement là
  const instant = useRef(!!url).current
  return (
    <span className="lead-face" data-color={stageInfo(lead.stage).color}>
      {lead.name.charAt(0).toUpperCase()}
      {url && <img key={url} src={url} alt="" draggable={false} data-soft={!instant} />}
    </span>
  )
}
