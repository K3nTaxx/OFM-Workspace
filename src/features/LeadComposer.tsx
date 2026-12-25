import { CameraIcon, CheckIcon } from "@phosphor-icons/react"
import { motion } from "framer-motion"
import { useEffect, useMemo, useRef, useState } from "react"
import { useAuth } from "../auth/AuthProvider"
import type { Lead, LeadStage } from "../data/types"
import { useWorkspace } from "../data/workspace"
import { MEMBERS } from "../lib/expenses"
import { experienceInfo, MIN_AGE, parseLead } from "../lib/leads"
import { hasFiles, imageIn, type Photo } from "../lib/photo"
import { usePhotoPicker } from "../ui/PhotoProvider"
import { useUI } from "../ui/UIProvider"
import { useKeyboardInset } from "../ui/useKeyboardInset"
import { useIsMobile } from "../ui/useIsMobile"

/**
 * Nouveau profil en une ligne, dans n'importe quel ordre : « Inès 23 Lille esthéticienne @ines.mnt ». Chaque case
 * s'allume dès que l'information est comprise ; seul le prénom est obligatoire.
 */
export function LeadComposer({ stage, onAdded, onClose }: { stage: LeadStage; onAdded: (l: Lead) => void; onClose: () => void }) {
  const { store, setLeadPhoto, refresh } = useWorkspace()
  const { choose, crop } = usePhotoPicker()
  const { toast } = useUI()
  const { session } = useAuth()
  const mobile = useIsMobile()
  const [text, setText] = useState("")
  const [busy, setBusy] = useState(false)
  const [photo, setPhoto] = useState<(Photo & { url: string }) | null>(null)
  const [dropping, setDropping] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const keyboard = useKeyboardInset(mobile)
  const me = session?.memberId ?? MEMBERS[0].id
  const found = useMemo(() => parseLead(text), [text])
  const ready = !!found.name && !found.tooYoung && !busy

  useEffect(() => area.current?.focus({ preventScroll: true }), [])
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo])

  const addPhoto = async (image?: Blob | null) => {
    const made = await (image ? crop(image) : choose())
    if (made) setPhoto({ ...made, url: URL.createObjectURL(made.face) })
    if (!mobile) area.current?.focus()
  }

  const slots = [
    { key: "Prénom", value: found.name },
    { key: "Âge", value: found.age ? `${found.age} ans` : null },
    { key: "Ville", value: found.city },
    { key: "Métier", value: found.job },
    { key: "Insta", value: found.insta && `@${found.insta}` },
    { key: "OF", value: experienceInfo(found.experience)?.tag },
  ]

  const add = async () => {
    if (!ready) return
    setBusy(true)
    try {
      const at = new Date().toISOString()
      const { tooYoung: _tooYoung, ...fields } = found
      const lead = await store.createLead({ ...fields, stage, stageAt: at, history: [{ stage, at, by: me }], owner: me })
      onAdded(lead)
      if (photo)
        setLeadPhoto(lead.id, photo).catch((e) => {
          console.error(e)
          toast(`${lead.name} est ajoutée, mais pas sa photo. Remets-la depuis sa fiche.`, "error")
        })
      await refresh()
      setText("")
      setPhoto(null)
      if (!mobile) area.current?.focus()
    } catch (e) {
      console.error(e)
      toast("Profil non enregistré. Vérifie ta connexion puis réessaie.", "error")
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="lead-new"
      style={{ paddingBottom: keyboard || undefined }}
      onSubmit={(e) => {
        e.preventDefault()
        add()
      }}
      data-dropping={dropping}
      onPaste={(e) => {
        const image = imageIn(e.clipboardData)
        if (!image) return
        e.preventDefault()
        addPhoto(image)
      }}
      onDragOver={(e) => hasFiles(e.dataTransfer) && setDropping(true)}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropping(false)}
      onDrop={(e) => {
        setDropping(false)
        const image = imageIn(e.dataTransfer)
        if (!image) return
        e.preventDefault()
        addPhoto(image)
      }}
    >
      <div className="lead-new-top">
        <button type="button" className="lead-new-photo" data-on={!!photo} aria-label={photo ? "Changer la photo" : "Ajouter une photo"} title={photo ? "Changer la photo" : "Ajouter une photo"} onClick={() => addPhoto()}>
          {photo ? (
            <motion.img key={photo.url} src={photo.url} alt="" draggable={false} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 480, damping: 26 }} />
          ) : (
            <CameraIcon size={mobile ? 22 : 17} />
          )}
        </button>
        <textarea
          ref={area}
          className="lead-new-text"
          rows={mobile ? 3 : 2}
          spellCheck={false}
          enterKeyHint="done"
          maxLength={240}
          placeholder="Inès, 23, Lille, esthéticienne, @ines.mnt"
          aria-label="Prénom, âge, ville, métier, Insta"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault()
              add()
            }
            if (e.key === "Escape") {
              e.preventDefault()
              onClose()
            }
          }}
        />
      </div>
      <div className="lead-slots">
        {slots.map((s) => (
          <span key={s.key} className="lead-slot" data-on={!!s.value}>
            {s.value ? (
              <motion.span key="ok" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 620, damping: 30 }}>
                <CheckIcon size={10} weight="bold" />
                {s.value}
              </motion.span>
            ) : (
              s.key
            )}
          </span>
        ))}
      </div>
      {found.tooYoung && <p className="lead-new-error">Moins de {MIN_AGE} ans : impossible de l'ajouter.</p>}
      <div className="lead-new-foot">
        <button type="button" className="btn btn--ghost desktop-only" onClick={onClose}>
          Fermer
        </button>
        <button type="submit" className="btn btn--primary" disabled={!ready}>
          Ajouter
        </button>
      </div>
    </form>
  )
}
