import {
  ArrowUpIcon,
  CalendarBlankIcon,
  CaretRightIcon,
  ChatsCircleIcon,
  ClockCounterClockwiseIcon,
  DotsThreeIcon,
  FileIcon,
  FilePdfIcon,
  FileTextIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  NotePencilIcon,
  PlayCircleIcon,
  SidebarSimpleIcon,
  StopIcon,
  UserCircleCheckIcon,
  UsersIcon,
  WalletIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"
import { AnimatePresence, motion } from "framer-motion"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import { useNavigate, useSearchParams } from "react-router-dom"
import remarkGfm from "remark-gfm"
import { useAuth } from "../auth/AuthProvider"
import { ActivitySpinner, TypeText, TypingDots } from "../components/Activity"
import { Toolbar } from "../components/Chrome"
import { useWorkspace } from "../data/workspace"
import { AssistantHistory, conversationMenu } from "../features/AssistantHistory"
import { answerText, applyEvent, ask, AssistantError, suggestTitle, type Citation, type Exchange, type StreamEvent } from "../lib/assistant"
import { autoTitle, useConversations, type Conversation } from "../lib/conversations"
import { ago } from "../lib/format"
import { stageInfo } from "../lib/leads"
import { useRemembered } from "../ui/remember"
import { useIsMobile } from "../ui/useIsMobile"
import { useKeyboardInset } from "../ui/useKeyboardInset"
import { useModels } from "../models/ModelsProvider"
import { useUI } from "../ui/UIProvider"

// Espace insécable avant « ? » : le point d'interrogation ne passe jamais seul à la ligne
const EXAMPLES = [
  "Quelles filles il faut relancer\u00a0?",
  "On peut être connectés sur le même compte Tinder en même temps\u00a0?",
  "Qui doit combien à qui\u00a0?",
  "Comment roder un nouveau compte Instagram\u00a0?",
]

const POP = { type: "spring", stiffness: 520, damping: 34 } as const

/** Essais quand Google est saturé (la page redemande d'elle-même, sans rien perdre). */
const MAX_ATTEMPTS = 3

/** Pause interrompue tout de suite si l'on arrête la réponse. */
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = window.setTimeout(resolve, ms)
    signal.addEventListener("abort", () => (window.clearTimeout(t), resolve()), { once: true })
  })

/** La conversation en texte simple (pour la copier). */
const conversationText = (c: Conversation) =>
  [c.title, ...c.exchanges.flatMap((e) => [`Question : ${e.question}`, answerText(e) ? `Réponse : ${answerText(e)}` : ""])].filter(Boolean).join("\n\n")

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
  const { calls, documents, notes, categories, leads } = useWorkspace()
  const { models } = useModels().data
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
    if (url.pathname === "/profils") {
      const lead = leads.find((l) => l.id === url.searchParams.get("profil"))
      if (lead) return { label: lead.name, meta: `Profil outreach · ${stageInfo(lead.stage).label}`, icon: <UsersIcon size={16} /> }
      const name = fallback.match(/« (.+) »/)?.[1]
      return name ? { label: name, meta: "Profil outreach", icon: <UsersIcon size={16} /> } : { label: "Profils outreach", meta: "Liste complète", icon: <UsersIcon size={16} /> }
    }
    if (url.pathname === "/modeles") return { label: models.find((m) => m.id === url.searchParams.get("m"))?.name ?? "Modèles", meta: "Modèle", icon: <UserCircleCheckIcon size={16} /> }
    if (url.pathname === "/depenses") return { label: "Dépenses", meta: "Solde et historique", icon: <WalletIcon size={16} /> }
    if (url.pathname === "/appels") return { label: "Calendrier", meta: "Appels prévus et passés", icon: <CalendarBlankIcon size={16} /> }
    if (url.pathname === "/") return { label: "À faire", meta: "Actions pas encore cochées", icon: <ListChecksIcon size={16} /> }
    return { label: fallback, meta: "", icon: <FileIcon size={16} /> }
  }
}

/** Ouvre une source au bon endroit : passage surligné dans l'appel ou la note, bonne page du PDF, fiche du profil. */
function useOpenCitation() {
  const navigate = useNavigate()
  const { setPreviewDocId } = useUI()
  return (c: Citation) => {
    const url = new URL(c.source, window.location.origin)
    const docId = url.pathname === "/bibliotheque" ? url.searchParams.get("doc") : null
    if (docId) return setPreviewDocId(docId, Number(url.searchParams.get("page")) || null)
    if (/^\/(appels\/|notes$)/.test(url.pathname)) url.searchParams.set("passage", c.text.slice(0, 200))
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
  const { toast, confirm, openMenu } = useUI()
  const mobile = useIsMobile()
  const [params, setParams] = useSearchParams()
  const store = useConversations(session?.userId)
  const { conversations } = store
  const currentId = params.get("c")
  const current = conversations.find((c) => c.id === currentId) ?? null
  const exchanges = useMemo(() => current?.exchanges ?? [], [current])
  const [draft, setDraft] = useState("")
  const [focused, setFocused] = useState(false)
  // Historique : ouvert ou fermé sur ordinateur (gardé d'une visite à l'autre), toujours fermé en arrivant sur téléphone
  const [panelOpen, setPanelOpen] = useRemembered("assistant.historique", false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const historyOpen = mobile ? drawerOpen : panelOpen
  const setHistoryOpen = (open: boolean) => (mobile ? setDrawerOpen(open) : setPanelOpen(open))
  const [renamingId, setRenamingId] = useState<string | null>(null)
  // Une réponse en cours par conversation : on peut changer de conversation pendant qu'elle s'écrit
  const aborts = useRef(new Map<string, AbortController>())
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const composerRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const busy = exchanges.some((e) => !e.done)
  const busyIds = useMemo(() => new Set(conversations.filter((c) => c.exchanges.some((e) => !e.done)).map((c) => c.id)), [conversations])
  const keyboard = useKeyboardInset(mobile && focused)

  // Conversation inconnue (supprimée ailleurs) : on repart d'une nouvelle
  useEffect(() => {
    if (currentId && !current && store.synced) setParams({}, { replace: true })
  }, [currentId, current, store.synced, setParams])

  // En quittant la page, les réponses en cours s'arrêtent
  useEffect(() => {
    const map = aborts.current
    return () => map.forEach((ctrl) => ctrl.abort())
  }, [])

  // Hauteur de la zone de saisie : le bas de la conversation reste visible au-dessus
  useLayoutEffect(() => {
    const el = composerRef.current
    if (!el) return
    const ro = new ResizeObserver(() => scrollRef.current?.style.setProperty("--asst-composer-h", `${el.offsetHeight}px`))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // En ouvrant une conversation : directement en bas, sur la dernière réponse
  useLayoutEffect(() => {
    stick.current = true
    const el = scrollRef.current
    if (el) el.scrollTop = currentId ? el.scrollHeight : 0
  }, [currentId])

  // Pendant la réponse, on suit le texte tant que l'on n'est pas remonté lire plus haut
  const follow = useCallback(() => {
    const el = scrollRef.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [])
  useLayoutEffect(follow, [exchanges, keyboard, follow])

  const openConversation = (id: string | null) => {
    setParams(id ? { c: id } : {}, { replace: true })
    setDraft("")
    if (mobile) setDrawerOpen(false)
  }

  const startNew = () => {
    openConversation(null)
    if (!mobile) requestAnimationFrame(() => inputRef.current?.focus())
  }

  const send = async (text: string) => {
    const question = text.trim()
    if (!question || busy) return
    setDraft("")
    const convId = current?.id ?? crypto.randomUUID()
    const isNew = !current
    const now = new Date().toISOString()
    const ex: Exchange = {
      id: crypto.randomUUID(),
      question,
      blocks: [],
      status: "Recherche dans tout le logiciel",
      error: null,
      errorCode: null,
      done: false,
      at: now,
    }
    const history = exchanges
    stick.current = true
    store.update(convId, (c) =>
      c
        ? { ...c, exchanges: [...c.exchanges, ex], updatedAt: now }
        : { id: convId, title: autoTitle(question), exchanges: [ex], pinned: false, createdAt: now, updatedAt: now },
    )
    if (isNew) setParams({ c: convId }, { replace: true })

    const ctrl = new AbortController()
    aborts.current.set(convId, ctrl)
    let cur = ex
    let frame = 0
    const flush = () => {
      frame = 0
      store.update(convId, (c) => ({ ...c!, exchanges: c!.exchanges.map((e) => (e.id === ex.id ? cur : e)) }))
    }
    const onEvent = (ev: StreamEvent) => {
      cur = applyEvent(cur, ev)
      if (!frame) frame = requestAnimationFrame(flush)
    }
    const wrote = () => cur.blocks.some((b) => b.text.trim())

    for (let attempt = 1; ; attempt++) {
      try {
        await ask(history, question, onEvent, ctrl.signal)
        if (!cur.done) cur = { ...cur, done: true, status: null }
      } catch (e) {
        cur = ctrl.signal.aborted
          ? { ...cur, done: true, status: null }
          : {
              ...cur,
              done: true,
              status: null,
              error: e instanceof AssistantError ? e.message : "L'assistant n'a pas pu répondre. Réessaie.",
              errorCode: e instanceof AssistantError ? e.code : null,
            }
      }
      // Google saturé avant le moindre mot : on redemande tout seul, un peu plus tard
      if (cur.errorCode === "busy" && !wrote() && attempt < MAX_ATTEMPTS && !ctrl.signal.aborted) {
        cancelAnimationFrame(frame)
        cur = { ...cur, done: false, error: null, errorCode: null, blocks: [], status: "Google est très demandé, nouvel essai", attempt: attempt + 1 }
        flush()
        await pause(900 * attempt, ctrl.signal)
        if (!ctrl.signal.aborted) continue
        cur = { ...cur, done: true, status: null }
      }
      break
    }
    cancelAnimationFrame(frame)
    aborts.current.delete(convId)

    // Arrêtée avant le moindre mot : la question repart dans le champ, comme si de rien n'était
    if (ctrl.signal.aborted && !wrote()) {
      if (isNew) store.discard(convId)
      else store.update(convId, (c) => ({ ...c!, exchanges: c!.exchanges.filter((e) => e.id !== ex.id) }))
      if (isNew) setParams({}, { replace: true })
      setDraft(question)
      return
    }
    flush()
    await store.persist(convId)

    // Première réponse d'une conversation : l'IA lui trouve un titre court (si on ne l'a pas renommée entre-temps)
    if (isNew && answerText(cur)) {
      const auto = autoTitle(question)
      const title = await suggestTitle(question, answerText(cur))
      if (title && title !== auto) void store.patch(convId, { title }, (c) => c.title === auto)
    }
  }

  const retry = (ex: Exchange) => {
    if (!current) return
    const id = current.id
    store.update(id, (c) => ({ ...c!, exchanges: c!.exchanges.filter((e) => e.id !== ex.id) }))
    // Le retrait doit être pris en compte avant de reposer la question
    requestAnimationFrame(() => send(ex.question))
  }

  const remove = async (c: Conversation) => {
    const ok = await confirm({
      title: `Supprimer « ${c.title} » ?`,
      message: "La conversation sera définitivement effacée.",
      confirmLabel: "Supprimer",
      danger: true,
    })
    if (!ok) return
    aborts.current.get(c.id)?.abort()
    if (c.id === currentId) openConversation(null)
    await store.remove(c.id)
    toast("Conversation supprimée")
  }

  const menuFor = (c: Conversation) =>
    conversationMenu(c, {
      rename: () => {
        setHistoryOpen(true)
        // Après la fermeture du menu (qui rend le focus à son bouton), sinon le champ se refermerait aussitôt
        window.setTimeout(() => setRenamingId(c.id), 80)
      },
      togglePin: () => void store.patch(c.id, { pinned: !c.pinned }),
      copy: () => {
        void navigator.clipboard.writeText(conversationText(c))
        toast("Conversation copiée")
      },
      remove: () => void remove(c),
    })

  // Question posée depuis la recherche ou la bulle du haut (?q=…), même quand l'assistant est déjà ouvert : nouvelle
  // conversation, envoyée une seule fois (même si la page est montée deux fois)
  const asked = params.get("q")
  useEffect(() => {
    if (!asked) return
    const t = window.setTimeout(() => {
      setParams({}, { replace: true })
      send(asked)
    }, 0)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked])

  // Champ qui grandit avec le texte (jusqu'à quelques lignes)
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, mobile ? 120 : 168)}px`
  }, [draft, mobile])

  const empty = exchanges.length === 0
  // Conversation demandée mais pas encore arrivée de la base : on n'affiche pas l'accueil entre-temps
  const loading = !!currentId && !current && !store.synced

  return (
    <>
      <Toolbar>
        <button
          type="button"
          className="btn btn--ghost btn--icon asst-hist-toggle"
          data-active={historyOpen || undefined}
          aria-label={historyOpen ? "Masquer l'historique" : "Historique des conversations"}
          aria-expanded={historyOpen}
          title="Historique des conversations"
          onClick={() => setHistoryOpen(!historyOpen)}
        >
          {mobile ? <ClockCounterClockwiseIcon size={16} /> : <SidebarSimpleIcon size={16} />}
        </button>
        <div className="toolbar-title asst-title">
          Assistant
          <AnimatePresence initial={false}>
            {current && !mobile && (
              <motion.small
                key="conv"
                className="asst-title-conv"
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ duration: 0.16 }}
              >
                <TypeText text={current.title} />
              </motion.small>
            )}
          </AnimatePresence>
        </div>
        <div className="toolbar-spacer" />
        <div className="toolbar-group">
          {current && (
            <button
              type="button"
              className="btn btn--ghost btn--icon"
              aria-label="Options de la conversation"
              title="Options de la conversation"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                openMenu({ x: r.left, y: r.bottom + 4 }, menuFor(current))
              }}
            >
              <DotsThreeIcon size={16} weight="bold" />
            </button>
          )}
          <button type="button" className="btn" onClick={startNew} disabled={!current} aria-label="Nouvelle conversation">
            <NotePencilIcon size={15} />
            Nouvelle conversation
          </button>
        </div>
      </Toolbar>

      <div className="asst-shell">
        <AssistantHistory
          open={historyOpen}
          mobile={mobile}
          conversations={conversations}
          currentId={currentId}
          busyIds={busyIds}
          renamingId={renamingId}
          setRenamingId={setRenamingId}
          onOpen={openConversation}
          onNew={startNew}
          onClose={() => setHistoryOpen(false)}
          menuFor={menuFor}
          onRename={(id, title) => void store.patch(id, { title })}
        />

        <div className="asst" data-keyboard={keyboard > 0 || undefined} style={{ "--kb": `${keyboard}px` } as React.CSSProperties}>
          <div
            ref={scrollRef}
            className="page-scroll asst-scroll"
            onScroll={(e) => {
              const el = e.currentTarget
              stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
            }}
          >
            <motion.div key={currentId ?? "new"} className="asst-thread" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.12 }}>
              {loading ? null : empty ? (
                <Welcome
                  recent={conversations.slice(0, 3)}
                  onPick={send}
                  onOpen={openConversation}
                />
              ) : (
                exchanges.map((ex) => <Turn key={ex.id} ex={ex} onRetry={() => retry(ex)} follow={follow} />)
              )}
            </motion.div>
          </div>

          <div ref={composerRef} className="asst-composer">
            <div className="asst-input" data-focus={focused || undefined}>
              <textarea
                ref={inputRef}
                rows={1}
                value={draft}
                placeholder={mobile ? "Pose ta question" : "Pose une question sur tout ce qu'il y a dans le logiciel"}
                enterKeyHint="send"
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    send(draft)
                  } else if (e.key === "Escape" && busy && current) {
                    e.preventDefault()
                    aborts.current.get(current.id)?.abort()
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
                    onClick={() => current && aborts.current.get(current.id)?.abort()}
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
      </div>
    </>
  )
}

/* ---------------- Accueil de la page ---------------- */

function Welcome({
  recent,
  onPick,
  onOpen,
}: {
  recent: Conversation[]
  onPick: (q: string) => void
  onOpen: (id: string) => void
}) {
  return (
    <div className="asst-welcome">
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={POP}>
        <ChatsCircleIcon className="asst-welcome-icon" size={40} weight="thin" />
        <h1>Pose ta question</h1>
        <p>
          L'assistant cherche dans les profils, les modèles, les appels, le calendrier, la bibliothèque, les dépenses et tes notes, et cite ses sources.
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
      {recent.length > 0 && (
        <motion.div className="asst-recent" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...POP, delay: 0.24 }}>
          <div className="asst-recent-title">Conversations récentes</div>
          <div className="asst-examples asst-recent-list">
            {recent.map((c) => (
              <button key={c.id} type="button" className="asst-example" onClick={() => onOpen(c.id)}>
                <ClockCounterClockwiseIcon size={15} />
                <span className="asst-recent-name">{c.title}</span>
                <time className="asst-recent-when">{ago(c.updatedAt)}</time>
                <CaretRightIcon size={13} className="asst-example-go" />
              </button>
            ))}
          </div>
        </motion.div>
      )}
    </div>
  )
}

/* ---------------- Attente : ce que l'assistant lit, puis écrit ---------------- */

function Thinking({ ex }: { ex: Exchange }) {
  const describe = useDescribe()
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const t0 = Date.now()
    const id = window.setInterval(() => setSeconds(Math.floor((Date.now() - t0) / 1000)), 500)
    return () => window.clearInterval(id)
  }, [])

  const writing = ex.status === "Rédaction de la réponse"
  const sources = useMemo(() => {
    const seen = new Set<string>()
    return (ex.found ?? [])
      .map((f) => describe(f.source, f.title))
      .filter((d) => !seen.has(d.label) && seen.add(d.label))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ex.found])

  return (
    <motion.div
      className="think"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0, transition: { ...POP, delay: 0.08 } }}
      exit={{ opacity: 0, height: 0, transition: { duration: 0.18, ease: [0.2, 0.8, 0.2, 1] } }}
    >
      <div className="think-head">
        <span className="think-icon">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={writing ? "dots" : "spin"}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.6 }}
              transition={{ duration: 0.14 }}
            >
              {writing ? <TypingDots /> : <ActivitySpinner size={15} />}
            </motion.span>
          </AnimatePresence>
        </span>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={ex.status ?? ""}
            className="think-status"
            initial={{ opacity: 0, y: 5 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            transition={{ duration: 0.16 }}
          >
            {ex.status}
            {ex.attempt && ex.attempt > 1 && ex.status !== "Google est très demandé, nouvel essai" ? ` · essai ${ex.attempt}/${MAX_ATTEMPTS}` : ""}
          </motion.span>
        </AnimatePresence>
        <AnimatePresence>
          {seconds >= 3 && (
            <motion.span key="t" className="think-time tnum" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              {seconds} s
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      <div className="think-sources" style={{ "--n": Math.max(sources.length, 1) } as React.CSSProperties}>
        {sources.length === 0
          ? [118, 86, 140].map((w, i) => <span key={i} className="think-ghost" style={{ width: w, "--i": i } as React.CSSProperties} />)
          : sources.map((d, i) => (
              <motion.span
                key={d.label}
                className="think-src"
                style={{ "--i": i } as React.CSSProperties}
                initial={{ opacity: 0, y: 6, scale: 0.94 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ ...POP, delay: i * 0.06 }}
              >
                {d.icon}
                <span>{d.label}</span>
              </motion.span>
            ))}
      </div>
    </motion.div>
  )
}

/* ---------------- Une question et sa réponse ---------------- */

/** Texte qui se dévoile au fil de l'eau, régulièrement, même quand l'IA envoie de gros morceaux d'un coup. */
function useReveal(total: number, live: boolean) {
  const [shown, setShown] = useState(live ? 0 : total)
  const ref = useRef(shown)
  useEffect(() => {
    if (!live) {
      ref.current = total
      setShown(total)
      return
    }
    ref.current = Math.min(ref.current, total)
    let raf = 0
    const step = () => {
      const backlog = total - ref.current
      if (backlog <= 0) return
      ref.current = Math.min(total, ref.current + Math.max(2, Math.ceil(backlog * 0.12)))
      setShown(ref.current)
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [total, live])
  return Math.min(shown, total)
}

/** Les n premiers caractères de la réponse (les renvois d'un morceau n'apparaissent qu'une fois le morceau écrit). */
function cut(ex: Exchange, n: number): Exchange {
  const blocks = []
  let left = n
  for (const b of ex.blocks) {
    if (left <= 0) break
    if (b.text.length <= left) blocks.push(b)
    else blocks.push({ text: b.text.slice(0, left), cites: [] })
    left -= b.text.length
  }
  return { ...ex, blocks }
}

function Turn({ ex, onRetry, follow }: { ex: Exchange; onRetry: () => void; follow: () => void }) {
  // Réponse qui s'écrit sous nos yeux (et pas une conversation rouverte) : animations d'arrivée et texte dévoilé
  const fresh = useRef(!ex.done).current
  const total = useMemo(() => ex.blocks.reduce((n, b) => n + b.text.length, 0), [ex.blocks])
  const shown = useReveal(total, fresh)
  const revealing = shown < total
  const writing = !ex.done || revealing
  const { md, groups, flat } = useMemo(() => {
    const view = compose(revealing ? cut(ex, shown) : ex)
    let text = view.md
    // Gras coupé en plein milieu : refermé le temps qu'il s'écrive, sinon les ** s'affichent
    if (revealing && (text.match(/\*\*/g)?.length ?? 0) % 2) text += "**"
    if (writing && text) text += "[](#caret)"
    return { ...view, md: text }
  }, [ex, shown, revealing, writing])
  const open = useOpenCitation()
  const describe = useDescribe()

  // La page suit le texte pendant qu'il se dévoile
  useLayoutEffect(follow, [shown, follow])

  const components = useMemo<Components>(
    () => ({
      a: ({ href, children }) => {
        if (href === "#caret") return <span className="asst-caret" aria-hidden />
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

  const enter = fresh ? undefined : false

  return (
    <section className="asst-turn">
      <div className="asst-q">
        <motion.div className="asst-q-bubble selectable" initial={enter ?? { opacity: 0, y: 14, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={POP}>
          {ex.question}
        </motion.div>
      </div>

      <div className="asst-a">
        <AnimatePresence initial={false}>{!ex.done && !md && <Thinking key="think" ex={ex} />}</AnimatePresence>

        {md && (
          <motion.div className="asst-md prose selectable" initial={enter ?? { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18 }}>
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
              {md}
            </ReactMarkdown>
          </motion.div>
        )}

        {ex.error && !revealing && (
          <motion.div className="asst-error" data-code={ex.errorCode ?? undefined} initial={enter ?? { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={POP}>
            <WarningCircleIcon size={16} weight="fill" />
            <span>{ex.error}</span>
            {ex.errorCode !== "no-key" && ex.errorCode !== "offline" && (
              <button type="button" className="btn btn--sm" onClick={onRetry}>
                Réessayer
              </button>
            )}
          </motion.div>
        )}

        {ex.done && !revealing && groups.length > 0 && (
          <motion.div className="asst-sources" initial={enter ?? { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={POP}>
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
                    initial={enter ?? { opacity: 0, y: 6 }}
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
