import { supabase } from "./supabase"

/** Passage d'une source citée : où l'ouvrir dans le logiciel et le texte exact. */
export interface Citation {
  source: string
  title: string
  text: string
}

/** Morceau de réponse, avec les passages qui l'appuient. */
export interface AnswerBlock {
  text: string
  cites: Citation[]
}

export interface Exchange {
  id: string
  question: string
  blocks: AnswerBlock[]
  /** Où en est l'assistant (lecture, recherche…), tant que la réponse n'a pas commencé. */
  status: string | null
  error: string | null
  /** « no-key » : l'assistant n'est pas encore activé sur Netlify. */
  errorCode: string | null
  done: boolean
  at: string
  /** Index du premier morceau du tour en cours (son texte est effacé s'il relance une recherche). */
  roundStart?: number
  /** Sources que l'assistant est en train de lire (affichées pendant l'attente). */
  found?: Found[]
  /** Essai en cours quand Google est saturé (la page redemande toute seule, jusqu'à 3 fois). */
  attempt?: number
}

/** Source trouvée pour la question, avant la réponse. */
export interface Found {
  source: string
  title: string
}

export type StreamEvent =
  | { t: "status"; text: string }
  | { t: "round" }
  | { t: "drop" }
  | { t: "block" }
  | { t: "text"; text: string }
  | ({ t: "cite" } & Citation)
  | { t: "found"; items: Found[] }
  | { t: "done" }
  | { t: "error"; message: string; code?: string }
  | { t: "trace"; text: string }

export class AssistantError extends Error {
  code: string | null
  constructor(message: string, code: string | null = null) {
    super(message)
    this.code = code
  }
}

/** Applique un événement du flux à l'échange en cours (copie : l'ancien objet n'est pas modifié). */
export function applyEvent(ex: Exchange, ev: StreamEvent): Exchange {
  const blocks = ex.blocks.slice()
  const last = () => {
    if (!blocks.length) blocks.push({ text: "", cites: [] })
    const b = { ...blocks[blocks.length - 1] }
    blocks[blocks.length - 1] = b
    return b
  }
  switch (ev.t) {
    case "status":
      return { ...ex, status: ev.text }
    case "found":
      return { ...ex, found: ev.items }
    case "round":
      return { ...ex, roundStart: blocks.length }
    case "drop":
      return { ...ex, blocks: blocks.slice(0, ex.roundStart ?? 0) }
    case "block":
      blocks.push({ text: "", cites: [] })
      return { ...ex, blocks }
    case "text":
      last().text += ev.text
      return { ...ex, blocks, status: null }
    case "cite": {
      const b = last()
      if (!b.cites.some((c) => c.source === ev.source && c.text === ev.text)) b.cites = [...b.cites, { source: ev.source, title: ev.title, text: ev.text }]
      return { ...ex, blocks }
    }
    case "done":
      return { ...ex, done: true, status: null }
    case "error":
      return { ...ex, done: true, status: null, error: ev.message, errorCode: ev.code ?? null }
    default:
      // Événement inconnu (informations de diagnostic du serveur) : ignoré
      return ex
  }
}

/** Texte de la réponse, sans les sources (pour la question suivante). */
export const answerText = (ex: Exchange) => ex.blocks.map((b) => b.text).join("").trim()

/**
 * Pose la question (avec les échanges précédents) et lit la réponse au fil de l'eau.
 * Lève AssistantError si l'assistant ne peut pas répondre (pas connecté, pas activé, hors ligne…).
 */
export async function ask(history: Exchange[], question: string, onEvent: (ev: StreamEvent) => void, signal: AbortSignal) {
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : null
  const messages = [
    ...history
      .filter((ex) => ex.done && !ex.error && answerText(ex))
      .slice(-5)
      .flatMap((ex) => [
        { role: "user", text: ex.question },
        { role: "assistant", text: answerText(ex) },
      ]),
    { role: "user", text: question },
  ]

  let res: Response
  try {
    res = await fetch("/api/assistant", {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ messages }),
      signal,
    })
  } catch (e) {
    if (signal.aborted) throw e
    throw new AssistantError("Pas de connexion à Internet.")
  }
  if (!res.ok || !res.body || !(res.headers.get("content-type") ?? "").includes("ndjson")) {
    const info = (await res.json().catch(() => null)) as { error?: string; code?: string } | null
    if (info?.error) throw new AssistantError(info.error, info.code ?? null)
    throw new AssistantError(
      res.status === 429 ? "Trop de questions d'un coup : réessaie dans une minute." : "L'assistant ne fonctionne que sur la version en ligne du logiciel.",
      res.status === 429 ? null : "offline",
    )
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ""
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    let nl: number
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      if (line) onEvent(JSON.parse(line) as StreamEvent)
    }
  }
}

/** Titre court de la conversation, proposé par l'IA après la première réponse (null si elle n'a pas pu). */
export async function suggestTitle(question: string, answer: string): Promise<string | null> {
  try {
    const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : null
    const res = await fetch("/api/assistant", {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ mode: "title", question, answer: answer.slice(0, 600) }),
    })
    if (!res.ok) return null
    const { title } = (await res.json()) as { title?: string }
    return title?.trim() || null
  } catch {
    return null
  }
}
