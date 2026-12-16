/**
 * Modèle de langue de l'assistant, lu au fil de l'eau (format « chat completions », le même chez Google et Mistral).
 * On prend le premier fournisseur dont la clé est posée dans les variables Netlify. Gratuit : Google Gemini (clé
 * Google AI Studio). Si un modèle n'est pas disponible ou que son quota gratuit est épuisé, on passe au suivant.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant"
  content: string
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

/** Temps maximal avant le premier mot d'un modèle : au-delà, on essaie le suivant (plus léger). */
const FIRST_WORD_MS = 7_500

/** Écrit la réponse morceau par morceau (onText) et renvoie le modèle utilisé et la raison de fin. */
export async function streamChat(opts: {
  provider: Provider & { apiKey: string }
  messages: ChatMessage[]
  signal: AbortSignal
  onText: (text: string) => void
  /** Ce qui s'est passé pour chaque modèle essayé (pour comprendre un échec). */
  onTrace?: (line: string) => void
  /** Réponse coupée en route : le texte déjà écrit est à effacer, un autre modèle recommence. */
  onRestart?: () => void
}) {
  const { provider } = opts
  const trace = (line: string) => {
    console.log(`assistant : ${line}`)
    opts.onTrace?.(line)
  }
  let lastError: LlmError | null = null
  const attempts = provider.models.flatMap((model) => [{ model, extra: provider.extra }])
  for (let i = 0; i < attempts.length; i++) {
    const { model, extra } = attempts[i]
    const started = Date.now()
    const attempt = new AbortController()
    const stop = () => attempt.abort()
    opts.signal.addEventListener("abort", stop)
    let slow = false
    const firstWord = setTimeout(() => {
      slow = true
      attempt.abort()
    }, FIRST_WORD_MS)
    let wrote = false
    try {
      const res = await fetch(provider.url, {
        method: "POST",
        headers: { authorization: `Bearer ${provider.apiKey}`, "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ model, messages: opts.messages, stream: true, temperature: 0.2, max_tokens: 4000, ...extra }),
        signal: attempt.signal,
      })
      if (!res.ok || !res.body) {
        const detail = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300)
        lastError = new LlmError(res.status, `${provider.name} ${res.status} (${model}) : ${detail}`)
        trace(`${model} : erreur ${res.status} en ${Date.now() - started} ms : ${detail.slice(0, 160)}`)
        // Réglage de réflexion refusé par ce modèle : même modèle, sans le réglage
        if (res.status === 400 && extra && /reasoning|thinking/i.test(detail)) {
          attempts.splice(i + 1, 0, { model, extra: undefined })
          continue
        }
        // Une clé invalide ne marchera pour aucun modèle
        if (provider.retryOn.includes(res.status) && !/api.?key/i.test(detail)) continue
        throw lastError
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
        lastError = new LlmError(0, `${provider.name} (${model}) : réponse vide (${finish})`)
        continue
      }
      // Flux coupé sans fin normale : on efface et un autre modèle recommence
      if (!finish || finish.startsWith("erreur")) {
        trace(`${model} : réponse coupée (${finish ?? "sans fin"}), dernier envoi : ${lastRaw}`)
        lastError = new LlmError(503, `${provider.name} (${model}) : réponse coupée`)
        if (i < attempts.length - 1) opts.onRestart?.()
        continue
      }
      return { model, finish }
    } catch (e) {
      // Trop long avant le premier mot : on passe au modèle suivant (s'il reste du temps)
      if (slow && !wrote && !opts.signal.aborted) {
        trace(`${model} : aucun mot après ${FIRST_WORD_MS} ms, modèle suivant`)
        lastError = new LlmError(0, `${provider.name} (${model}) : trop lent`)
        continue
      }
      throw e
    } finally {
      clearTimeout(firstWord)
      opts.signal.removeEventListener("abort", stop)
    }
  }
  throw lastError ?? new LlmError(0, `Aucun modèle ${provider.name} disponible.`)
}
