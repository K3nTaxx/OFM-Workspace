import { CameraIcon, ChatCircleIcon, CopyIcon, InstagramLogoIcon, StarIcon, TrashIcon } from "@phosphor-icons/react"
import { useAuth } from "../auth/AuthProvider"
import type { Lead, LeadStage } from "../data/types"
import { useWorkspace } from "../data/workspace"
import { MEMBERS } from "../lib/expenses"
import { CLOSER, instaUrl, leadMessage, LOST, moveLead, ofName, stageInfo, STAGES } from "../lib/leads"
import { usePhotoPicker } from "../ui/PhotoProvider"
import { useUI } from "../ui/UIProvider"
import { useModelActions } from "./models/TeamModels"

const copyText = (text: string) =>
  navigator.clipboard.writeText(text).then(
    () => true,
    () => false,
  )

/** Tout ce qu'on peut faire d'un profil, au même endroit pour la carte, la fiche, le menu et le glisser-déposer. */
export function useLeadActions() {
  const { patchLead, setLeadPhoto, store, refresh } = useWorkspace()
  const { choose, crop } = usePhotoPicker()
  const { toast, confirm } = useUI()
  const { session } = useAuth()
  const me = session?.memberId ?? MEMBERS[0].id
  const models = useModelActions()

  const move = async (lead: Lead, stage: LeadStage) => {
    if (lead.stage === stage) return
    // Envoyer à Enzo = la fiche est déjà copiée, il n'y a plus qu'à la coller sur WhatsApp
    const copying = stage === "sent" ? copyText(leadMessage(lead)) : null
    await patchLead(lead.id, (l) => moveLead(l, stage, me))
    if (copying) toast((await copying) ? `Fiche ${ofName(lead.name)} copiée : colle-la à ${CLOSER}` : `${lead.name} est chez ${CLOSER}`)
    // Son espace et ses identifiants se créent avec : la fenêtre montre le message à lui envoyer
    else if (stage === "signed") await models.create(lead.name, lead.id)
    else toast(stage === "lost" ? `${lead.name} : sans suite` : `${lead.name} : ${stageInfo(stage).label.toLowerCase().replace(CLOSER.toLowerCase(), CLOSER)}`)
    if (lead.stage === "signed") await models.undo(lead.id)
  }

  /** On s'est reparlé, Enzo l'a relancée… : la fiche repart à zéro pour les relances. */
  const touch = async (lead: Lead) => {
    await patchLead(lead.id, (l) => ({ notes: l.notes }))
    toast("Relance notée")
  }

  const star = (lead: Lead) => patchLead(lead.id, (l) => ({ starred: !l.starred }))

  /** Met une photo : l'image donnée (collée, déposée) ou, sans rien, celle qu'on choisit sur l'appareil. */
  const changePhoto = async (lead: Lead, image?: Blob) => {
    const photo = await (image ? crop(image) : choose())
    if (!photo) return
    await setLeadPhoto(lead.id, photo).catch((e) => {
      console.error(e)
      toast("Photo non enregistrée. Vérifie ta connexion puis réessaie.", "error")
    })
  }

  const recropPhoto = async (lead: Lead) => lead.photo && changePhoto(lead, await store.readPhoto(lead.photo))

  const removePhoto = async (lead: Lead) => {
    const ok = await confirm({ title: "Retirer sa photo ?", message: "Elle est effacée pour vous deux. Sa fiche ne change pas.", confirmLabel: "Retirer", danger: true })
    if (ok) await setLeadPhoto(lead.id, null)
    return ok
  }

  const copy = async (text: string, done: string) => {
    if (await copyText(text)) toast(done)
    else toast("Copie refusée par le navigateur", "error")
  }

  const remove = async (lead: Lead) => {
    const ok = await confirm({
      title: `Supprimer ${lead.name} ?`,
      message: "Sa fiche, sa photo et ses informations sont effacées pour vous deux, sans retour possible.",
      confirmLabel: "Supprimer",
      danger: true,
    })
    if (!ok) return false
    await store.deleteLead(lead.id)
    await refresh()
    toast("Profil supprimé")
    return true
  }

  const menuFor = (lead: Lead) => [
    { heading: "Où on en est" },
    ...[...STAGES, LOST].map((s) => ({ label: s.label, icon: <span className="lead-dot" data-color={s.color} />, checked: s.id === lead.stage, onSelect: () => move(lead, s.id) })),
    { separator: true },
    ...(lead.stage === "discussion" || lead.stage === "sent"
      ? [{ label: "Relancée aujourd'hui", icon: <ChatCircleIcon size={15} />, onSelect: () => touch(lead) }]
      : []),
    { label: lead.starred ? "Retirer « fort potentiel »" : "Fort potentiel", icon: <StarIcon size={15} />, onSelect: () => star(lead) },
    { label: lead.photo ? "Changer la photo" : "Ajouter une photo", icon: <CameraIcon size={15} />, onSelect: () => changePhoto(lead) },
    { label: "Copier la fiche", icon: <CopyIcon size={15} />, onSelect: () => copy(leadMessage(lead), "Fiche copiée") },
    ...(lead.insta
      ? [{ label: "Ouvrir son Insta", icon: <InstagramLogoIcon size={15} />, onSelect: () => window.open(instaUrl(lead.insta!), "_blank", "noopener") }]
      : []),
    { separator: true },
    { label: "Supprimer…", icon: <TrashIcon size={15} />, danger: true, onSelect: () => remove(lead) },
  ]

  return { me, move, touch, star, copy, remove, menuFor, changePhoto, recropPhoto, removePhoto }
}
