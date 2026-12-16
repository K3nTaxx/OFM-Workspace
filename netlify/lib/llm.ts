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
}

export const PROVIDERS: Provider[] = [
  {
    name: "Gemini",
    keyEnv: "GEMINI_API_KEY",
    modelEnv: "GEMINI_MODEL",
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    models: ["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-3.6-flash", "gemini-3.5-flash-lite"],
    retryOn: [400, 403, 404, 429],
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
  choices?: { delta?: { content?: string | { type?: string; text?: string }[] | null }; finish_reason?: string | null }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

/** Écrit la réponse morceau par morceau (onText) et renvoie le modèle utilisé et la raison de fin. */
export async function streamChat(opts: {
  provider: Provider & { apiKey: string }
  messages: ChatMessage[]
  signal: AbortSignal
  onText: (text: string) => void
}) {
  const { provider } = opts
  let lastError: LlmError | null = null
  for (const model of provider.models) {
    const res = await fetch(provider.url, {
      method: "POST",
      headers: { authorization: `Bearer ${provider.apiKey}`, "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ model, messages: opts.messages, stream: true, temperature: 0.2, max_tokens: 4000 }),
      signal: opts.signal,
    })
    if (!res.ok || !res.body) {
      const detail = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300)
      lastError = new LlmError(res.status, `${provider.name} ${res.status} (${model}) : ${detail}`)
      console.warn(lastError.message)
      // Une clé invalide ne marchera pour aucun modèle
      if (provider.retryOn.includes(res.status) && !/api.?key/i.test(detail)) continue
      throw lastError
    }

    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ""
    let finish: string | null = null
    let usage: StreamChunk["usage"]
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += value
      let nl: number
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim()
        buffer = buffer.slice(nl + 1)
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
        if (typeof content === "string") opts.onText(content)
        else if (Array.isArray(content)) for (const part of content) if (part.type === "text" && part.text) opts.onText(part.text)
        if (choice?.finish_reason) finish = choice.finish_reason
        if (chunk.usage) usage = chunk.usage
      }
    }
    console.log(`assistant : ${provider.name} ${model}, fin ${finish}, entrée ${usage?.prompt_tokens ?? "?"}, sortie ${usage?.completion_tokens ?? "?"}`)
    return { model, finish }
  }
  throw lastError ?? new LlmError(0, `Aucun modèle ${provider.name} disponible.`)
}
