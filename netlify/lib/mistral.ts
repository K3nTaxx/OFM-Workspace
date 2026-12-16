/**
 * Réponse de Mistral (API La Plateforme, palier gratuit « Experiment ») lue au fil de l'eau.
 * Si un modèle n'est pas disponible pour la clé, on passe au suivant de la liste.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant"
  content: string
}

export class MistralError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

interface StreamChunk {
  choices?: { delta?: { content?: string | { type?: string; text?: string }[] | null }; finish_reason?: string | null }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
}

/** Écrit la réponse morceau par morceau (onText) et renvoie le modèle utilisé et la raison de fin. */
export async function streamMistral(opts: {
  apiKey: string
  models: string[]
  messages: ChatMessage[]
  signal: AbortSignal
  onText: (text: string) => void
}) {
  let lastError: MistralError | null = null
  for (const model of opts.models) {
    const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${opts.apiKey}`, "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ model, messages: opts.messages, stream: true, temperature: 0.2, max_tokens: 2500 }),
      signal: opts.signal,
    })
    if (!res.ok || !res.body) {
      const detail = (await res.text().catch(() => "")).slice(0, 300)
      lastError = new MistralError(res.status, `Mistral ${res.status} (${model}) : ${detail}`)
      // Clé refusée, forfait pas activé ou trop de demandes : inutile d'essayer un autre modèle
      if (res.status === 401 || res.status === 402 || res.status === 429 || res.status >= 500) throw lastError
      console.warn(lastError.message)
      continue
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
    console.log(`assistant : ${model}, fin ${finish}, entrée ${usage?.prompt_tokens ?? "?"}, sortie ${usage?.completion_tokens ?? "?"}`)
    return { model, finish }
  }
  throw lastError ?? new MistralError(0, "Aucun modèle Mistral disponible.")
}
