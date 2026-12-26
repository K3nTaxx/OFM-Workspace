/**
 * Modèle de langue de l'assistant et de la lecture des captures, lu au fil de l'eau (format « chat completions », le même chez Google et Mistral).
 * On prend le premier fournisseur dont la clé est posée dans les variables Netlify. Gratuit : Google Gemini (clé
 * Google AI Studio). Si un modèle n'est pas disponible ou que son quota gratuit est épuisé, on passe au suivant.
 */

export type ChatPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }

export interface ChatMessage {
  role: "system" | "user" | "assistant"
  /** Du texte, ou un mélange de textes et d'images (lecture des captures d'écran). */
  content: string | ChatPart[]
}

interface Provider {
  name: string
  /** Variable Netlify qui contient la clé. */
  keyEnv: string
  /** Variable Netlify facultative pour imposer un modèle. */
  modelEnv: string
  url: string
  /** Du plus capable au plus léger. */
  models: string[]
  /** Statuts pour lesquels on essaie le modèle suivant (quota par modèle chez Google). */
  retryOn: number[]
  /** Réglages en plus (réflexion courte chez Google : sinon il réfléchit trop longtemps avant d'écrire). */
  extra?: Record<string, unknown>
}

export const PROVIDERS: Provider[] = [
  {
    name: "Gemini",
    keyEnv: "GEMINI_API_KEY",
    modelEnv: "GEMINI_MODEL",
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    // Ordre mesuré le 16/12/2026 sur le palier gratuit : flash-lite écrit en 1-3 s avec de bonnes réponses ;
    // gemini-4-hydrogen est plus riche mais souvent saturé ou muet 7 s ; gemini-3.8-flash souvent saturé (503)
    models: ["gemini-3.5-flash-lite", "gemini-4-hydrogen", "gemini-3.6-flash", "gemini-3.8-flash"],
    retryOn: [400, 403, 404, 429, 500, 502, 503, 504],
    extra: { reasoning_effort: "low" },
  },
  {
    name: "Mistral",
    keyEnv: "MISTRAL_API_KEY",
    modelEnv: "MISTRAL_MODEL",
    url: "https://api.mistral.ai/v1/chat/completions",
    models: ["mistral-large-latest", "mistral-small-latest"],
    retryOn: [400, 403, 404, 422],
  },
]

export class LlmError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Le fournisseur à utiliser (le premier qui a une clé), avec sa liste de modèles. */
export function pickProvider(env: (name: string) => string | undefined) {
  for (const p of PROVIDERS) {
    const apiKey = env(p.keyEnv)?.trim()
    if (!apiKey) continue
    const chosen = env(p.modelEnv)?.trim()
    return { ...p, apiKey, models: chosen ? [chosen, ...p.models.filter((m) => m !== chosen)] : p.models }
  }
  return null
}

interface StreamChunk {
  error?: unknown
  choices?: { delta?: { content?: string | { type?: string; text?: string }[] | null }; finish_reason?: string | null }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

/** Temps maximal avant le premier mot d'un modèle : au-delà, on essaie le suivant. */
const FIRST_WORD_MS = 7_500
/** Pause avant de redemander à un modèle qui vient de répondre « trop de demande ». */
const BREATHE_MS = 700

/**
 * Ordre d'essai : le premier modèle (le plus rapide) revient entre chacun des autres, car Google le dit souvent
 * « saturé » une seconde puis le rend disponible juste après. Ex. : lite, lite, hydrogen, lite, 3.6, lite, 3.8.
 */
const schedule = (models: string[]) => {
  const [first, ...others] = models
  return first ? [first, first, ...others.flatMap((m) => [m, first])] : []
}

/** Écrit la réponse morceau par morceau (onText) et renvoie le modèle utilisé et la raison de fin. */
export async function streamChat(opts: {
  provider: Provider & { apiKey: string }
  messages: ChatMessage[]
  signal: AbortSignal
  onText: (text: string) => void
  /** Heure (Date.now()) à ne pas dépasser : plus aucun essai s'il ne reste pas assez de temps. */
  deadline?: number
  maxTokens?: number
  /** Attente maximale avant le premier mot (les images demandent un peu plus de temps que le texte). */
  firstWordMs?: number
  /** Forme imposée de la réponse (« response_format ») ; un modèle qui la refuse est redemandé sans elle. */
  format?: Record<string, unknown>
  /** Ce qui s'est passé pour chaque modèle essayé (pour comprendre un échec). */
  onTrace?: (line: string) => void
  /** Réponse coupée en route : le texte déjà écrit est à effacer, un autre modèle recommence. */
  onRestart?: () => void
}) {
  const { provider } = opts
  const deadline = opts.deadline ?? Date.now() + 60_000
  const trace = (line: string) => {
    console.log(`assistant : ${line}`)
    opts.onTrace?.(line)
  }
  let lastError: LlmError | null = null
  // Modèles à ne plus essayer pour cette question (inconnu, quota du jour épuisé…), et réglage refusé
  const dead = new Set<string>()
  const noExtra = new Set<string>()
  const noFormat = new Set<string>()
  const attempts = schedule(provider.models)
  let previous: { model: string; busy: boolean } | null = null

  for (let i = 0; i < attempts.length; i++) {
    const model = attempts[i]
    if (dead.has(model)) continue
    if (opts.signal.aborted) break
    // Même modèle juste après un « saturé » : on lui laisse un instant
    if (previous?.busy && previous.model === model) await new Promise((r) => setTimeout(r, BREATHE_MS))
    const left = deadline - Date.now()
    if (left < 3_000) {
      trace(`plus assez de temps pour un nouvel essai (${left} ms)`)
      break
    }
    const extra = noExtra.has(model) ? undefined : provider.extra
    const format = opts.format && !noFormat.has(model) ? { response_format: opts.format } : undefined
    const started = Date.now()
    const attempt = new AbortController()
    const stop = () => attempt.abort()
    opts.signal.addEventListener("abort", stop)
    let slow = false
    const waitFirst = Math.min(opts.firstWordMs ?? FIRST_WORD_MS, left - 1_000)
    const firstWord = setTimeout(() => {
      slow = true
      attempt.abort()
    }, waitFirst)
    let wrote = false
    previous = { model, busy: false }
    try {
      const res = await fetch(provider.url, {
        method: "POST",
        headers: { authorization: `Bearer ${provider.apiKey}`, "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ model, messages: opts.messages, stream: true, temperature: 0.2, max_tokens: opts.maxTokens ?? 4000, ...extra, ...format }),
        signal: attempt.signal,
      })
      if (!res.ok || !res.body) {
        const detail = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300)
        lastError = new LlmError(res.status, `${provider.name} ${res.status} (${model}) : ${detail}`)
        trace(`${model} : erreur ${res.status} en ${Date.now() - started} ms : ${detail.slice(0, 160)}`)
        // Une clé invalide ne marchera pour aucun modèle
        if (/api.?key/i.test(detail) || res.status === 401 || res.status === 402) throw lastError
        // Réglage de réflexion refusé par ce modèle : même modèle, sans le réglage
        if (res.status === 400 && extra && /reasoning|thinking/i.test(detail)) {
          noExtra.add(model)
          attempts.splice(i + 1, 0, model)
          continue
        }
        if (res.status === 400 && format && /response_?format|schema|json/i.test(detail)) {
          noFormat.add(model)
          attempts.splice(i + 1, 0, model)
          continue
        }
        if (!provider.retryOn.includes(res.status)) throw lastError
        // Saturé ou en panne passagère : on pourra le réessayer ; sinon (inconnu, quota épuisé) plus pour cette question
        if (res.status >= 500) previous.busy = true
        else dead.add(model)
        continue
      }

      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = ""
      let finish: string | null = null
      let usage: StreamChunk["usage"]
      let lastRaw = ""
      const write = (text: string) => {
        if (!text) return
        if (!wrote) {
          wrote = true
          clearTimeout(firstWord)
          trace(`${model} : premier mot après ${Date.now() - started} ms`)
        }
        opts.onText(text)
      }
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += value
        let nl: number
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim()
          buffer = buffer.slice(nl + 1)
          if (line) lastRaw = line.slice(0, 300)
          if (!line.startsWith("data:")) continue
          const data = line.slice(5).trim()
          if (data === "[DONE]") continue
          let chunk: StreamChunk
          try {
            chunk = JSON.parse(data) as StreamChunk
          } catch {
            continue
          }
          const choice = chunk.choices?.[0]
          const content = choice?.delta?.content
          if (typeof content === "string") write(content)
          else if (Array.isArray(content)) for (const part of content) if (part.type === "text" && part.text) write(part.text)
          if (choice?.finish_reason) finish = choice.finish_reason
          if (chunk.usage) usage = chunk.usage
          if (chunk.error) finish = `erreur ${JSON.stringify(chunk.error).slice(0, 200)}`
        }
      }
      if (buffer.trim()) lastRaw = buffer.trim().slice(0, 300)
      trace(`${model} : fini (${finish}) en ${Date.now() - started} ms, entrée ${usage?.prompt_tokens ?? "?"}, sortie ${usage?.completion_tokens ?? "?"}`)
      // Rien d'écrit (toute la place prise par la réflexion) : on essaie le modèle suivant
      if (!wrote) {
        lastError = new LlmError(503, `${provider.name} (${model}) : réponse vide (${finish})`)
        // Bloqué par son filtre : le redemander à ce modèle ne ferait que manger le quota
        if (finish?.includes("content_filter")) dead.add(model)
        continue
      }
      // Flux coupé sans fin normale : on efface et un autre modèle recommence
      if (!finish || finish.startsWith("erreur")) {
        trace(`${model} : réponse coupée (${finish ?? "sans fin"}), dernier envoi : ${lastRaw}`)
        lastError = new LlmError(503, `${provider.name} (${model}) : réponse coupée`)
        previous.busy = true
        opts.onRestart?.()
        continue
      }
      return { model, finish }
    } catch (e) {
      // Trop long avant le premier mot : on passe au suivant (s'il reste du temps)
      if (slow && !wrote && !opts.signal.aborted) {
        trace(`${model} : aucun mot après ${waitFirst} ms, modèle suivant`)
        lastError = new LlmError(503, `${provider.name} (${model}) : trop lent`)
        continue
      }
      throw e
    } finally {
      clearTimeout(firstWord)
      opts.signal.removeEventListener("abort", stop)
    }
  }
  throw lastError ?? new LlmError(503, `Aucun modèle ${provider.name} disponible pour l'instant.`)
}
