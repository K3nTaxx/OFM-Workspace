import { ArrowRightIcon, ArrowSquareOutIcon, CameraIcon, CheckIcon, CopyIcon, DotsThreeIcon, StarIcon, XIcon } from "@phosphor-icons/react"
import { AnimatePresence, motion } from "framer-motion"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Segmented } from "../components/Controls"
import { Face } from "../components/Face"
import { DraftInput, InlineText } from "../components/Inputs"
import { Sheet } from "../components/Overlays"
import type { Lead, LeadExperience } from "../data/types"
import { useWorkspace } from "../data/workspace"
import { MEMBERS, memberName } from "../lib/expenses"
import { fmt } from "../lib/format"
import { cleanInsta, EXPERIENCES, instaUrl, MIN_AGE, stageIndex, stageInfo, STAGES, waiting } from "../lib/leads"
import { hasFiles, imageIn } from "../lib/photo"
import { useLayer } from "../ui/layers"
import { useUI } from "../ui/UIProvider"
import { useIsMobile } from "../ui/useIsMobile"
import { useKeyboardInset } from "../ui/useKeyboardInset"
import { PhotoView } from "./PhotoView"
import { useLeadActions } from "./useLeadActions"

const SPRING = { type: "spring", stiffness: 420, damping: 40 } as const

/** Fiche d'un profil : panneau à droite sur PC, feuille du bas sur téléphone. */
export function LeadDetail({ lead, onClose }: { lead: Lead | null; onClose: () => void }) {
  const mobile = useIsMobile()
  // Pendant que la fiche se referme, son contenu reste affiché
  const [seen, setSeen] = useState(lead)
  if (lead && lead !== seen) setSeen(lead)
  const shown = lead ?? seen
  useLayer(!!lead && !mobile, onClose)

  if (mobile)
    return (
      <Sheet open={!!lead} onClose={onClose} title="Profil" className="sheet--lead">
        {shown && <Detail key={shown.id} lead={shown} onClose={onClose} />}
      </Sheet>
    )

  return createPortal(
    <AnimatePresence>
      {lead && (
        <motion.div
          className="lead-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onPointerDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.aside
            className="lead-drawer"
            role="dialog"
            aria-label={`Profil de ${lead.name}`}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%", transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } }}
            transition={SPRING}
          >
            <Detail key={lead.id} lead={lead} onClose={onClose} />
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

const text = (v?: string | null) => v ?? ""
const parseText = (s: string) => s.trim().slice(0, 80) || null
const ageText = (v?: number | null) => (v ? String(v) : "")

function Detail({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const { patchLead } = useWorkspace()
  const { openMenu, toast } = useUI()
  const { move, touch, star, copy, menuFor, remove, changePhoto } = useLeadActions()
  const mobile = useIsMobile()
  const [typing, setTyping] = useState(false)
  const keyboard = useKeyboardInset(mobile && typing)
  const stage = stageInfo(lead.stage)
  const wait = waiting(lead)
  const [dropping, setDropping] = useState(false)

  // Image copiée (capture d'écran, clic droit « Copier l'image ») : Ctrl V n'importe où dans la fiche
  const paste = useRef((_: Blob) => {})
  paste.current = (image) => changePhoto(lead, image)
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const image = e.defaultPrevented ? null : imageIn(e.clipboardData)
      if (!image) return
      e.preventDefault()
      paste.current(image)
    }
    window.addEventListener("paste", onPaste)
    return () => window.removeEventListener("paste", onPaste)
  }, [])

  // Une valeur refusée n'est pas enregistrée : le champ reprend l'ancienne
  const parseAge = (s: string) => {
    if (!s.trim()) return null
    const n = Number(s.trim())
    if (Number.isInteger(n) && n >= MIN_AGE && n <= 99) return n
    toast(n < MIN_AGE ? `Moins de ${MIN_AGE} ans : refusé` : "Indique un âge en chiffres", "error")
    return undefined
  }
  const parseInsta = (s: string) => {
    if (!s.trim()) return null
    const handle = cleanInsta(s)
    if (handle) return handle
    toast("Ce pseudo Insta n'est pas valable", "error")
    return undefined
  }

  return (
    <div
      className="lead"
      style={{ paddingBottom: keyboard || undefined }}
      onFocus={(e) => setTyping(e.target.matches("input, textarea"))}
      onBlur={() => setTyping(false)}
      data-dropping={dropping}
      onDragOver={(e) => hasFiles(e.dataTransfer) && setDropping(true)}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropping(false)}
      onDrop={(e) => {
        setDropping(false)
        const image = imageIn(e.dataTransfer)
        if (!image) return
        e.preventDefault()
        changePhoto(lead, image)
      }}
    >
      <header className="lead-head">
        <FaceButton lead={lead} onAdd={() => changePhoto(lead)} />
        <div className="lead-id">
          <InlineText className="lead-name" value={lead.name} onSave={(name) => name && patchLead(lead.id, { name: name.slice(0, 80) })} />
          <span className="lead-by">
            Ajoutée{lead.createdBy ? ` par ${memberName(lead.createdBy)}` : ""} le {fmt(lead.createdAt, "d MMM").replace(".", "")}
          </span>
        </div>
        <button type="button" className="btn btn--ghost btn--icon lead-star" data-on={lead.starred} aria-pressed={lead.starred} aria-label="Fort potentiel" title="Fort potentiel" onClick={() => star(lead)}>
          <StarIcon size={17} weight={lead.starred ? "fill" : "regular"} />
        </button>
        <button type="button" className="btn btn--ghost btn--icon" aria-label="Plus d'actions" onClick={(e) => openMenu(e, menuFor(lead))}>
          <DotsThreeIcon size={19} weight="bold" />
        </button>
        <button type="button" className="btn btn--ghost btn--icon desktop-only" aria-label="Fermer" onClick={onClose}>
          <XIcon size={15} />
        </button>
      </header>

      <section className="lead-path">
        <Track lead={lead} onMove={(s) => move(lead, s)} />
        {wait.late && lead.stage !== "ready" && (
          <div className="lead-late">
            <span>{wait.text}</span>
            <button type="button" className="btn btn--sm" onClick={() => touch(lead)}>
              Relancée
            </button>
          </div>
        )}
        {stage.next && (
          <button type="button" className="btn btn--primary lead-next" onClick={() => move(lead, stage.next!.to)}>
            {stage.next.label}
            <ArrowRightIcon size={15} weight="bold" />
          </button>
        )}
        {lead.stage === "lost" && (
          <button type="button" className="btn lead-next" onClick={() => move(lead, "discussion")}>
            Reprendre la discussion
          </button>
        )}
      </section>

      <section className="lead-props">
        <label className="prop">
          <span className="prop-label">Âge</span>
          <DraftInput className="input input--bare" inputMode="numeric" maxLength={2} placeholder="Ajouter" value={lead.age} format={ageText} parse={parseAge} onSave={(age) => patchLead(lead.id, { age })} />
        </label>
        <label className="prop">
          <span className="prop-label">Ville</span>
          <DraftInput className="input input--bare" placeholder="Ajouter" value={lead.city} format={text} parse={parseText} onSave={(city) => patchLead(lead.id, { city })} />
        </label>
        <label className="prop">
          <span className="prop-label">Métier</span>
          <DraftInput className="input input--bare" placeholder="Ajouter" value={lead.job} format={text} parse={parseText} onSave={(job) => patchLead(lead.id, { job })} />
        </label>
        <div className="prop">
          <span className="prop-label">Insta</span>
          <div className="prop-inline lead-insta">
            <DraftInput className="input input--bare" aria-label="Pseudo Insta" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Ajouter" value={lead.insta} format={text} parse={parseInsta} onSave={(insta) => patchLead(lead.id, { insta })} />
            {lead.insta && (
              <>
                <button type="button" className="btn btn--ghost btn--icon" aria-label="Copier le pseudo" title="Copier" onClick={() => copy(`@${lead.insta}`, "Insta copié")}>
                  <CopyIcon size={15} />
                </button>
                <a className="btn btn--ghost btn--icon" href={instaUrl(lead.insta)} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir son Insta" title="Ouvrir">
                  <ArrowSquareOutIcon size={15} />
                </a>
              </>
            )}
          </div>
        </div>
        <div className="prop">
          <span className="prop-label">OnlyFans</span>
          <Segmented<LeadExperience>
            value={lead.experience as LeadExperience}
            onChange={(v) => patchLead(lead.id, { experience: v === lead.experience ? null : v })}
            options={EXPERIENCES.map((e) => ({ value: e.id, label: e.label }))}
          />
        </div>
        <div className="prop">
          <span className="prop-label">Lui parle</span>
          <Segmented value={lead.owner ?? ""} onChange={(owner) => patchLead(lead.id, { owner })} options={MEMBERS.map((m) => ({ value: m.id, label: m.name }))} />
        </div>
      </section>

      <NotesField value={lead.notes} onSave={(notes) => patchLead(lead.id, { notes })} />

      <footer className="lead-foot">
        {lead.stage !== "lost" && lead.stage !== "signed" && (
          <button type="button" className="btn btn--ghost" onClick={() => move(lead, "lost")}>
            Sans suite
          </button>
        )}
        <button type="button" className="btn btn--ghost btn--danger" onClick={async () => (await remove(lead)) && onClose()}>
          Supprimer
        </button>
      </footer>
    </div>
  )
}

/** Le rond de la fiche : sans photo, il en demande une ; avec, il l'ouvre en grand. */
function FaceButton({ lead, onAdd }: { lead: Lead; onAdd: () => void }) {
  const [from, setFrom] = useState<DOMRect | null>(null)
  // Photo retirée pendant qu'elle est ouverte (par l'autre compte) : la suivante ne doit pas s'ouvrir toute seule
  useEffect(() => {
    if (!lead.photo) setFrom(null)
  }, [lead.photo])
  const label = lead.photo ? "Voir la photo" : "Ajouter une photo"
  return (
    <>
      <button type="button" className="face-btn" aria-label={label} title={label} onClick={(e) => (lead.photo ? setFrom(e.currentTarget.getBoundingClientRect()) : onAdd())}>
        <Face lead={lead} />
        {!lead.photo && (
          <span className="face-add">
            <CameraIcon size={12} weight="fill" />
          </span>
        )}
      </button>
      <PhotoView lead={lead} from={from} onClose={() => setFrom(null)} />
    </>
  )
}

/** Le parcours : quatre étapes reliées, avec la date de chacune. Toucher une étape y place le profil. */
function Track({ lead, onMove }: { lead: Lead; onMove: (s: Lead["stage"]) => void }) {
  const current = stageIndex(lead.stage)
  const dateOf = (id: Lead["stage"]) => lead.history.filter((h) => h.stage === id).at(-1)?.at
  return (
    <div className="track" data-lost={lead.stage === "lost"}>
      <div className="track-line">
        <motion.span initial={false} animate={{ scaleX: Math.max(0, current) / (STAGES.length - 1) }} transition={{ type: "spring", stiffness: 260, damping: 32 }} />
      </div>
      {STAGES.map((s, i) => {
        const state = i < current || lead.stage === "signed" ? "done" : i === current ? "now" : "next"
        const at = i <= current ? dateOf(s.id) : null
        return (
          <button key={s.id} type="button" className="track-step" data-state={state} data-color={s.color} aria-current={i === current ? "step" : undefined} onClick={() => onMove(s.id)}>
            <motion.span className="track-dot" initial={false} animate={{ scale: i === current ? [0.7, 1.18, 1] : 1 }} transition={{ duration: 0.42, ease: [0.2, 0.8, 0.2, 1] }}>
              {state === "done" && <CheckIcon size={11} weight="bold" />}
            </motion.span>
            <span className="track-label">{s.short}</span>
            <span className="track-date tnum">{at ? fmt(at, "d MMM").replace(".", "") : ""}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Notes libres : enregistrées pendant qu'on écrit (petite pause) et en quittant le champ. */
function NotesField({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value)
  const latest = useRef({ draft, value, onSave })
  latest.current = { draft, value, onSave }
  const focused = useRef(false)

  // L'autre compte a modifié la note : on ne remplace pas le texte en cours d'écriture
  useEffect(() => {
    if (!focused.current) setDraft(value)
  }, [value])

  useEffect(() => {
    if (draft === value) return
    const t = window.setTimeout(() => latest.current.draft !== latest.current.value && latest.current.onSave(latest.current.draft), 900)
    return () => window.clearTimeout(t)
  }, [draft, value])

  // Fiche fermée avant la fin de la pause : rien n'est perdu
  useEffect(() => () => void (latest.current.draft !== latest.current.value && latest.current.onSave(latest.current.draft)), [])

  return (
    <section className="lead-notes">
      <span className="section-title">Notes</span>
      <textarea
        className="textarea selectable"
        rows={4}
        placeholder="Ce qu'elle a dit, ce qu'elle cherche, quand la rappeler…"
        value={draft}
        maxLength={4000}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false
          if (draft !== value) onSave(draft)
        }}
        onChange={(e) => setDraft(e.target.value)}
      />
    </section>
  )
}
