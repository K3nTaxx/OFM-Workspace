import {
  ChatsCircleIcon,
  CopyIcon,
  DotsThreeIcon,
  MagnifyingGlassIcon,
  NotePencilIcon,
  PencilSimpleIcon,
  PushPinIcon,
  PushPinSlashIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { differenceInCalendarDays, format } from "date-fns"
import { fr } from "date-fns/locale"
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "framer-motion"
import { useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { ActivitySpinner, TypeText } from "../components/Activity"
import { answerText } from "../lib/assistant"
import type { Conversation } from "../lib/conversations"
import { useLayer } from "../ui/layers"
import { useUI, type MenuEntry } from "../ui/UIProvider"

/**
 * Historique des conversations de l'assistant, façon ChatGPT. Sur ordinateur : panneau qui s'ouvre à gauche de la
 * conversation ; sur téléphone : tiroir qui glisse depuis la gauche (se ferme en le poussant ou en touchant à côté).
 */
export interface HistoryProps {
  open: boolean
  mobile: boolean
  conversations: Conversation[]
  currentId: string | null
  busyIds: Set<string>
  /** Conversation dont le titre est en cours de modification. */
  renamingId: string | null
  setRenamingId: (id: string | null) => void
  onOpen: (id: string) => void
  onNew: () => void
  onClose: () => void
  menuFor: (c: Conversation) => MenuEntry[]
  onRename: (id: string, title: string) => void
}

export const HISTORY_SPRING = { type: "spring", stiffness: 430, damping: 42, mass: 0.9 } as const
const PANEL_W = 268

export function AssistantHistory(props: HistoryProps) {
  return props.mobile ? <HistoryDrawer {...props} /> : <HistoryPanel {...props} />
}

/** Menu d'une conversation (renommer, épingler, copier, supprimer). */
export function conversationMenu(
  c: Conversation,
  actions: { rename: () => void; togglePin: () => void; copy: () => void; remove: () => void },
): MenuEntry[] {
  return [
    { label: "Renommer", icon: <PencilSimpleIcon size={15} />, onSelect: actions.rename },
    {
      label: c.pinned ? "Désépingler" : "Épingler en haut",
      icon: c.pinned ? <PushPinSlashIcon size={15} /> : <PushPinIcon size={15} />,
      onSelect: actions.togglePin,
    },
    { label: "Copier la conversation", icon: <CopyIcon size={15} />, onSelect: actions.copy },
    { separator: true },
    { label: "Supprimer…", icon: <TrashIcon size={15} />, danger: true, onSelect: actions.remove },
  ]
}

/* ---------------- Ordinateur : panneau à gauche ---------------- */

function HistoryPanel(props: HistoryProps) {
  return (
    <AnimatePresence initial={false}>
      {props.open && (
        <motion.aside
          key="hist"
          className="hist"
          aria-label="Historique des conversations"
          initial={{ width: 0 }}
          animate={{ width: PANEL_W }}
          exit={{ width: 0 }}
          transition={HISTORY_SPRING}
        >
          <motion.div
            className="hist-inner"
            style={{ width: PANEL_W }}
            initial={{ x: -18, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -18, opacity: 0 }}
            transition={HISTORY_SPRING}
          >
            <HistoryBody {...props} />
          </motion.div>
        </motion.aside>
      )}
    </AnimatePresence>
  )
}

/* ---------------- Téléphone : tiroir depuis la gauche ---------------- */

function HistoryDrawer(props: HistoryProps) {
  const width = Math.round(Math.min(window.innerWidth * 0.86, 340))
  const x = useMotionValue(-width)
  // Le voile suit le tiroir, y compris quand on le pousse du doigt
  const dim = useTransform(x, [-width, 0], [0, 1])
  useLayer(props.open, props.onClose)

  return createPortal(
    <AnimatePresence>
      {props.open && (
        <motion.div key="drawer" className="hist-layer">
          <motion.div className="hist-backdrop" style={{ opacity: dim }} onClick={props.onClose} />
          <motion.aside
            className="hist hist--drawer"
            aria-label="Historique des conversations"
            style={{ x, width }}
            initial={{ x: -width }}
            animate={{ x: 0 }}
            exit={{ x: -width }}
            transition={HISTORY_SPRING}
            drag="x"
            dragDirectionLock
            dragConstraints={{ left: -width, right: 0 }}
            dragElastic={{ left: 0.04, right: 0 }}
            dragMomentum={false}
            onDragEnd={(_, info) => {
              if (info.offset.x < -width * 0.28 || info.velocity.x < -450) props.onClose()
              else animate(x, 0, HISTORY_SPRING)
            }}
          >
            <HistoryBody {...props} />
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/* ---------------- Contenu commun : recherche et liste par date ---------------- */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")

/** Groupes façon ChatGPT : épinglées, aujourd'hui, hier, 7 et 30 derniers jours, puis par mois. */
function groupByDate(list: Conversation[]) {
  const groups: { key: string; label: string; items: Conversation[] }[] = []
  const add = (key: string, label: string, c: Conversation) => {
    let g = groups.find((x) => x.key === key)
    if (!g) groups.push((g = { key, label, items: [] }))
    g.items.push(c)
  }
  const now = new Date()
  for (const c of list) {
    if (c.pinned) {
      add("pinned", "Épinglées", c)
      continue
    }
    const d = new Date(c.updatedAt)
    const days = differenceInCalendarDays(now, d)
    if (days <= 0) add("today", "Aujourd'hui", c)
    else if (days === 1) add("yesterday", "Hier", c)
    else if (days < 7) add("week", "7 derniers jours", c)
    else if (days < 30) add("month", "30 derniers jours", c)
    else {
      const label = format(d, "LLLL yyyy", { locale: fr })
      add(label, label.charAt(0).toUpperCase() + label.slice(1), c)
    }
  }
  return groups.sort((a, b) => Number(b.key === "pinned") - Number(a.key === "pinned"))
}

function HistoryBody(props: HistoryProps) {
  const { conversations, mobile, onNew } = props
  const [q, setQ] = useState("")

  const groups = useMemo(() => {
    const nq = norm(q.trim())
    const list = nq
      ? conversations.filter((c) => norm(`${c.title} ${c.exchanges.map((e) => `${e.question} ${answerText(e)}`).join(" ")}`).includes(nq))
      : conversations
    return groupByDate(list)
  }, [conversations, q])

  return (
    <>
      <div className="hist-head">
        {mobile && <h2 className="hist-heading">Historique</h2>}
        <div className="hist-tools">
          <label className="search hist-search">
            <MagnifyingGlassIcon size={mobile ? 16 : 14} />
            <input className="input" placeholder="Rechercher" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
          </label>
          <button type="button" className="btn btn--ghost btn--icon hist-new" aria-label="Nouvelle conversation" title="Nouvelle conversation" onClick={onNew}>
            <NotePencilIcon size={mobile ? 22 : 16} />
          </button>
        </div>
      </div>

      <div className="hist-scroll">
        {groups.length === 0 ? (
          <div className="hist-empty">
            <ChatsCircleIcon size={30} weight="thin" />
            <strong>{q ? "Aucune conversation trouvée" : "Aucune conversation"}</strong>
            {!q && <span>Tes questions à l'assistant s'afficheront ici.</span>}
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.key} className="hist-group">
              <h3 className="hist-group-title">{g.label}</h3>
              {g.items.map((c) => (
                <HistoryItem key={c.id} c={c} {...props} />
              ))}
            </section>
          ))
        )}
      </div>
    </>
  )
}

/** Appui long (téléphone) : ouvre le menu de la conversation, sans l'ouvrir elle. */
function useLongPress(onLongPress: (x: number, y: number) => void) {
  const timer = useRef(0)
  const fired = useRef(false)
  const start = useRef({ x: 0, y: 0 })
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType !== "touch") return
      fired.current = false
      start.current = { x: e.clientX, y: e.clientY }
      const { clientX, clientY } = e
      timer.current = window.setTimeout(() => {
        fired.current = true
        navigator.vibrate?.(8)
        onLongPress(clientX, clientY)
      }, 460)
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 8) window.clearTimeout(timer.current)
    },
    onPointerUp: () => window.clearTimeout(timer.current),
    onPointerCancel: () => window.clearTimeout(timer.current),
    onClickCapture: (e: React.MouseEvent) => {
      if (!fired.current) return
      e.preventDefault()
      e.stopPropagation()
      fired.current = false
    },
  }
}

function HistoryItem({ c, currentId, busyIds, mobile, renamingId, setRenamingId, onOpen, menuFor, onRename }: HistoryProps & { c: Conversation }) {
  const { openMenu } = useUI()
  const press = useLongPress((x, y) => openMenu({ x, y }, menuFor(c)))
  const active = c.id === currentId
  const renaming = renamingId === c.id

  const save = (value: string) => {
    const title = value.replace(/\s+/g, " ").trim()
    setRenamingId(null)
    if (title && title !== c.title) onRename(c.id, title.slice(0, 80))
  }

  return (
    <motion.div layout="position" transition={{ layout: HISTORY_SPRING }} className="hist-row" data-active={active || undefined}>
      {renaming ? (
        <input
          className="hist-rename"
          defaultValue={c.title}
          aria-label="Nom de la conversation"
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => save(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault()
              save(e.currentTarget.value)
            } else if (e.key === "Escape") {
              e.preventDefault()
              setRenamingId(null)
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="hist-item"
          onClick={() => onOpen(c.id)}
          onContextMenu={(e) => {
            e.preventDefault()
            openMenu(e, menuFor(c))
          }}
          {...press}
        >
          <span className="hist-title">
            <TypeText text={c.title} />
          </span>
          {busyIds.has(c.id) && <ActivitySpinner size={13} className="hist-busy" />}
        </button>
      )}
      {!mobile && !renaming && (
        <button
          type="button"
          className="hist-more"
          aria-label="Options de la conversation"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            openMenu({ x: r.left, y: r.bottom + 4 }, menuFor(c))
          }}
        >
          <DotsThreeIcon size={16} weight="bold" />
        </button>
      )}
    </motion.div>
  )
}
