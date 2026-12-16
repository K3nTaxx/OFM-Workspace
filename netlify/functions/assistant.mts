/**
 * Assistant du logiciel : répond aux questions à partir de tout ce qu'il y a dans OFM Workspace (appels, bibliothèque,
 * notes), en citant ses sources. Appelé par la page Assistant (POST /api/assistant), avec la connexion Supabase de
 * la personne : rien n'est lisible sans être connecté, et chacun ne voit que ses propres notes.
 *
 * Réponse en flux, une ligne JSON par événement :
 *   { t: "status", text }                 où en est l'assistant (lecture, recherche…)
 *   { t: "round" } / { t: "drop" }         début d'un tour / le texte de ce tour est à effacer (il a relancé une recherche)
 *   { t: "block" } / { t: "text", text }   nouveau morceau de réponse / suite du texte
 *   { t: "cite", source, title, text }     source du morceau en cours (chemin dans le logiciel + passage exact)
 *   { t: "done" } / { t: "error", message }
 */
import Anthropic from "@anthropic-ai/sdk"
import type { Config, Context } from "@netlify/functions"
import { createClient } from "@supabase/supabase-js"
import { loadCorpus, type Chunk } from "../lib/recherche.ts"

// Valeurs publiques (les mêmes que dans netlify.toml, que les fonctions ne voient pas)
const SUPABASE_URL = "https://hpoascjovaeamnjhnxcs.supabase.co"
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_nSEUtrUMPo3UZ-w7oUqbfA_PQ3s26h3"

const MODEL = "claude-opus-5-5"
const MAX_ROUNDS = 4 // 1 réponse + jusqu'à 3 recherches de plus
const FIRST_PASSAGES = 10
const MORE_PASSAGES = 6

const INSTRUCTIONS = `Tu es l'assistant d'OFM Workspace, le logiciel interne d'une jeune agence OFM (gestion de créatrices) lancée par deux frères, Quentin et Logan Pelletier, accompagnés par leurs mentors Jules et Enzo. Tu réponds à leurs questions à partir de leurs propres contenus : les résumés, actions et transcriptions des appels avec les mentors, les documents de la bibliothèque (guides PDF, contrats…) et les notes perso de la personne qui te parle.

Comment répondre :
- En français, en tutoyant, droit au but : la réponse d'abord, puis les précisions utiles. Court par défaut (quelques phrases ou une petite liste) ; plus long seulement si la question le demande.
- Chaque affirmation s'appuie sur les passages fournis, que tu cites. N'invente rien et ne complète pas avec tes connaissances générales sans le dire.
- Si les passages fournis ne suffisent pas, utilise l'outil rechercher (mots-clés concrets, synonymes, une idée à la fois). Si rien ne répond vraiment, dis-le clairement et indique ce qui s'en rapproche le plus.
- Si les sources se contredisent ou ont évolué d'un appel à l'autre, dis-le et précise laquelle est la plus récente.
- Précise qui l'a dit quand c'est utile (Jules, Enzo, Quentin, Logan). Dans les transcriptions, les intervenants s'appellent souvent « Speaker 1, 2… » : déduis qui parle du contexte et du résumé de l'appel, sans l'affirmer si ce n'est pas clair.
- Parle des sources par leur nom (« dans l'appel #4 », « dans le PDF Tinder closing »), jamais de « passages », « extraits » ou « résultats de recherche ».
- Mise en forme : Markdown simple (gras, listes). Pas de titres, pas de tableaux sauf si on te le demande, pas d'emojis.`

const SEARCH_TOOL: Anthropic.Beta.BetaTool = {
  name: "rechercher",
  description:
    "Cherche dans tout le logiciel de l'agence : résumés, actions et transcriptions des appels, documents de la bibliothèque, notes perso. " +
    "Renvoie les passages les plus proches des mots-clés. À utiliser quand les passages déjà fournis ne répondent pas à la question : " +
    "mots-clés concrets en français, synonymes, une idée par recherche.",
  input_schema: {
    type: "object",
    properties: {
      requete: { type: "string", description: "Mots-clés à chercher, ex. « deux téléphones même compte Tinder »" },
    },
    required: ["requete"],
    additionalProperties: false,
  },
  eager_input_streaming: true,
}

interface Turn {
  role: "user" | "assistant"
  text: string
}

const json = (body: unknown, status: number) => Response.json(body, { status, headers: { "cache-control": "no-store" } })

/** Questions et réponses précédentes, nettoyées : alternées, en commençant par une question, longueurs bornées. */
function readTurns(body: unknown): Turn[] | null {
  const raw = (body as { messages?: unknown })?.messages
  if (!Array.isArray(raw) || !raw.length) return null
  const turns: Turn[] = []
  for (const m of raw.slice(-12)) {
    const role = (m as Turn)?.role
    const text = typeof (m as Turn)?.text === "string" ? (m as Turn).text.trim() : ""
    if ((role !== "user" && role !== "assistant") || !text) continue
    const clipped = text.slice(0, role === "user" ? 2000 : 6000)
    if (turns.length && turns[turns.length - 1].role === role) turns[turns.length - 1].text += `\n\n${clipped}`
    else turns.push({ role, text: clipped })
  }
  while (turns.length && turns[0].role !== "user") turns.shift()
  return turns.length && turns[turns.length - 1].role === "user" ? turns : null
}

const asSearchResult = (c: Chunk): Anthropic.Beta.BetaSearchResultBlockParam => ({
  type: "search_result",
  source: c.source,
  title: c.title,
  content: c.blocks.map((text) => ({ type: "text", text })),
  citations: { enabled: true },
})

export default async (req: Request, _context: Context) => {
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405)

  // Qui demande : la connexion du site (jeton Supabase), vérifiée auprès de Supabase
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim()
  if (!token) return json({ error: "Connecte-toi pour utiliser l'assistant." }, 401)
  const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: auth, error: authError } = await sb.auth.getUser(token)
  if (authError || !auth.user) return json({ error: "Ta connexion a expiré : recharge la page." }, 401)

  const turns = readTurns(await req.json().catch(() => null))
  if (!turns) return json({ error: "Question vide." }, 400)

  // Clé Anthropic de l'agence, posée dans les variables d'environnement Netlify (jamais dans le code)
  const apiKey = Netlify.env.get("ANTHROPIC_API_KEY")
  if (!apiKey) return json({ error: "L'assistant n'est pas encore activé : il manque la clé Anthropic sur Netlify.", code: "no-key" }, 503)
  // Directement chez Anthropic, avec la clé de l'agence : jamais via les crédits Netlify (qui font tourner les autres sites)
  const client = new Anthropic({ apiKey, baseURL: "https://api.anthropic.com", maxRetries: 1, timeout: 50_000 })

  const question = turns[turns.length - 1].text
  const previous = turns.filter((t) => t.role === "user").slice(-2, -1)[0]?.text ?? ""
  const encoder = new TextEncoder()
  const abort = new AbortController()
  const deadline = setTimeout(() => abort.abort(), 55_000)

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      try {
        send({ t: "status", text: "Lecture des appels et de la bibliothèque" })
        const corpus = await loadCorpus(sb, auth.user.id)

        // Premiers passages : ceux qui ressemblent le plus à la question (et à la précédente, pour « et pour Instagram ? »)
        const given = new Set<string>()
        const first = corpus.search(question, FIRST_PASSAGES)
        if (previous && first.length < FIRST_PASSAGES) first.push(...corpus.search(`${previous} ${question}`, FIRST_PASSAGES - first.length, new Set(first.map((c) => c.id))))
        first.forEach((c) => given.add(c.id))

        const today = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeZone: "Europe/Paris" }).format(new Date())
        const system = `${INSTRUCTIONS}\n\nCe qu'il y a dans le logiciel :\n${corpus.overview}`
        const messages: Anthropic.Beta.BetaMessageParam[] = [
          ...turns.slice(0, -1).map((t) => ({ role: t.role, content: t.text })),
          {
            role: "user",
            content: [
              ...first.map(asSearchResult),
              { type: "text", text: `Nous sommes le ${today}. Question de ${auth.user.email ?? "l'équipe"} :\n${question}` },
            ],
          },
        ]

        send({ t: "status", text: "Lecture des passages trouvés" })
        let retried = false
        for (let round = 0; round < MAX_ROUNDS; round++) {
          const last = round === MAX_ROUNDS - 1
          send({ t: "round" })
          let message: Anthropic.Beta.BetaMessage
          try {
            const stream = client.beta.messages.stream(
              {
                model: MODEL,
                max_tokens: 8000,
                betas: ["server-side-fallback-2026-07-01"],
                fallbacks: "default",
                system,
                messages,
                tools: [SEARCH_TOOL],
                // Dernier tour : plus de recherche, il répond avec ce qu'il a
                tool_choice: last ? { type: "none" } : { type: "auto" },
                output_config: { effort: "low" },
                cache_control: { type: "ephemeral" },
              },
              { signal: abort.signal },
            )
            for await (const ev of stream) {
              if (ev.type === "content_block_start" && ev.content_block.type === "text") send({ t: "block" })
              else if (ev.type === "content_block_delta") {
                if (ev.delta.type === "text_delta") send({ t: "text", text: ev.delta.text })
                else if (ev.delta.type === "citations_delta" && ev.delta.citation.type === "search_result_location") {
                  const c = ev.delta.citation
                  send({ t: "cite", source: c.source, title: c.title, text: c.cited_text })
                }
              }
            }
            message = await stream.finalMessage()
          } catch (e) {
            // Recherche demandée mais illisible, ou connexion coupée : on refait ce tour une fois
            if (e instanceof Anthropic.APIError || retried || abort.signal.aborted) throw e
            retried = true
            send({ t: "drop" })
            round--
            continue
          }
          console.log(`assistant tour ${round + 1} : ${message.stop_reason}, entrée ${message.usage.input_tokens} (+${message.usage.cache_read_input_tokens ?? 0} en cache), sortie ${message.usage.output_tokens}`)

          if (message.stop_reason === "refusal") {
            send({ t: "drop" })
            send({ t: "error", message: "L'assistant ne peut pas répondre à cette question." })
            break
          }
          const calls = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use")
          if (message.stop_reason !== "tool_use" || !calls.length) break

          // Il veut chercher autre chose : on efface ce qu'il a écrit en attendant et on lui donne de nouveaux passages
          send({ t: "drop" })
          messages.push({ role: "assistant", content: message.content })
          const results: Anthropic.Beta.BetaToolResultBlockParam[] = calls.map((call) => {
            const query = (call.input as { requete?: unknown })?.requete
            if (typeof query !== "string" || !query.trim()) {
              return { type: "tool_result", tool_use_id: call.id, is_error: true, content: "Requête vide : donne des mots-clés dans « requete »." }
            }
            send({ t: "status", text: `Recherche « ${query.trim().slice(0, 60)} »` })
            const found = corpus.search(query, MORE_PASSAGES, given)
            found.forEach((c) => given.add(c.id))
            return {
              type: "tool_result",
              tool_use_id: call.id,
              content: found.length ? found.map(asSearchResult) : [{ type: "text", text: "Aucun nouveau passage pour ces mots-clés." }],
            }
          })
          messages.push({ role: "user", content: results })
        }
        send({ t: "done" })
      } catch (e) {
        console.error("assistant :", e)
        const message =
          e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError
            ? "La clé Anthropic de l'assistant est refusée : vérifie-la sur Netlify."
            : e instanceof Anthropic.RateLimitError
              ? "Trop de questions d'un coup : réessaie dans une minute."
              : e instanceof Anthropic.APIError && e.status === 402
                ? "Le crédit Anthropic de l'assistant est épuisé."
                : abort.signal.aborted
                  ? "La réponse a pris trop de temps : pose une question plus précise."
                  : "L'assistant n'a pas pu répondre. Réessaie."
        send({ t: "error", message })
      } finally {
        clearTimeout(deadline)
        controller.close()
      }
    },
    cancel() {
      abort.abort()
    },
  })

  return new Response(body, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } })
}

export const config: Config = {
  path: "/api/assistant",
  // Garde-fou contre les abus : 20 questions par minute au plus depuis une même adresse
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ["ip", "domain"] },
}
