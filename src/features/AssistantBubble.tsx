import { ArrowRightIcon, ArrowUpIcon, ChatsCircleIcon, ClockCounterClockwiseIcon } from "@phosphor-icons/react"
import { AnimatePresence, motion } from "framer-motion"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { useAuth } from "../auth/AuthProvider"
import { recentConversations, type Conversation } from "../lib/conversations"
import { ago, modKey } from "../lib/format"
import { anyLayerOpen, useLayer } from "../ui/layers"

/**
 * Bulle de l'assistant, au milieu de la barre du haut sur toutes les pages (PC). Elle s'ouvre en champ de question
 * avec les dernières conversations ; Entrée pose la question dans l'assistant. Raccourci : Ctrl / ⌘ J.
 */
const SPRING = { type: "spring", stiffness: 520, damping: 42, mass: 0.85 } as const
const FULL_W = 220
const ICON_W = 32
const CLOSED_H = 30

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")

/**
 * Place de la bulle dans la barre du haut de la page affichée : au milieu si c'est libre, sinon glissée dans l'espace
 * vide entre le titre et les boutons ; elle se réduit à son icône, puis s'efface, plutôt que de passer sur un bouton.
 */
type Slot = { mode: "full" | "icon" | "hidden"; offset: number }

function useSlot(anchor: RefObject<HTMLDivElement | null>) {
  const [slot, setSlot] = useState<Slot>({ mode: "full", offset: 0 })
  useLayoutEffect(() => {
    const el = anchor.current
    const main = el?.parentElement
    const stack = main?.querySelector<HTMLElement>(".page-stack")
    if (!el || !main || !stack) return
    let frame = 0
    let watched: HTMLElement | null = null
    let watchedCount = -1
    // Le contenu de la barre change (texte, boutons) ou un de ses blocs change de taille (sans changer le DOM)
    const bar = new MutationObserver(() => schedule())
    const items = new ResizeObserver(() => schedule())

    const measure = () => {
      const toolbar = stack.querySelector<HTMLElement>(".page .toolbar")
      if (toolbar !== watched || (toolbar && toolbar.children.length !== watchedCount)) {
        bar.disconnect()
        items.disconnect()
        watched = toolbar
        watchedCount = toolbar?.children.length ?? -1
        if (toolbar) {
          bar.observe(toolbar, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "style"] })
          for (const child of toolbar.children) items.observe(child)
        }
      }
      const box = el.getBoundingClientRect()
      const center = box.left + box.width / 2
      // Espace vide : celui de l'espaceur de la barre, sinon entre ce qui est à gauche et à droite du milieu
      let left = box.left + 16
      let right = box.right - 16
      const spacer = toolbar?.querySelector<HTMLElement>(":scope > .toolbar-spacer")
      if (spacer && spacer.getBoundingClientRect().width > 0) {
        const r = spacer.getBoundingClientRect()
        left = r.left
        right = r.right
      } else {
        for (const child of toolbar?.children ?? []) {
          if (child.classList.contains("toolbar-progress")) continue
          const r = child.getBoundingClientRect()
          if (!r.width) continue
          if (r.right <= center) left = Math.max(left, r.right + 10)
          else if (r.left >= center) right = Math.min(right, r.left - 10)
          else right = left
        }
      }
      const room = right - left - 16
      const mode = room >= FULL_W ? "full" : room >= ICON_W ? "icon" : "hidden"
      const half = (mode === "icon" ? ICON_W : FULL_W) / 2
      const offset = mode === "hidden" ? 0 : Math.round(Math.min(Math.max(center, left + 8 + half), right - 8 - half) - center)
      setSlot((s) => (s.mode === mode && s.offset === offset ? s : { mode, offset }))
    }
    const schedule = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    }

    measure()
    const pages = new MutationObserver(schedule)
    pages.observe(stack, { childList: true })
    const size = new ResizeObserver(schedule)
    size.observe(main)
    return () => {
      cancelAnimationFrame(frame)
      bar.disconnect()
      items.disconnect()
      pages.disconnect()
      size.disconnect()
    }
  }, [anchor])
  return slot
}

interface Row {
  key: string
  label: string
  hint?: string
  icon: React.ReactNode
  run: () => void
  kind?: "ask" | "open"
}

export function AssistantBubble() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { session } = useAuth()
  const anchor = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const slot = useSlot(anchor)
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [index, setIndex] = useState(0)
  const [recent, setRecent] = useState<Conversation[]>([])
  const [width, setWidth] = useState(600)

  const mode = slot.mode
  const active = pathname === "/assistant"

  const close = () => {
    setOpen(false)
    setText("")
  }
  useLayer(open, close)

  const show = () => {
    setRecent(recentConversations(session?.userId))
    setIndex(0)
    setWidth(Math.min(600, (anchor.current?.getBoundingClientRect().width ?? 700) - 48))
    setOpen(true)
  }

  // Ctrl / ⌘ J ouvre ou ferme la bulle (pas par-dessus une feuille ou un aperçu)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "j") return
      if (window.matchMedia("(max-width: 900px)").matches) return
      if (!open && anyLayerOpen()) return
      e.preventDefault()
      if (open) close()
      else show()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  // Un clic ailleurs referme la bulle (et fait quand même ce qu'il devait faire)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node)) close()
    }
    document.addEventListener("pointerdown", onDown, true)
    return () => document.removeEventListener("pointerdown", onDown, true)
  }, [open])

  const go = (to: string) => {
    close()
    navigate(to)
  }

  const rows = useMemo<Row[]>(() => {
    const q = text.trim()
    const conversations = (q ? recent.filter((c) => fold(c.title).includes(fold(q))) : recent).slice(0, q ? 4 : 5)
    const list: Row[] = conversations.map((c) => ({
      key: c.id,
      label: c.title,
      hint: ago(c.updatedAt),
      icon: <ClockCounterClockwiseIcon size={15} />,
      run: () => go(`/assistant?c=${c.id}`),
    }))
    if (q)
      list.unshift({
        key: "ask",
        label: q,
        hint: "Entrée",
        icon: <ArrowUpIcon size={14} weight="bold" />,
        run: () => go(`/assistant?q=${encodeURIComponent(q)}`),
        kind: "ask",
      })
    else
      list.push({
        key: "open",
        label: "Ouvrir l'assistant",
        icon: <ArrowRightIcon size={15} />,
        run: () => go("/assistant"),
        kind: "open",
      })
    return list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, recent])

  const current = Math.min(index, rows.length - 1)

  return (
    <div ref={anchor} className="ai-bubble-anchor" data-mode={open ? "open" : mode}>
      <motion.div className="ai-bubble-slot" initial={false} animate={{ x: open ? 0 : slot.offset }} transition={SPRING}>
        <motion.div
          ref={panel}
          className="ai-bubble"
          data-open={open}
          data-active={active}
          initial={false}
          animate={{
            width: open ? width : mode === "icon" ? ICON_W : FULL_W,
            height: open ? "auto" : CLOSED_H,
            borderRadius: open ? 14 : CLOSED_H / 2,
          }}
          transition={SPRING}
        >
          <AnimatePresence initial={false}>
            {open ? (
              <motion.div
                key="open"
                className="ai-pop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.16, delay: 0.05 } }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}
              >
                <form
                  className="ai-pop-field"
                  onSubmit={(e) => {
                    e.preventDefault()
                    rows[current]?.run()
                  }}
                >
                  <ChatsCircleIcon size={18} weight="fill" className="ai-pop-mark" />
                  <input
                    autoFocus
                    value={text}
                    placeholder="Pose ta question à l'assistant"
                    aria-label="Question pour l'assistant"
                    onChange={(e) => {
                      setText(e.target.value)
                      setIndex(0)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                        e.preventDefault()
                        const step = e.key === "ArrowDown" ? 1 : -1
                        setIndex((current + step + rows.length) % rows.length)
                      }
                    }}
                  />
                  <button type="submit" className="ai-pop-send" disabled={!text.trim()} aria-label="Poser la question">
                    <ArrowUpIcon size={14} weight="bold" />
                  </button>
                </form>
                <div className="ai-pop-list" role="listbox" aria-label="Conversations">
                  {!text.trim() && recent.length > 0 && <div className="ai-pop-heading">Conversations récentes</div>}
                  {rows.map((r, i) => (
                    <button
                      key={r.key}
                      type="button"
                      role="option"
                      aria-selected={i === current}
                      className="ai-pop-row"
                      data-kind={r.kind}
                      data-active={i === current}
                      onPointerMove={() => i !== current && setIndex(i)}
                      onClick={r.run}
                    >
                      <span className="ai-pop-row-icon">{r.icon}</span>
                      <span className="ai-pop-row-label">
                        {r.kind === "ask" ? (
                          <>
                            Demander <q>{r.label}</q>
                          </>
                        ) : (
                          r.label
                        )}
                      </span>
                      {r.hint && <span className="ai-pop-row-hint">{r.hint}</span>}
                    </button>
                  ))}
                </div>
              </motion.div>
            ) : (
              <motion.button
                key="closed"
                type="button"
                className="ai-face"
                aria-label="Demander à l'assistant"
                title={mode === "icon" ? `Demander à l'assistant (${modKey} J)` : undefined}
                onClick={show}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.18, delay: 0.08 } }}
                exit={{ opacity: 0, transition: { duration: 0.06 } }}
              >
                <ChatsCircleIcon size={16} weight={active ? "fill" : "regular"} className="ai-face-mark" />
                <span className="ai-face-label">Demander à l'assistant</span>
                <span className="ai-face-kbd">{modKey} J</span>
              </motion.button>
            )}
          </AnimatePresence>
        </motion.div>
      </motion.div>
    </div>
  )
}
