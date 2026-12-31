import { ArrowUpIcon, ChatCircleIcon } from "@phosphor-icons/react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { fmt, relativeDay } from "../lib/format"
import { useIsMobile } from "../ui/useIsMobile"
import { useKeyboardInset } from "../ui/useKeyboardInset"
import { authorName } from "./catalog"
import { useModels } from "./ModelsProvider"
import type { ModelMessage } from "./types"

// Message commencé mais pas envoyé : retrouvé en revenant
const drafts = new Map<string, string>()

/** La discussion entre la modèle et l'équipe. `me` : « model », ou le membre de l'équipe connecté. */
export function Thread({ modelId, me, messages, empty }: { modelId: string; me: string; messages: ModelMessage[]; empty: string }) {
  const { store, act } = useModels()
  const mobile = useIsMobile()
  const [draft, setDraft] = useState(drafts.get(modelId) ?? "")
  const [typing, setTyping] = useState(false)
  const keyboard = useKeyboardInset(mobile && typing)
  const list = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const mine = (m: ModelMessage) => (m.author === "model") === (me === "model")

  const write = (v: string) => {
    drafts.set(modelId, v)
    setDraft(v)
  }

  const unread = messages.some((m) => !mine(m) && !m.readAt)
  useEffect(() => {
    if (!unread) return
    const read = () => document.visibilityState === "visible" && store.readMessages(modelId).catch(() => {})
    read()
    document.addEventListener("visibilitychange", read)
    return () => document.removeEventListener("visibilitychange", read)
  }, [unread, store, modelId, messages.length])

  // Toujours au dernier message : à l'ouverture, quand il en arrive un, quand le clavier monte
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [messages.length, keyboard, modelId])

  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(140, el.scrollHeight)}px`
  }, [draft])

  const send = () => {
    const body = draft.trim()
    if (!body) return
    write("")
    area.current?.focus()
    const row: ModelMessage = { id: crypto.randomUUID(), modelId, author: me, body, readAt: null, createdAt: new Date().toISOString() }
    act(
      () => store.send(modelId, body),
      (d) => ({ ...d, messages: [...d.messages, row] }),
    ).then((ok) => !ok && write(body))
  }

  const lastMine = messages.findLast(mine)
  return (
    <div className="th" style={{ paddingBottom: keyboard ? keyboard : undefined }} data-keyboard={keyboard > 0}>
      <div ref={list} className="th-list">
        {!messages.length && (
          <div className="empty">
            <ChatCircleIcon className="empty-icon" size={40} weight="thin" />
            {empty}
          </div>
        )}
        {messages.map((m, i) => {
          const before = messages[i - 1]
          const newDay = !before || before.createdAt.slice(0, 10) !== m.createdAt.slice(0, 10)
          const gap = newDay || Date.parse(m.createdAt) - Date.parse(before.createdAt) > 20 * 60_000
          const first = gap || before.author !== m.author
          const last = messages[i + 1]?.author !== m.author
          // Le prénom : pour elle, qui de l'équipe lui parle ; pour l'équipe, ce que l'autre a écrit
          const named = first && m.author !== "model" && m.author !== me
          return (
            <div key={m.id} className="th-row" data-mine={mine(m)} data-first={first} data-last={last}>
              {gap && (
                <span className="th-when">
                  {newDay ? `${relativeDay(m.createdAt)} · ` : ""}
                  {fmt(new Date(m.createdAt), "HH:mm")}
                </span>
              )}
              {named && <span className="th-who">{authorName(m.author)}</span>}
              <p className="th-bubble selectable">{m.body}</p>
              {m === lastMine && m.readAt && <span className="th-read">Lu</span>}
            </div>
          )
        })}
      </div>
      <form
        className="th-write"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <textarea
          ref={area}
          rows={1}
          aria-label="Message"
          placeholder="Message"
          maxLength={4000}
          value={draft}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !mobile && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
        />
        {/* Le champ garde le clavier : le bouton ne prend pas le focus */}
        <button type="submit" aria-label="Envoyer" disabled={!draft.trim()} onPointerDown={(e) => e.preventDefault()}>
          <ArrowUpIcon size={16} weight="bold" />
        </button>
      </form>
    </div>
  )
}
