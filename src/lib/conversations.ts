import { useCallback, useEffect, useRef, useState } from "react"
import { answerText, type Exchange } from "./assistant"
import { supabase } from "./supabase"

/**
 * Historique des conversations de l'assistant, propre à chaque compte : table Supabase « assistant_conversations »
 * (chacun ne voit que les siennes), avec une copie sur l'appareil pour tout afficher tout de suite. Sans Supabase
 * (démo), seulement sur l'appareil.
 */
export interface Conversation {
  id: string
  title: string
  exchanges: Exchange[]
  pinned: boolean
  createdAt: string
  /** Dernière question posée (renommer ou épingler ne fait pas remonter la conversation). */
  updatedAt: string
  /** Pas encore arrivée dans la base (hors ligne, ou conversation de l'ancienne version) : renvoyée au prochain chargement. */
  local?: boolean
}

const TABLE = "assistant_conversations"
/** Échanges gardés par conversation, et conversations gardées sur l'appareil. */
const KEEP_EXCHANGES = 60
const CACHE_CONVERSATIONS = 40

const cacheKey = (userId: string | undefined) => `ofm.assistant.v2:${userId ?? "demo"}`
const oldKey = (userId: string | undefined) => `ofm.assistant.v1:${userId ?? "demo"}`

/** Titre tiré de la question : sans le « ? » final, avec une majuscule, coupé proprement. */
export function autoTitle(question: string) {
  let t = question.replace(/\s+/g, " ").replace(/[\s?!.…]+$/u, "").trim()
  if (t.length > 52) t = `${t.slice(0, 52).replace(/\s+\S*$/, "")}…`
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "Nouvelle conversation"
}

/** Ce qui est enregistré : les échanges terminés, sans l'état d'affichage. */
const clean = (exchanges: Exchange[]): Exchange[] =>
  exchanges
    .filter((e) => e.done)
    .slice(-KEEP_EXCHANGES)
    .map(({ roundStart: _r, found: _f, attempt: _a, ...e }) => ({ ...e, status: null }))

const sortRecent = (list: Conversation[]) => [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

function readCache(userId: string | undefined): Conversation[] {
  try {
    const list = JSON.parse(localStorage.getItem(cacheKey(userId)) ?? "null") as Conversation[] | null
    if (Array.isArray(list)) return list
  } catch {
    /* copie abîmée : on repart de la base */
  }
  // Ancienne version : une seule conversation gardée sur l'appareil, reprise comme première conversation
  try {
    const old = JSON.parse(localStorage.getItem(oldKey(userId)) ?? "[]") as Exchange[]
    const exchanges = Array.isArray(old) ? clean(old).filter((e) => answerText(e) || e.error) : []
    if (!exchanges.length) return []
    return [
      {
        id: crypto.randomUUID(),
        title: autoTitle(exchanges[0].question),
        exchanges,
        pinned: false,
        createdAt: exchanges[0].at,
        updatedAt: exchanges[exchanges.length - 1].at,
        local: true,
      },
    ]
  } catch {
    return []
  }
}

/** Conversations gardées sur l'appareil, les plus récentes d'abord (pour la bulle de la barre du haut). */
export function recentConversations(userId: string | undefined): Conversation[] {
  try {
    const list = JSON.parse(localStorage.getItem(cacheKey(userId)) ?? "[]") as Conversation[]
    return Array.isArray(list) ? sortRecent(list) : []
  } catch {
    return []
  }
}

function writeCache(userId: string | undefined, list: Conversation[]) {
  const recent = sortRecent(list).map((c) => ({ ...c, exchanges: clean(c.exchanges) }))
  // Si l'appareil manque de place, on en garde moins (tout reste dans la base)
  for (let n = CACHE_CONVERSATIONS; n >= 5; n = Math.floor(n / 2)) {
    try {
      localStorage.setItem(cacheKey(userId), JSON.stringify(recent.slice(0, n)))
      localStorage.removeItem(oldKey(userId))
      return
    } catch {
      /* trop gros : on réessaie avec moins */
    }
  }
}

type Row = { id: string; title: string; exchanges: unknown; pinned: boolean; created_at: string; updated_at: string }

const fromRow = (r: Row): Conversation => ({
  id: r.id,
  title: r.title,
  exchanges: Array.isArray(r.exchanges) ? (r.exchanges as Exchange[]) : [],
  pinned: r.pinned,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const toRow = (c: Conversation) => ({
  id: c.id,
  title: c.title,
  exchanges: clean(c.exchanges),
  pinned: c.pinned,
  created_at: c.createdAt,
  updated_at: c.updatedAt,
})

/**
 * Les conversations du compte. `update` change l'affichage seulement (réponse en cours d'écriture) ; `persist`
 * enregistre (appareil + base). Les conversations en cours d'envoi ne sont jamais écrasées par la base.
 */
export function useConversations(userId: string | undefined) {
  const [list, setList] = useState<Conversation[]>(() => sortRecent(readCache(userId)))
  const [synced, setSynced] = useState(!supabase)
  const latest = useRef(list)
  latest.current = list
  // Suppressions faites ici, au cas où la base les renverrait encore
  const deleted = useRef(new Set<string>())

  const commit = useCallback(
    (next: Conversation[]) => {
      latest.current = next
      setList(next)
      writeCache(userId, next)
    },
    [userId],
  )

  // Chargement depuis la base : à l'ouverture, puis à chaque retour sur l'appli (autre appareil entre-temps)
  const reload = useCallback(async () => {
    if (!supabase) return
    const { data, error } = await supabase.from(TABLE).select("*").order("updated_at", { ascending: false }).limit(150)
    if (error) return
    const remote = (data as Row[]).map(fromRow).filter((c) => !deleted.current.has(c.id))
    // Ce qui n'est que sur l'appareil (pas encore envoyé, ou réponse en cours) passe avant la version de la base
    const mine = latest.current.filter((c) => c.local || c.exchanges.some((e) => !e.done))
    commit(sortRecent([...mine, ...remote.filter((c) => !mine.some((m) => m.id === c.id))]))
    setSynced(true)
    for (const c of mine) if (c.local && c.exchanges.every((e) => e.done)) void send(c)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commit])

  /** Envoie la conversation à la base ; elle reste marquée « local » tant que la base ne l'a pas reçue. */
  const send = async (c: Conversation) => {
    if (!supabase) return
    const { error } = await supabase.from(TABLE).upsert(toRow(c))
    if (!error && !deleted.current.has(c.id)) {
      commit(latest.current.map((x) => (x.id === c.id && x.updatedAt === c.updatedAt ? { ...x, local: false } : x)))
    }
  }

  useEffect(() => {
    void reload()
    const onVisible = () => document.visibilityState === "visible" && void reload()
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  /** Change une conversation à l'écran (ou l'ajoute), sans l'enregistrer. */
  const update = useCallback((id: string, fn: (c: Conversation | undefined) => Conversation) => {
    setList((prev) => {
      const i = prev.findIndex((c) => c.id === id)
      const next = i < 0 ? [fn(undefined), ...prev] : prev.map((c, j) => (j === i ? fn(c) : c))
      latest.current = next
      return next
    })
  }, [])

  /** Enregistre la conversation telle qu'elle est maintenant. */
  const persist = useCallback(
    async (id: string) => {
      const found = latest.current.find((x) => x.id === id)
      if (!found) return
      const c = { ...found, local: !!supabase }
      commit(sortRecent(latest.current.map((x) => (x.id === id ? c : x))))
      if (c.exchanges.some((e) => e.done)) await send(c)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [commit],
  )

  /** Renomme ou épingle (si `when` est donné, seulement si la conversation le vérifie encore). */
  const patch = useCallback(
    async (id: string, changes: Partial<Pick<Conversation, "title" | "pinned">>, when?: (c: Conversation) => boolean) => {
      const c = latest.current.find((x) => x.id === id)
      if (!c || (when && !when(c))) return
      commit(latest.current.map((x) => (x.id === id ? { ...x, ...changes } : x)))
      if (supabase) await supabase.from(TABLE).update(changes).eq("id", id)
    },
    [commit],
  )

  /** Retire de l'écran une conversation jamais enregistrée (question arrêtée avant le moindre mot). */
  const discard = useCallback((id: string) => {
    setList((prev) => {
      const next = prev.filter((c) => c.id !== id)
      latest.current = next
      return next
    })
  }, [])

  const remove = useCallback(
    async (id: string) => {
      deleted.current.add(id)
      commit(latest.current.filter((c) => c.id !== id))
      if (supabase) await supabase.from(TABLE).delete().eq("id", id)
    },
    [commit],
  )

  return { conversations: list, synced, update, persist, patch, remove, discard, reload }
}
