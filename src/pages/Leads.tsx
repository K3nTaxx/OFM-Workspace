import { ArrowRightIcon, CaretLeftIcon, CaretRightIcon, PlusIcon, StarIcon, WarningCircleIcon } from "@phosphor-icons/react"
import { AnimatePresence, LayoutGroup, motion, type PanInfo } from "framer-motion"
import { useEffect, useMemo, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { Toolbar } from "../components/Chrome"
import { Avatar, Tag } from "../components/Controls"
import { Face } from "../components/Face"
import { Sheet } from "../components/Overlays"
import type { Lead, LeadStage } from "../data/types"
import { useWorkspace } from "../data/workspace"
import { LeadComposer } from "../features/LeadComposer"
import { LeadDetail } from "../features/LeadDetail"
import { PhoneLeads } from "../features/PhoneLeads"
import { useLeadActions } from "../features/useLeadActions"
import { memberName } from "../lib/expenses"
import { atStage, experienceInfo, inProgress, stageInfo, STAGES, waiting, type StageInfo } from "../lib/leads"
import { hasFiles, imageIn, imagesIn } from "../lib/photo"
import { anyLayerOpen, isTyping } from "../ui/layers"
import { useUI } from "../ui/UIProvider"
import { useIsMobile } from "../ui/useIsMobile"

const CARD_SPRING = { type: "spring", stiffness: 480, damping: 40, mass: 0.9 } as const

export function Leads() {
  const { leads, leadsReady, loaded } = useWorkspace()
  const { openMenu, toast } = useUI()
  const actions = useLeadActions()
  const navigate = useNavigate()
  const mobile = useIsMobile()
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState<LeadStage | null>(null)
  // Captures collées sur la page (Ctrl V) : elles ouvrent un nouveau profil
  const [pasted, setPasted] = useState<File[]>()
  const [fresh, setFresh] = useState<string | null>(null)
  const openId = params.get("profil")
  const open = leads.find((l) => l.id === openId) ?? null
  const active = inProgress(leads).length

  const openLead = (id: string | null) => setParams(id ? { profil: id } : {}, { replace: true })

  // Accueil ou palette de commandes : /profils?nouveau=1 ouvre directement l'ajout
  useEffect(() => {
    if (!params.get("nouveau")) return
    setAdding("discussion")
    setParams({}, { replace: true })
  }, [params, setParams])

  useEffect(() => {
    if (adding || openId) return
    const onPaste = (e: ClipboardEvent) => {
      const images = e.defaultPrevented || anyLayerOpen() || isTyping(e.target) ? [] : imagesIn(e.clipboardData)
      if (!images.length) return
      e.preventDefault()
      setPasted(images)
      setAdding("discussion")
    }
    window.addEventListener("paste", onPaste)
    return () => window.removeEventListener("paste", onPaste)
  }, [adding, openId])
  useEffect(() => {
    if (!adding) setPasted(undefined)
  }, [adding])

  // En direct : ce que fait l'autre compte est annoncé
  const known = useRef<Map<string, LeadStage> | null>(null)
  useEffect(() => {
    if (!loaded || !leadsReady) return
    const before = known.current
    known.current = new Map(leads.map((l) => [l.id, l.stage]))
    if (!before) return
    for (const l of leads) {
      const by = l.history.at(-1)?.by
      if (before.get(l.id) === l.stage || !by || by === actions.me) continue
      toast(before.has(l.id) ? `${memberName(by)} a passé ${l.name} dans « ${stageInfo(l.stage).label} »` : `${memberName(by)} a ajouté ${l.name}`, "info")
    }
  }, [leads, leadsReady, loaded, actions.me, toast])

  const added = (l: Lead) => {
    setFresh(l.id)
    window.setTimeout(() => setFresh((id) => (id === l.id ? null : id)), 2400)
  }

  const onMenu = (e: React.MouseEvent, l: Lead) => {
    e.preventDefault()
    openMenu(e, actions.menuFor(l))
  }

  const detail = <LeadDetail lead={open} onClose={() => openLead(null)} />

  if (mobile)
    return (
      <>
        <Toolbar>
          <button type="button" className="btn btn--ghost btn--icon toolbar-back" onClick={() => navigate("/")} aria-label="Accueil">
            <CaretLeftIcon size={22} />
          </button>
          <div className="toolbar-title">
            Profils outreach
            {active > 0 && <small className="tnum">{active} en cours</small>}
          </div>
          <div className="toolbar-spacer" />
          <div className="toolbar-group">
            <button type="button" className="btn btn--primary" onClick={() => setAdding("discussion")} aria-label="Nouveau profil">
              <PlusIcon size={15} weight="bold" />
            </button>
          </div>
        </Toolbar>
        <div className="page-scroll">
          {leadsReady && <PhoneLeads leads={leads} fresh={fresh} onAdd={() => setAdding("discussion")} onOpen={(l) => openLead(l.id)} onMenu={onMenu} onMove={actions.move} />}
        </div>
        <Sheet open={!!adding} onClose={() => setAdding(null)} title="Nouveau profil" className="sheet--newlead">
          <LeadComposer
            stage="discussion"
            onAdded={(l) => {
              added(l)
              setAdding(null)
              toast(`${l.name} ajoutée`)
            }}
            onClose={() => setAdding(null)}
          />
        </Sheet>
        {detail}
      </>
    )

  return (
    <>
      <Toolbar>
        <div className="toolbar-title">
          Profils outreach
          {active > 0 && <small className="tnum">{active} en cours</small>}
        </div>
        <div className="toolbar-spacer" />
        <div className="toolbar-group">
          <button type="button" className="btn btn--primary" onClick={() => setAdding("discussion")} aria-label="Nouveau profil">
            <PlusIcon size={15} weight="bold" />
            Nouveau profil
          </button>
        </div>
      </Toolbar>
      <motion.div className="page-scroll" layoutScroll>
        {leadsReady && (
          <Board
            leads={leads}
            fresh={fresh}
            adding={adding}
            setAdding={setAdding}
            pasted={pasted}
            onAdded={added}
            onOpen={(l) => openLead(l.id)}
            onMenu={onMenu}
            onMove={actions.move}
            onPhoto={actions.changePhoto}
          />
        )}
      </motion.div>
      {detail}
    </>
  )
}

interface BoardProps {
  leads: Lead[]
  fresh: string | null
  adding: LeadStage | null
  setAdding: (s: LeadStage | null) => void
  pasted?: File[]
  onAdded: (l: Lead) => void
  onOpen: (l: Lead) => void
  onMenu: (e: React.MouseEvent, l: Lead) => void
  onMove: (l: Lead, s: LeadStage) => void
  onPhoto: (l: Lead, image: Blob) => void
}

/** Le tableau (PC) : une colonne par étape, les cartes se glissent de l'une à l'autre. */
function Board({ leads, fresh, adding, setAdding, pasted, onAdded, onOpen, onMenu, onMove, onPhoto }: BoardProps) {
  const board = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState<LeadStage | null>(null)
  const [dragging, setDragging] = useState<string | null>(null)
  const [showLost, setShowLost] = useState(false)
  const lost = useMemo(() => atStage(leads, "lost"), [leads])

  const stageUnder = (p: { x: number; y: number }): LeadStage | null => {
    for (const el of board.current?.querySelectorAll<HTMLElement>("[data-drop]") ?? []) {
      const r = el.getBoundingClientRect()
      if (p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) return el.dataset.drop as LeadStage
    }
    return null
  }

  const drag = (l: Lead) => ({
    onStart: () => setDragging(l.id),
    onMove: (info: PanInfo) => setOver(stageUnder(info.point)),
    onEnd: (info: PanInfo) => {
      const to = stageUnder(info.point)
      setDragging(null)
      setOver(null)
      if (to && to !== l.stage) onMove(l, to)
    },
  })

  return (
    <LayoutGroup id="profils">
      <div ref={board} className="board" data-dragging={!!dragging}>
        <div className="board-cols">
          {STAGES.map((s) => (
            <Column key={s.id} stage={s} count={atStage(leads, s.id).length} over={over === s.id} onAdd={() => setAdding(adding === s.id ? null : s.id)}>
              <AnimatePresence initial={false}>
                {adding === s.id && (
                  <motion.div
                    key="ajout"
                    className="lead-new-wrap"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={CARD_SPRING}
                  >
                    <LeadComposer stage={s.id} pasted={pasted} onAdded={onAdded} onClose={() => setAdding(null)} />
                  </motion.div>
                )}
              </AnimatePresence>
              {atStage(leads, s.id).map((l) => (
                <Card key={l.id} lead={l} fresh={fresh === l.id} lifted={dragging === l.id} drag={drag(l)} onOpen={() => onOpen(l)} onMenu={(e) => onMenu(e, l)} onNext={s.next && (() => onMove(l, s.next!.to))} onPhoto={(image) => onPhoto(l, image)} />
              ))}
              {!atStage(leads, s.id).length && adding !== s.id && <p className="board-hint">{s.hint}</p>}
            </Column>
          ))}
        </div>

        <section className="board-lost" data-drop="lost" data-over={over === "lost"}>
          <button type="button" className="board-lost-head" aria-expanded={showLost} onClick={() => setShowLost(!showLost)} disabled={!lost.length}>
            <motion.span animate={{ rotate: showLost && lost.length ? 90 : 0 }} transition={{ duration: 0.18 }}>
              <CaretRightIcon size={12} weight="bold" />
            </motion.span>
            Sans suite
            <span className="tnum">{lost.length}</span>
          </button>
          <AnimatePresence initial={false}>
            {showLost && lost.length > 0 && (
              <motion.div className="board-lost-rows" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={CARD_SPRING}>
                {lost.map((l) => (
                  <button key={l.id} type="button" className="lost-row" onClick={() => onOpen(l)} onContextMenu={(e) => onMenu(e, l)}>
                    <b>{l.name}</b>
                    <span>{[l.age && `${l.age} ans`, l.city, l.job, l.notes].filter(Boolean).join(" · ")}</span>
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </div>
    </LayoutGroup>
  )
}

function Column({ stage, count, over, onAdd, children }: { stage: StageInfo; count: number; over: boolean; onAdd: () => void; children: React.ReactNode }) {
  return (
    <section className="col" data-drop={stage.id} data-over={over} data-color={stage.color}>
      <header className="col-head">
        <motion.b key={count} className="tnum" initial={{ y: -8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 520, damping: 30 }}>
          {count}
        </motion.b>
        <span className="col-label">
          <span className="lead-dot" data-color={stage.color} />
          {stage.label}
        </span>
        <button type="button" className="btn btn--ghost btn--icon" aria-label={`Ajouter dans « ${stage.label} »`} title="Ajouter ici" onClick={onAdd}>
          <PlusIcon size={14} />
        </button>
      </header>
      <div className="col-cards">{children}</div>
    </section>
  )
}

interface CardProps {
  lead: Lead
  fresh: boolean
  lifted: boolean
  drag: { onStart: () => void; onMove: (i: PanInfo) => void; onEnd: (i: PanInfo) => void }
  onOpen: () => void
  onMenu: (e: React.MouseEvent) => void
  onNext?: () => void
  onPhoto: (image: Blob) => void
}

function Card({ lead, fresh, lifted, drag, onOpen, onMenu, onNext, onPhoto }: CardProps) {
  const stage = stageInfo(lead.stage)
  const xp = experienceInfo(lead.experience)
  const wait = waiting(lead)
  const about = [lead.city, lead.job].filter(Boolean).join(" · ")
  // Un glisser se termine par un clic : il ne doit pas ouvrir la fiche
  const moved = useRef(false)
  // Une image déposée sur la carte devient sa photo
  const [dropping, setDropping] = useState(false)

  return (
    <motion.article
      layout="position"
      layoutId={lead.id}
      className="card"
      tabIndex={0}
      aria-label={`${lead.name}, ${stage.label}`}
      data-fresh={fresh}
      data-lifted={lifted}
      data-dropping={dropping}
      onDragOver={(e) => hasFiles(e.dataTransfer) && setDropping(true)}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDropping(false)}
      onDrop={(e) => {
        setDropping(false)
        const image = imageIn(e.dataTransfer)
        if (image) onPhoto(image)
      }}
      transition={CARD_SPRING}
      drag
      dragSnapToOrigin
      dragMomentum={false}
      dragElastic={1}
      whileDrag={{ scale: 1.03, zIndex: 20 }}
      onDragStart={() => {
        moved.current = true
        drag.onStart()
      }}
      onDrag={(_, info) => drag.onMove(info)}
      onDragEnd={(_, info) => {
        drag.onEnd(info)
        window.setTimeout(() => (moved.current = false))
      }}
      onClick={() => !moved.current && onOpen()}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen()}
      onContextMenu={onMenu}
    >
      <div className="card-top">
        <Face lead={lead} />
        <div className="card-id">
          <strong>
            <span>{lead.name}</span>
            {lead.age && <small className="tnum">{lead.age} ans</small>}
            {lead.starred && <StarIcon className="card-star" size={13} weight="fill" aria-label="Fort potentiel" />}
          </strong>
          {about && <span className="card-about">{about}</span>}
        </div>
      </div>
      {(xp || lead.insta || lead.stage === "ready") && (
        <div className="card-tags">
          {lead.insta ? (
            <Tag color="pink">@{lead.insta}</Tag>
          ) : (
            lead.stage === "ready" && (
              <span className="card-missing">
                <WarningCircleIcon size={13} /> Insta à demander
              </span>
            )
          )}
          {xp && <Tag color={xp.color}>{xp.tag}</Tag>}
        </div>
      )}
      {lead.notes.trim() && <p className="card-notes">{lead.notes}</p>}
      <footer className="card-foot">
        {lead.owner && <Avatar name={memberName(lead.owner)} size={18} />}
        <span className="card-when tnum" data-late={wait.late}>
          {wait.text}
        </span>
        {onNext && stage.next && (
          <button
            type="button"
            className="card-next"
            data-main={lead.stage === "ready"}
            onPointerDownCapture={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onNext()
            }}
          >
            {stage.next.label}
            <ArrowRightIcon size={12} weight="bold" />
          </button>
        )}
      </footer>
    </motion.article>
  )
}
