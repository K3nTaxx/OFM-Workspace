import { ArrowRightIcon, CaretRightIcon, PlusIcon, StarIcon, UserCircleCheckIcon, UsersIcon } from "@phosphor-icons/react"
import { AnimatePresence, motion } from "framer-motion"
import { useEffect, useState } from "react"
import { useNavigate } from "react-router-dom"
import { Face } from "../components/Face"
import { LeadFlow } from "../components/LeadFlow"
import type { Lead, LeadStage } from "../data/types"
import { atStage, experienceInfo, LOST, STAGES, waiting, type StageInfo } from "../lib/leads"
import { dossier, pendingCount } from "../models/catalog"
import { useModels } from "../models/ModelsProvider"
import { Row } from "../models/Row"
import { useRemembered } from "../ui/remember"

const SPRING = { type: "spring", stiffness: 460, damping: 40 } as const

interface Props {
  leads: Lead[]
  fresh: string | null
  onAdd: () => void
  onOpen: (l: Lead) => void
  onMenu: (e: React.MouseEvent, l: Lead) => void
  onMove: (l: Lead, s: LeadStage) => void
}

/** La page Profils sur téléphone : les quatre étapes en haut (toucher = n'afficher qu'elle), puis les profils. */
export function PhoneLeads({ leads, fresh, onAdd, onOpen, onMenu, onMove }: Props) {
  const [only, setOnly] = useRemembered<LeadStage | null>("profils.etape", null)
  const [showLost, setShowLost] = useState(false)
  const lost = atStage(leads, "lost")

  // Un profil vient d'être ajouté dans une étape cachée par le filtre : on réaffiche tout pour le voir arriver
  useEffect(() => {
    if (fresh && only && leads.find((l) => l.id === fresh)?.stage !== only) setOnly(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh])
  const shown = STAGES.filter((s) => (only ? s.id === only : atStage(leads, s.id).length > 0))

  if (!leads.length)
    return (
      <div className="people">
        <ModelsRow />
        <div className="empty people-empty">
          <UsersIcon className="empty-icon" size={44} weight="thin" />
          <strong>Aucun profil</strong>
          Ajoute une fille dès que la discussion démarre : vous suivez tous les deux où elle en est.
          <button type="button" className="btn btn--primary" onClick={onAdd}>
            <PlusIcon size={16} weight="bold" /> Nouveau profil
          </button>
        </div>
      </div>
    )

  return (
    <div className="people">
      <ModelsRow />
      <LeadFlow leads={leads} selected={only} onSelect={(s) => setOnly(only === s ? null : s)} />

      <AnimatePresence mode="popLayout" initial={false}>
        {shown.map((s) => (
          <motion.section key={s.id} layout="position" className="people-group" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={SPRING}>
            <h3>
              <span className="lead-dot" data-color={s.color} />
              {s.label}
            </h3>
            {atStage(leads, s.id).length ? (
              <AnimatePresence mode="popLayout" initial={false}>
                {atStage(leads, s.id).map((l) => (
                  <Person key={l.id} lead={l} stage={s} fresh={fresh === l.id} onOpen={() => onOpen(l)} onMenu={(e) => onMenu(e, l)} onNext={s.next && (() => onMove(l, s.next!.to))} />
                ))}
              </AnimatePresence>
            ) : (
              <p className="people-none">{s.hint}</p>
            )}
          </motion.section>
        ))}
        {!only && lost.length > 0 && (
          <motion.section key="lost" layout="position" className="people-group" transition={SPRING}>
            <button type="button" className="people-lost" aria-expanded={showLost} onClick={() => setShowLost(!showLost)}>
              {LOST.label}
              <span className="tnum">{lost.length}</span>
              <motion.span animate={{ rotate: showLost ? 90 : 0 }} transition={{ duration: 0.18 }}>
                <CaretRightIcon size={14} weight="bold" />
              </motion.span>
            </button>
            {showLost && lost.map((l) => <Person key={l.id} lead={l} stage={LOST} fresh={false} onOpen={() => onOpen(l)} onMenu={(e) => onMenu(e, l)} />)}
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  )
}

/** L'entrée vers les modèles, avec ce qui attend une réponse. */
function ModelsRow() {
  const navigate = useNavigate()
  const { data, ready } = useModels()
  const waiting = data.models.reduce((n, m) => n + pendingCount(m, dossier(data, m.id)), 0)
  if (!ready) return null
  return (
    <div className="lg-box">
      <Row
        icon={<UserCircleCheckIcon size={24} />}
        title="Modèles"
        sub={data.models.length ? data.models.slice(0, 4).map((m) => m.name).join(", ") : "Leurs espaces, contenus et messages"}
        end={waiting > 0 && <span className="nav-badge tnum">{waiting}</span>}
        onClick={() => navigate("/modeles")}
      />
    </div>
  )
}

function Person({ lead, stage, fresh, onOpen, onMenu, onNext }: { lead: Lead; stage: StageInfo; fresh: boolean; onOpen: () => void; onMenu: (e: React.MouseEvent) => void; onNext?: () => void }) {
  const wait = waiting(lead)
  const xp = experienceInfo(lead.experience)
  const about = [lead.city, lead.job].filter(Boolean).join(" · ")
  const insta = lead.insta ? `@${lead.insta}` : lead.stage === "ready" ? "Insta à demander" : null
  return (
    <motion.article
      layout="position"
      className="person"
      data-fresh={fresh}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.94, transition: { duration: 0.14 } }}
      transition={SPRING}
    >
      <button type="button" className="person-main" onClick={onOpen} onContextMenu={onMenu}>
        <Face lead={lead} />
        <span className="person-id">
          <strong>
            <span>{lead.name}</span>
            {lead.age && <small className="tnum">{lead.age} ans</small>}
            {lead.starred && <StarIcon className="card-star" size={14} weight="fill" aria-label="Fort potentiel" />}
          </strong>
          {about && <span className="person-about">{about}</span>}
          {(insta || xp) && (
            <span className="person-about">
              {insta && <span data-missing={!lead.insta}>{insta}</span>}
              {insta && xp && " · "}
              {xp?.tag}
            </span>
          )}
        </span>
        <CaretRightIcon className="person-go" size={14} weight="bold" />
      </button>
      {onNext && stage.next && (
        <div className="person-foot">
          <span className="card-when tnum" data-late={wait.late}>
            {wait.text}
          </span>
          <button type="button" className="person-next" data-main={lead.stage === "ready"} onClick={onNext}>
            {stage.next.label}
            <ArrowRightIcon size={13} weight="bold" />
          </button>
        </div>
      )}
    </motion.article>
  )
}
