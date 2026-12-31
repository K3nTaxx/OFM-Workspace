/**
 * Assistant du logiciel : répond aux questions à partir de tout ce qu'il y a dans OFM Workspace (appels, calendrier,
 * profils outreach, bibliothèque, dépenses, notes), en citant ses sources. Appelé par la page Assistant (POST
 * /api/assistant), avec la connexion Supabase de la personne : rien n'est lisible sans être connecté, et chacun ne
 * voit que ses propres notes.
 *
 * Modèle : Google Gemini, palier gratuit (clé GEMINI_API_KEY dans les variables Netlify ; GEMINI_MODEL pour en
 * changer), ou Mistral si seule MISTRAL_API_KEY est posée (voir netlify/lib/llm.ts).
 *
 * Réponse en flux, une ligne JSON par événement :
 *   { t: "status", text }                 où en est l'assistant (lecture, rédaction…)
 *   { t: "found", items }                 les sources qu'il lit (affichées pendant l'attente)
 *   { t: "block" } / { t: "text", text }   nouveau morceau de réponse / suite du texte
 *   { t: "cite", source, title, text }     source du morceau en cours (chemin dans le logiciel + passage exact)
 *   { t: "done" } / { t: "error", message, code }   code « busy » : Google saturé, la page réessaie toute seule
 *
 * Avec { mode: "title", question, answer } : renvoie { title }, un titre court pour l'historique des conversations.
 */
import type { Config, Context } from "@netlify/functions"
import { createClient } from "@supabase/supabase-js"
import { createCiteParser } from "../lib/citations.ts"
import { LlmError, pickProvider, streamChat, type ChatMessage } from "../lib/llm.ts"
import { loadCorpus, type Chunk } from "../lib/recherche.ts"

// Valeurs publiques (les mêmes que dans netlify.toml, que les fonctions ne voient pas)
const SUPABASE_URL = "https://hpoascjovaeamnjhnxcs.supabase.co"
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_nSEUtrUMPo3UZ-w7oUqbfA_PQ3s26h3"

const PASSAGES = 14

// « Aujourd'hui », « à relancer », « dans 3 jours » : à l'heure de la France (le serveur est réglé sur l'heure UTC)
process.env.TZ = "Europe/Paris"

const INSTRUCTIONS = `Tu es l'assistant d'OFM Workspace, le logiciel interne d'une jeune agence OFM (gestion de créatrices) lancée par deux frères, Quentin et Logan Pelletier, accompagnés par leurs mentors Jules et Enzo. Tu réponds à leurs questions à partir de tout ce qu'il y a dans leur logiciel : les résumés, actions et transcriptions des appels avec les mentors, le calendrier des appels, les profils outreach (les filles rencontrées sur Tinder et où elles en sont : en discussion, à envoyer à Enzo, envoyées à Enzo, signées, sans suite), les modèles signées (leur arrivée, leurs rendez-vous, ce qui attend une réponse), les documents de la bibliothèque (guides PDF, contrats…), les dépenses partagées entre les deux frères et les notes perso de la personne qui te parle.

À chaque question, tu reçois des passages numérotés [1], [2]… tirés de ces contenus.

Comment répondre :
- En français, en tutoyant, droit au but : la réponse d'abord, puis les précisions utiles. Court par défaut (quelques phrases ou une petite liste) ; plus long seulement si la question le demande.
- Appuie chaque information sur les passages : écris le numéro du passage entre crochets juste après la phrase ou l'élément de liste qui l'utilise, par exemple « Il ne faut pas swiper à deux en même temps [3]. » ou « … [1][4]. ». Uniquement des numéros de la liste reçue. Pas de liste de sources à la fin : le logiciel l'affiche tout seul.
- N'invente rien et ne complète pas avec tes connaissances générales sans le dire clairement. Si les passages ne répondent pas vraiment, dis-le et indique ce qui s'en rapproche le plus.
- Les listes marquées « à jour » (profils outreach, modèles, dépenses, calendrier, à faire) montrent l'état du logiciel en ce moment : elles font foi pour qui relancer, qui doit combien, le prochain appel ou ce qu'il reste à faire, avant ce qui s'est dit dans un vieil appel. Reprends leurs montants, leurs dates et leurs étapes tels quels, sans refaire le calcul. Quand on te demande qui ou combien, donne tout le monde, pas seulement des exemples.
- Pour une fille précise, appuie-toi sur sa fiche. Ne déduis rien sur elle qui n'y est pas écrit, et ne propose pas de relancer celles qui sont « sans suite ».
- Si on te demande d'écrire quelque chose (message de relance, plan de la semaine, questions pour un appel), écris-le, en t'appuyant sur la fiche et sur leur méthode ; reste honnête : aucun chiffre inventé, aucune pression.
- Si les sources se contredisent ou ont évolué d'un appel à l'autre, dis-le et précise laquelle est la plus récente.
- Précise qui l'a dit quand c'est utile (Jules, Enzo, Quentin, Logan). Dans les transcriptions, les intervenants s'appellent souvent « Speaker 1, 2… » : déduis qui parle du contexte et du résumé de l'appel, sans l'affirmer si ce n'est pas clair.
- Parle des sources par leur nom (« dans l'appel #4 », « dans le PDF Tinder closing »), jamais de « passages » ni d'« extraits ».
- Mise en forme : Markdown simple (gras, listes). Pas de titres, pas de tableaux sauf si on te le demande, pas d'emojis.`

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

/** Raison technique courte, affichée sous l'erreur pour savoir quoi corriger (jamais la clé). */
const detail = (e: unknown) => {
  const text = e instanceof Error ? e.message : String(e)
  return text ? ` (${text.replace(/\s+/g, " ").slice(0, 220)})` : ""
}

const asPassage = (c: Chunk, i: number) => `[${i + 1}] ${c.title}\n${c.blocks.join("\n")}`

/** Titre de conversation : quelques mots qui disent de quoi elle parle (pour l'historique). */
async function title(provider: NonNullable<ReturnType<typeof pickProvider>>, input: { question?: unknown; answer?: unknown }) {
  const question = typeof input.question === "string" ? input.question.trim().slice(0, 800) : ""
  const answer = typeof input.answer === "string" ? input.answer.trim().slice(0, 600) : ""
  if (!question) return json({ error: "Question vide." }, 400)
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), 9_000)
  let text = ""
  try {
    await streamChat({
      provider,
      signal: abort.signal,
      deadline: Date.now() + 8_500,
      maxTokens: 400,
      onText: (t) => (text += t),
      messages: [
        {
          role: "system",
          content:
            "Tu donnes un titre à une conversation, pour une liste d'historique. Contexte : logiciel interne d'une agence OFM (gestion de créatrices) ; « closer » une fille veut dire la convaincre de rejoindre l'agence, la prospection se fait sur Tinder et Instagram, Jules et Enzo sont les mentors. 2 à 6 mots en français, comme un titre de note : le sujet précis, pas une phrase. Majuscule au premier mot seulement, sans guillemets, sans point final, sans emoji. Réponds uniquement le titre.",
        },
        { role: "user", content: `Question : ${question}${answer ? `\n\nDébut de la réponse : ${answer}` : ""}` },
      ],
    })
  } catch {
    return json({ error: "Pas de titre pour l'instant." }, 503)
  } finally {
    clearTimeout(timer)
  }
  const clean = text
    .split("\n")[0]
    .replace(/^(titre\s*:\s*)/i, "")
    .replace(/[«»"*_#`]/g, "")
    .replace(/[\s.!?…:;,]+$/u, "")
    .trim()
    .slice(0, 60)
  return clean ? json({ title: clean.charAt(0).toUpperCase() + clean.slice(1) }, 200) : json({ error: "Pas de titre." }, 503)
}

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
  // Un compte modèle est connecté lui aussi : seule l'équipe passe
  if ((await sb.rpc("is_team")).data !== true) return json({ error: "Réservé à l'équipe." }, 403)

  const started = Date.now()
  const input = await req.json().catch(() => null)

  // Clé de l'IA (Google Gemini, gratuite), posée dans les variables d'environnement Netlify (jamais dans le code)
  const provider = pickProvider((name) => Netlify.env.get(name))
  if (!provider) return json({ error: "L'assistant n'est pas encore activé : il manque la clé Gemini (GEMINI_API_KEY) sur Netlify.", code: "no-key" }, 503)

  if ((input as { mode?: string })?.mode === "title") return title(provider, input as { question?: unknown; answer?: unknown })

  const turns = readTurns(input)
  if (!turns) return json({ error: "Question vide." }, 400)

  const question = turns[turns.length - 1].text
  const previous = turns.filter((t) => t.role === "user").slice(-2, -1)[0]?.text ?? ""
  const encoder = new TextEncoder()
  const abort = new AbortController()
  // Netlify coupe la fonction vers 30 s : on s'arrête avant, avec un message
  const deadline = setTimeout(() => abort.abort(), 26_000)

  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: Record<string, unknown>) => controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
      try {
        send({ t: "status", text: "Recherche dans tout le logiciel" })
        const corpus = await loadCorpus(sb, auth.user.id)

        // Les listes du moment dont la question parle, puis les passages qui lui ressemblent le plus (et à la
        // question précédente, pour « et pour Instagram ? »)
        const answer = turns.findLast((t) => t.role === "assistant")?.text ?? ""
        const passages = corpus.live(question, `${previous} ${answer}`)
        const total = passages.length + PASSAGES
        const taken = () => new Set(passages.map((c) => c.id))
        passages.push(...corpus.search(question, PASSAGES, taken()))
        if (previous && passages.length < total) passages.push(...corpus.search(`${previous} ${question}`, total - passages.length, taken()))

        const today = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeZone: "Europe/Paris" }).format(new Date())
        const messages: ChatMessage[] = [
          { role: "system", content: `${INSTRUCTIONS}\n\nCe qu'il y a dans le logiciel :\n${corpus.overview}` },
          ...turns.slice(0, -1).map((t) => ({ role: t.role, content: t.text })),
          {
            role: "user",
            content:
              (passages.length ? `Passages trouvés :\n\n${passages.map(asPassage).join("\n\n")}` : "Aucun passage ne correspond à cette question.") +
              `\n\n---\nNous sommes le ${today}. Question de ${auth.user.email ?? "l'équipe"} :\n${question}`,
          },
        ]

        // Les sources lues, une fois chacune (affichées pendant que l'IA écrit)
        const seen = new Set<string>()
        const found = passages
          .filter((c) => !seen.has(c.title.split(" — ")[0]) && seen.add(c.title.split(" — ")[0]))
          .slice(0, 6)
          .map((c) => ({ source: c.source, title: c.title }))
        if (found.length) send({ t: "found", items: found })

        send({ t: "status", text: "Rédaction de la réponse" })
        const events = {
          block: () => send({ t: "block" }),
          text: (text: string) => send({ t: "text", text }),
          cite: (source: string, title: string, text: string) => send({ t: "cite", source, title, text }),
        }
        let parser = createCiteParser(passages, events)
        send({ t: "round" })
        send({ t: "block" })
        await streamChat({
          provider,
          messages,
          signal: abort.signal,
          // Netlify coupe la fonction vers 30 s : plus de nouvel essai après 24 s
          deadline: started + 24_000,
          onText: (text) => parser.push(text),
          // Visible seulement dans les échanges réseau, pour comprendre un échec
          onTrace: (line) => send({ t: "trace", text: line }),
          // Réponse coupée en route : la page efface ce début, un autre modèle reprend de zéro
          onRestart: () => {
            send({ t: "drop" })
            parser = createCiteParser(passages, events)
            send({ t: "block" })
          },
        })
        parser.end()
        send({ t: "done" })
      } catch (e) {
        console.error("assistant :", e instanceof Error ? e.message : e)
        const status = e instanceof LlmError ? e.status : 0
        // Google saturé ou trop lent : la page réessaie d'elle-même (le quota épuisé, lui, ne revient pas tout de suite)
        const busy = status >= 500 || abort.signal.aborted || /trop lent|vide|coupée/.test(e instanceof Error ? e.message : "")
        const message =
          status === 401 || (e instanceof LlmError && /api.?key/i.test(e.message))
            ? `La clé ${provider.name} de l'assistant est refusée : vérifie ${provider.keyEnv} sur Netlify.`
            : status === 402
              ? `Le compte ${provider.name} n'a pas d'accès gratuit à l'API : utilise plutôt une clé Gemini (GEMINI_API_KEY).`
              : status === 429
              ? "Le quota gratuit de l'IA est atteint pour l'instant : réessaie dans une minute (ou demain si ça dure)."
              : busy
                ? "L'IA gratuite de Google est saturée en ce moment : réessaie dans une minute."
                : `L'assistant n'a pas pu répondre. Réessaie.${detail(e)}`
        send({ t: "error", message, ...(busy ? { code: "busy" } : {}) })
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
