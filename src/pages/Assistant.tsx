import {
  ArrowCounterClockwiseIcon,
  ArrowUpIcon,
  CaretRightIcon,
  ChatsCircleIcon,
  CircleNotchIcon,
  FileIcon,
  FilePdfIcon,
  FileTextIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  NotePencilIcon,
  PlayCircleIcon,
  StopIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"
import { AnimatePresence, motion } from "framer-motion"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import { useNavigate, useSearchParams } from "react-router-dom"
import remarkGfm from "remark-gfm"
import { useAuth } from "../auth/AuthProvider"
import { Toolbar } from "../components/Chrome"
import { useWorkspace } from "../data/workspace"
import { applyEvent, ask, AssistantError, type Citation, type Exchange } from "../lib/assistant"
import { plural } from "../lib/format"
import { useIsMobile } from "../ui/useIsMobile"
import { useKeyboardInset } from "../ui/useKeyboardInset"
import { useUI } from "../ui/UIProvider"

// Espace insécable avant « ? » : le point d'interrogation ne passe jamais seul à la ligne
const EXAMPLES = [
  "On peut être connectés sur le même compte Tinder en même temps\u00a0?",
  "Combien de swipes par jour sur Tinder\u00a0?",
  "Comment roder un nouveau compte Instagram\u00a0?",
  "Qu'est-ce qu'il nous reste à faire après les derniers appels\u00a0?",
]

const POP = { type: "spring", stiffness: 520, damping: 34 } as const

/* ---------------- Conversation gardée sur l'appareil ---------------- */

const storageKey = (userId: string | undefined) => `ofm.assistant.v1:${userId ?? "demo"}`

function loadExchanges(key: string): Exchange[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "[]") as Exchange[]
    return Array.isArray(list) ? list.filter((e) => e.done) : []
  } catch {
    return []
  }
}

/* ---------------- Sources : d'où vient chaque passage ---------------- */

interface SourceGroup {
  source: string
  title: string
  cites: Citation[]
}

/** Réponse en Markdown, avec un renvoi numéroté [n](#cite-i) après chaque morceau appuyé par une source. */
function compose(ex: Exchange) {
  const groups: SourceGroup[] = []
  const flat: Citation[] = []
  let md = ""
  for (const block of ex.blocks) {
    let text = block.text
    if (block.cites.length) {
      const seen: number[] = []
      const marks: string[] = []
      for (const c of block.cites) {
        let g = groups.findIndex((x) => x.source === c.source)
        if (g < 0) g = groups.push({ source: c.source, title: c.title, cites: [] }) - 1
        if (!groups[g].cites.some((x) => x.text === c.text)) groups[g].cites.push(c)
        if (seen.includes(g)) continue
        seen.push(g)
        flat.push(c)
        marks.push(`[${g + 1}](#cite-${flat.length - 1})`)
      }
      const tail = text.match(/\s*$/)?.[0] ?? ""
      text = `${text.slice(0, text.length - tail.length)} ${marks.join(" ")}${tail}`
    }
    md += text
  }
  return { md: md.trim(), groups, flat }
}

const cleanTitle = (title: string) => title.replace(/^APPEL #\d+\s*/i, "").trim()

/** Nom, précision et icône d'une source, d'après ce qu'elle est dans le logiciel (titre du modèle en secours). */
function useDescribe() {
  const { calls, documents, notes, categories } = useWorkspace()
  return (source: string, fallback: string): { label: string; meta: string; icon: ReactNode } => {
    const url = new URL(source, window.location.origin)
    const callId = url.pathname.match(/^\/appels\/([^/]+)$/)?.[1]
    if (callId) {
      const call = calls.find((c) => c.id === callId)
      const tab = url.searchParams.get("onglet")
      const label = call ? `Appel #${call.number}${cleanTitle(call.title) ? ` · ${cleanTitle(call.title)}` : ""}` : fallback.split(" — ")[0]
      if (tab === "transcription") return { label, meta: "Transcription", icon: <FileTextIcon size={16} /> }
      if (tab === "actions") return { label, meta: "Actions à faire", icon: <ListChecksIcon size={16} /> }
      return { label, meta: "Résumé", icon: <PlayCircleIcon size={16} /> }
    }
    const docId = url.pathname === "/bibliotheque" ? url.searchParams.get("doc") : null
    if (docId) {
      const doc = documents.find((d) => d.id === docId)
      const page = url.searchParams.get("page")
      const category = categories.find((c) => c.id === doc?.categoryId)?.name
      const meta = [doc?.kind === "pdf" ? "PDF" : category ?? "Bibliothèque", page ? `page ${page}` : null].filter(Boolean).join(" · ")
      return { label: doc?.title ?? fallback.split(" — ")[0], meta, icon: doc?.kind === "pdf" ? <FilePdfIcon size={16} /> : <FileIcon size={16} /> }
    }
    const noteId = url.pathname === "/notes" ? url.searchParams.get("note") : null
    if (noteId) {
      const note = notes.find((n) => n.id === noteId)
      return { label: note?.title.trim() || "Note", meta: "Note perso", icon: <NotePencilIcon size={16} /> }
    }
    return { label: fallback, meta: "", icon: <FileIcon size={16} /> }
  }
}

/** Ouvre une source au bon endroit : passage surligné dans l'appel ou la note, bonne page du PDF. */
function useOpenCitation() {
  const navigate = useNavigate()
  const { setPreviewDocId } = useUI()
  return (c: Citation) => {
    const url = new URL(c.source, window.location.origin)
    const docId = url.pathname === "/bibliotheque" ? url.searchParams.get("doc") : null
    if (docId) return setPreviewDocId(docId, Number(url.searchParams.get("page")) || null)
    url.searchParams.set("passage", c.text.slice(0, 200))
    navigate(`${url.pathname}${url.search}`)
  }
}

/** Passage cité, lisible : sans l'heure ni « Speaker 2 : » du début des répliques. */
const quote = (text: string) =>
  text
    .replace(/\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/g, "")
    .replace(/^(Speaker \d+)\s*:\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()

/* ---------------- Page ---------------- */

export function Assistant() {
  const { session } = useAuth()
  const { calls, documents } = useWorkspace()
  const mobile = useIsMobile()
  const [params, setParams] = useSearchParams()
  const key = storageKey(session?.userId)
  const [exchanges, setExchanges] = useState<Exchange[]>(() => loadExchanges(key))
  const [draft, setDraft] = useState("")
  const [focused, setFocused] = useState(false)
  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const composerRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const busy = exchanges.some((e) => !e.done)
  const keyboard = useKeyboardInset(mobile && focused)

  // Conversation gardée sur l'appareil (les 30 derniers échanges terminés)
  useEffect(() => {
    if (!busy) localStorage.setItem(key, JSON.stringify(exchanges.slice(-30)))
  }, [exchanges, busy, key])

  // En quittant la page, la réponse en cours s'arrête
  useEffect(() => () => abortRef.current?.abort(), [])

  // Hauteur de la zone de saisie : le bas de la conversation reste visible au-dessus
  useLayoutEffect(() => {
    const el = composerRef.current
    if (!el) return
    const ro = new ResizeObserver(() => scrollRef.current?.style.setProperty("--asst-composer-h", `${el.offsetHeight}px`))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // On arrive en bas de la conversation (après le retour à la position mémorisée de la vue)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const el = scrollRef.current
      if (el && exchanges.length) el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Pendant la réponse, on suit le texte tant que l'on n'est pas remonté lire plus haut
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [exchanges, keyboard])

  const send = async (text: string) => {
    const question = text.trim()
    if (!question || busy) return
    setDraft("")
    const ex: Exchange = {
      id: crypto.randomUUID(),
      question,
      blocks: [],
      status: "Lecture des appels et de la bibliothèque",
      error: null,
      errorCode: null,
      done: false,
      at: new Date().toISOString(),
    }
    const history = exchanges
    stick.current = true
    setExchanges((list) => [...list, ex])

    const ctrl = new AbortController()
    abortRef.current = ctrl
    let current = ex
    let frame = 0
    const flush = () => {
      frame = 0
      setExchanges((list) => list.map((e) => (e.id === ex.id ? current : e)))
    }
    try {
      await ask(
        history,
        question,
        (ev) => {
          current = applyEvent(current, ev)
          if (!frame) frame = requestAnimationFrame(flush)
        },
        ctrl.signal,
      )
      if (!current.done) current = { ...current, done: true, status: null }
    } catch (e) {
      current = ctrl.signal.aborted
        ? { ...current, done: true, status: null }
        : {
            ...current,
            done: true,
            status: null,
            error: e instanceof AssistantError ? e.message : "L'assistant n'a pas pu répondre. Réessaie.",
            errorCode: e instanceof AssistantError ? e.code : null,
          }
    }
    cancelAnimationFrame(frame)
    // Arrêtée avant le moindre mot : la question repart dans le champ, comme si de rien n'était
    if (ctrl.signal.aborted && !current.blocks.some((b) => b.text.trim())) {
      setExchanges((list) => list.filter((e) => e.id !== ex.id))
      setDraft(question)
    } else flush()
    if (abortRef.current === ctrl) abortRef.current = null
  }

  const retry = (ex: Exchange) => {
    setExchanges((list) => list.filter((e) => e.id !== ex.id))
    // Le retrait doit être pris en compte avant de reposer la question
    requestAnimationFrame(() => send(ex.question))
  }

  const reset = () => {
    abortRef.current?.abort()
    setExchanges([])
    setDraft("")
    inputRef.current?.focus()
  }

  // Question posée depuis la recherche (?q=…) : envoyée une seule fois, même si la page est montée deux fois de suite
  useEffect(() => {
    const q = params.get("q")
    if (!q) return
    const t = window.setTimeout(() => {
      setParams({}, { replace: true })
      send(q)
    }, 0)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Champ qui grandit avec le texte (jusqu'à quelques lignes)
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, mobile ? 120 : 168)}px`
  }, [draft, mobile])

  const empty = exchanges.length === 0

  return (
    <>
      <Toolbar>
        <div className="toolbar-title">Assistant</div>
        <div className="toolbar-spacer" />
        <div className="toolbar-group">
          <button type="button" className="btn" onClick={reset} disabled={empty}>
            <ArrowCounterClockwiseIcon size={15} />
            Nouvelle conversation
          </button>
        </div>
      </Toolbar>

      <div className="asst" data-keyboard={keyboard > 0 || undefined} style={{ "--kb": `${keyboard}px` } as React.CSSProperties}>
        <div
          ref={scrollRef}
          className="page-scroll asst-scroll"
          onScroll={(e) => {
            const el = e.currentTarget
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
          }}
        >
          <div className="asst-thread">
            {empty ? (
              <Welcome calls={calls.length} documents={documents.length} onPick={send} />
            ) : (
              exchanges.map((ex) => <Turn key={ex.id} ex={ex} onRetry={() => retry(ex)} />)
            )}
          </div>
        </div>

        <div ref={composerRef} className="asst-composer">
          <div className="asst-input" data-focus={focused || undefined}>
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              placeholder={mobile ? "Pose ta question" : "Pose une question sur les appels, la bibliothèque ou tes notes"}
              enterKeyHint="send"
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  send(draft)
                } else if (e.key === "Escape" && busy) {
                  e.preventDefault()
                  abortRef.current?.abort()
                }
              }}
            />
            <AnimatePresence mode="popLayout" initial={false}>
              {busy ? (
                <motion.button
                  key="stop"
                  type="button"
                  className="asst-send"
                  data-stop
                  aria-label="Arrêter la réponse"
                  onClick={() => abortRef.current?.abort()}
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.6, opacity: 0 }}
                  transition={POP}
                >
                  <StopIcon size={mobile ? 14 : 12} weight="fill" />
                </motion.button>
              ) : (
                <motion.button
                  key="send"
                  type="button"
                  className="asst-send"
                  aria-label="Envoyer"
                  disabled={!draft.trim()}
                  // Sur téléphone, toucher le bouton ne doit pas fermer le clavier avant l'envoi
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => send(draft)}
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.6, opacity: 0 }}
                  transition={POP}
                >
                  <ArrowUpIcon size={mobile ? 17 : 15} weight="bold" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>
          <div className="asst-hint desktop-only">
            Entrée pour envoyer · Maj + Entrée pour aller à la ligne · les réponses citent leurs sources
          </div>
        </div>
      </div>
    </>
  )
}

/* ---------------- Accueil de la page ---------------- */

function Welcome({ calls, documents, onPick }: { calls: number; documents: number; onPick: (q: string) => void }) {
  return (
    <div className="asst-welcome">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={POP}>
        <ChatsCircleIcon className="asst-welcome-icon" size={40} weight="thin" />
        <h1>Pose ta question</h1>
        <p>
          L'assistant cherche dans les {plural(calls, "appel", "appels")}, les {plural(documents, "document", "documents")} de la bibliothèque et
          tes notes, puis te répond en donnant ses sources.
        </p>
      </motion.div>
      <div className="asst-examples">
        {EXAMPLES.map((q, i) => (
          <motion.button
            key={q}
            type="button"
            className="asst-example"
            onClick={() => onPick(q)}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...POP, delay: 0.05 + i * 0.04 }}
          >
            <MagnifyingGlassIcon size={15} />
            <span>{q}</span>
            <CaretRightIcon size={13} className="asst-example-go" />
          </motion.button>
        ))}
      </div>
    </div>
  )
}

/* ---------------- Une question et sa réponse ---------------- */

function Turn({ ex, onRetry }: { ex: Exchange; onRetry: () => void }) {
  const { md, groups, flat } = useMemo(() => compose(ex), [ex])
  const open = useOpenCitation()
  const describe = useDescribe()

  const components = useMemo<Components>(
    () => ({
      a: ({ href, children }) => {
        const m = href?.match(/^#cite-(\d+)$/)
        if (m) {
          const c = flat[Number(m[1])]
          return (
            <button type="button" className="cite tnum" title={c ? describe(c.source, c.title).label : undefined} onClick={() => c && open(c)}>
              {children}
            </button>
          )
        }
        return (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        )
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [flat],
  )

  return (
    <section className="asst-turn">
      <div className="asst-q">
        <motion.div className="asst-q-bubble selectable" initial={{ opacity: 0, y: 14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={POP}>
          {ex.question}
        </motion.div>
      </div>

      <div className="asst-a">
        <AnimatePresence initial={false}>
          {ex.status && !md && (
            <motion.div
              key="status"
              className="asst-status"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { delay: 0.12, duration: 0.2 } }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
            >
              <CircleNotchIcon size={14} className="asst-spin" />
              <AnimatePresence mode="wait" initial={false}>
                <motion.span key={ex.status} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.14 }}>
                  {ex.status}
                </motion.span>
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>

        {md && (
          <motion.div className="asst-md prose selectable" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
              {md}
            </ReactMarkdown>
          </motion.div>
        )}

        {ex.error && (
          <motion.div className="asst-error" data-code={ex.errorCode ?? undefined} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={POP}>
            <WarningCircleIcon size={16} weight="fill" />
            <span>{ex.error}</span>
            {ex.errorCode !== "no-key" && ex.errorCode !== "offline" && (
              <button type="button" className="btn btn--sm" onClick={onRetry}>
                Réessayer
              </button>
            )}
          </motion.div>
        )}

        {ex.done && groups.length > 0 && (
          <motion.div className="asst-sources" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={POP}>
            <div className="asst-sources-title">Sources</div>
            <div className="asst-source-list">
              {groups.map((g, i) => {
                const d = describe(g.source, g.title)
                return (
                  <motion.button
                    key={g.source}
                    type="button"
                    className="asst-source"
                    onClick={() => open(g.cites[0])}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ ...POP, delay: Math.min(i, 6) * 0.04 }}
                  >
                    <span className="asst-source-num tnum">{i + 1}</span>
                    <span className="asst-source-icon">{d.icon}</span>
                    <span className="asst-source-body">
                      <span className="asst-source-head">
                        <span className="asst-source-label">{d.label}</span>
                        {d.meta && <span className="asst-source-meta">{d.meta}</span>}
                      </span>
                      <span className="asst-source-quote">{quote(g.cites[0].text)}</span>
                    </span>
                    <CaretRightIcon size={13} className="asst-source-go" />
                  </motion.button>
                )
              })}
            </div>
          </motion.div>
        )}
      </div>
    </section>
  )
}
