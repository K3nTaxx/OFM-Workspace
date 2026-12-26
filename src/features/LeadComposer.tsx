import { CameraIcon, CheckIcon } from "@phosphor-icons/react"
import { motion } from "framer-motion"
import { useEffect, useMemo, useRef, useState } from "react"
import { useAuth } from "../auth/AuthProvider"
import type { Lead, LeadStage } from "../data/types"
import { useWorkspace } from "../data/workspace"
import { MEMBERS } from "../lib/expenses"
import { addNotes, type Reading } from "../lib/captures"
import { experienceInfo, leadLine, MIN_AGE, parseLead, type ParsedLead } from "../lib/leads"
import { hasFiles, imagesIn, type Photo } from "../lib/photo"
import { usePhotoPicker } from "../ui/PhotoProvider"
import { useUI } from "../ui/UIProvider"
import { useAutoHeight } from "../ui/useAutoHeight"
import { useCaptures } from "../ui/useCaptures"
import { useKeyboardInset } from "../ui/useKeyboardInset"
import { useIsMobile } from "../ui/useIsMobile"
import { CaptureBox } from "./CaptureBox"

/**
 * Nouveau profil : des captures de la conversation (l'IA écrit la ligne et les notes à notre place), ou une ligne tapée
 * dans n'importe quel ordre : « Inès 23 Lille esthéticienne @ines.mnt ». Chaque case s'allume dès que l'information est
 * comprise ; seul le prénom est obligatoire. `pasted` : captures déjà collées sur la page, lues dès l'ouverture.
 */
export function LeadComposer({ stage, pasted, onAdded, onClose }: { stage: LeadStage; pasted?: File[]; onAdded: (l: Lead) => void; onClose: () => void }) {
  const { store, setLeadPhoto, refresh } = useWorkspace()
  const { choose, crop } = usePhotoPicker()
  const { toast } = useUI()
  const { session } = useAuth()
  const mobile = useIsMobile()
  const [text, setText] = useState("")
  // La ligne écrite d'après les captures : tant qu'on n'y touche pas, ses informations sont prises telles quelles
  const [written, setWritten] = useState<{ line: string; facts: ParsedLead } | null>(null)
  const [notes, setNotes] = useState("")
  const [minor, setMinor] = useState(false)
  const [busy, setBusy] = useState(false)
  const [photo, setPhoto] = useState<(Photo & { url: string }) | null>(null)
  const [dropping, setDropping] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const notesArea = useRef<HTMLTextAreaElement>(null)
  const keyboard = useKeyboardInset(mobile)
  const me = session?.memberId ?? MEMBERS[0].id
  const found = useMemo(() => (written?.line === text ? written.facts : parseLead(text, written?.facts)), [text, written])

  /** Ce qui est tapé reste ; les captures remplissent le reste de la ligne, puis les notes. */
  const fill = (read: Reading) => {
    const lues = captures.shots.length > 1 ? `${captures.shots.length} captures lues` : "Capture lue"
    if (read.minor || found.tooYoung) {
      setMinor(true)
      return lues
    }
    const facts: ParsedLead = {
      name: found.name || read.name || "",
      age: found.age ?? read.age,
      city: found.city ?? read.city,
      job: found.job ?? read.job,
      insta: found.insta ?? read.insta,
      experience: found.experience ?? read.experience,
      tooYoung: false,
    }
    const line = leadLine(facts)
    setWritten({ line, facts })
    setText(line)
    setNotes((n) => addNotes(n, read.notes))
    // Prénom absent des captures : le curseur l'attend au début de la ligne
    if (!facts.name)
      requestAnimationFrame(() => {
        area.current?.focus()
        area.current?.setSelectionRange(0, 0)
      })
    return lues
  }
  const captures = useCaptures({ known: () => ({ ...found, notes }), onRead: fill })
  const reading = captures.status === "reading"
  const ready = !!found.name && !found.tooYoung && !minor && !busy && !reading
  useAutoHeight(area, text, 170)
  useAutoHeight(notesArea, notes, 260)

  // Sur téléphone, le clavier cacherait le bouton des captures
  useEffect(() => {
    if (!mobile) area.current?.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const { read } = captures
  useEffect(() => {
    if (pasted?.length) read(pasted)
  }, [pasted, read])

  // Ctrl V : des captures, où que soit le curseur (sauf pendant qu'on cadre sa photo)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const images = e.defaultPrevented || document.querySelector(".sheet--photo") ? [] : imagesIn(e.clipboardData)
      if (!images.length) return
      e.preventDefault()
      read(images)
    }
    window.addEventListener("paste", onPaste)
    return () => window.removeEventListener("paste", onPaste)
  }, [read])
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
      const lead = await store.createLead({ ...fields, notes: notes.trim(), stage, stageAt: at, history: [{ stage, at, by: me }], owner: me })
      onAdded(lead)
      if (photo)
        setLeadPhoto(lead.id, photo).catch((e) => {
          console.error(e)
          toast(`${lead.name} est ajoutée, mais pas sa photo. Remets-la depuis sa fiche.`, "error")
        })
      await refresh()
      setText("")
      setWritten(null)
      setNotes("")
      captures.reset()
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
      onDragOver={(e) => hasFiles(e.dataTransfer) && setDropping(true)}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropping(false)}
      onDrop={(e) => {
        setDropping(false)
        const images = imagesIn(e.dataTransfer)
        if (!images.length) return
        e.preventDefault()
        // Lâchée sur le rond : c'est sa photo ; partout ailleurs, des captures à lire
        if (images.length === 1 && (e.target as Element).closest(".lead-new-photo")) addPhoto(images[0])
        else read(images)
      }}
    >
      <CaptureBox label="Remplir avec des captures" captures={captures} />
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
          <span key={s.key} className="lead-slot" data-on={!!s.value} data-missing={(!!written && s.key === "Prénom" && !s.value) || undefined}>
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
      {(notes || written) && !minor && (
        <textarea ref={notesArea} className="textarea lead-new-notes selectable" rows={2} maxLength={4000} placeholder="Notes" aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
      )}
      {(found.tooYoung || minor) && (
        <p className="lead-new-error">
          {minor ? `D'après les captures, elle a moins de ${MIN_AGE} ans` : `Moins de ${MIN_AGE} ans`} : impossible de l'ajouter.
        </p>
      )}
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
