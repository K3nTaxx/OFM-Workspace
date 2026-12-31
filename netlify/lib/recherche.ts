/**
 * Recherche de l'assistant : tout ce que l'équipe a dans le logiciel (résumés, actions et transcriptions des appels,
 * documents de la bibliothèque, profils outreach, dépenses, notes perso de la personne connectée), découpé en passages
 * et indexé (BM25, en français). Lu avec la connexion de la personne : les règles de la base s'appliquent (ses notes à
 * elle seule). Les listes du moment (qui relancer, qui doit combien, prochain appel) viennent d'espace.ts.
 */
import type { SupabaseClient } from "@supabase/supabase-js"
import { fmt } from "../../src/lib/format.ts"
import { buildSpace, EXPENSE_COLUMNS, LEAD_COLUMNS, type ExpenseRow, type LeadRow, type ModelAccessRow, type ModelRow, type ModelTaskRow, type Space } from "./espace.ts"

export type ChunkKind = "resume" | "actions" | "transcription" | "document" | "note" | "profil" | "depenses" | "calendrier"

export interface Chunk {
  id: string
  /** Où ouvrir le passage dans le logiciel (chemin de l'application). */
  source: string
  /** Titre lu par le modèle (avec le contexte : appel, date, catégorie, page…). */
  title: string
  kind: ChunkKind
  /** Morceaux citables, dans l'ordre (une ligne de transcription, un paragraphe…). */
  blocks: string[]
}

export interface Corpus {
  chunks: Chunk[]
  /** Ce qui existe dans le logiciel, en quelques lignes (pour le modèle). */
  overview: string
  search: (query: string, limit: number, exclude?: Set<string>) => Chunk[]
  /** Listes à jour (profils, dépenses, calendrier, à faire) dont la question parle. */
  live: Space["live"]
}

export interface CallRow {
  id: string
  number: number
  title: string
  date: string
  time: string | null
  duration_min: number | null
  participants: string[] | null
  themes: string[] | null
  summary: { markdown?: string } | null
  actions: { text: string; owner?: string; done?: boolean }[] | null
  transcript: { path?: string } | null
  status: string
  updated_at: string
}
interface DocRow {
  id: string
  title: string
  kind: string
  file_name: string | null
  category_id: string | null
  call_id: string | null
  url: string | null
  source: string | null
}
export interface NoteRow {
  id: string
  title: string
  blocks: { type?: string; text?: string; done?: boolean }[] | null
  updated_at: string
}

/* ---------------- Découpage ---------------- */

const MAX_CHUNK = 1800

const frDate = (iso: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-")
  return `${d}/${m}/${y}`
}

/** Texte lisible : sans la syntaxe Markdown (puces, gras, titres). */
const plain = (line: string) =>
  line
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")
    .replace(/^#+\s*/, "")
    .replace(/\*\*|__/g, "")
    .replace(/`/g, "")
    .trim()

/** Coupe une ligne trop longue en morceaux d'environ `size` caractères, sur les fins de phrase. */
function splitLong(line: string, size = 600): string[] {
  if (line.length <= size * 1.4) return [line]
  const out: string[] = []
  let cur = ""
  for (const sentence of line.match(/[^.!?…]+[.!?…]*\s*/g) ?? [line]) {
    if (cur && cur.length + sentence.length > size) {
      out.push(cur.trim())
      cur = ""
    }
    cur += sentence
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

/** Regroupe des morceaux en passages d'au plus MAX_CHUNK caractères (avec `overlap` morceaux repris d'un passage à l'autre). */
function pack(blocks: string[], overlap = 0, max = MAX_CHUNK): string[][] {
  const groups: string[][] = []
  let cur: string[] = []
  let len = 0
  for (const b of blocks) {
    if (cur.length && len + b.length > max) {
      groups.push(cur)
      cur = overlap ? cur.slice(-overlap) : []
      len = cur.reduce((n, x) => n + x.length, 0)
    }
    cur.push(b)
    len += b.length
  }
  if (cur.length) groups.push(cur)
  return groups
}

/** Lignes d'un PDF (coupées au milieu des phrases) recollées en paragraphes. */
function paragraphs(page: string): string[] {
  const out: string[] = []
  let cur = ""
  for (const raw of page.split("\n")) {
    const line = raw.trim()
    if (!line) {
      if (cur) out.push(cur)
      cur = ""
      continue
    }
    cur = cur ? `${cur} ${line}` : line
    if (cur.length >= 450 || (cur.length >= 200 && /[.!?:…]$/.test(line))) {
      out.push(cur)
      cur = ""
    }
  }
  if (cur) out.push(cur)
  return out.flatMap((p) => splitLong(p))
}

function callLabel(c: CallRow) {
  const who = (c.participants ?? []).join(", ")
  return `Appel #${c.number} « ${c.title.replace(/^APPEL #\d+\s*/i, "")} » du ${frDate(c.date)}${who ? ` (avec ${who})` : ""}`
}

function callChunks(c: CallRow, transcript: string | null): Chunk[] {
  const chunks: Chunk[] = []
  const label = callLabel(c)
  const base = `/appels/${c.id}`

  // Résumé : une partie par titre « ## … »
  const md = c.summary?.markdown ?? ""
  let heading = ""
  let lines: string[] = []
  const flush = () => {
    const blocks = lines.map(plain).filter(Boolean).flatMap((l) => splitLong(l))
    pack(blocks).forEach((group, i) =>
      chunks.push({
        id: `${c.id}:r:${chunks.length}:${i}`,
        source: base,
        title: `${label} — Résumé${heading ? `, partie « ${heading} »` : ""}`,
        kind: "resume",
        blocks: group,
      }),
    )
    lines = []
  }
  for (const line of md.split("\n")) {
    const h = line.match(/^#{1,3}\s+(.+)$/)
    if (h) {
      flush()
      heading = plain(h[1])
    } else if (line.trim()) lines.push(line)
  }
  flush()

  // Actions à faire
  const actions = (c.actions ?? []).filter((a) => a.text?.trim())
  if (actions.length) {
    pack(actions.map((a) => `${a.text.trim()}${a.owner ? ` (${a.owner})` : ""}${a.done ? " — fait" : ""}`)).forEach((group, i) =>
      chunks.push({ id: `${c.id}:a:${i}`, source: `${base}?onglet=actions`, title: `${label} — Actions à faire`, kind: "actions", blocks: group }),
    )
  }

  // Transcription : fenêtres de répliques, avec deux répliques reprises d'une fenêtre à l'autre
  if (transcript) {
    const replies = transcript
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .flatMap((l) => splitLong(l, 700))
    pack(replies, 2, 1600).forEach((group, i) =>
      chunks.push({
        id: `${c.id}:t:${i}`,
        source: `${base}?onglet=transcription`,
        title: `${label} — Transcription`,
        kind: "transcription",
        blocks: group,
      }),
    )
  }
  return chunks
}

function docChunks(d: DocRow, category: string | null, pages: string[] | null): Chunk[] {
  const kindName: Record<string, string> = { pdf: "PDF", image: "image", video: "vidéo", link: "lien", text: "texte", other: "fichier" }
  const label = `Document « ${d.title} » (bibliothèque${category ? `, dossier ${category}` : ""}, ${kindName[d.kind] ?? "fichier"})`
  const isPdf = d.kind === "pdf"
  if (pages?.some((p) => p.trim())) {
    return pages.flatMap((page, n) =>
      pack(paragraphs(page)).map((group, i) => ({
        id: `${d.id}:p${n}:${i}`,
        source: isPdf ? `/bibliotheque?doc=${d.id}&page=${n + 1}` : `/bibliotheque?doc=${d.id}`,
        title: isPdf ? `${label} — page ${n + 1}` : label,
        kind: "document" as const,
        blocks: group,
      })),
    )
  }
  // Image, vidéo, lien : cherchés par leur titre seulement
  const blocks = [d.title, d.file_name ? `Fichier : ${d.file_name}` : "", d.url ? `Adresse : ${d.url}` : "", d.source ? `Source : ${d.source}` : ""].filter(Boolean)
  return [{ id: `${d.id}:0`, source: `/bibliotheque?doc=${d.id}`, title: `${label} — contenu non lisible, seul le titre est connu`, kind: "document", blocks }]
}

function noteChunks(n: NoteRow): Chunk[] {
  const blocks = (n.blocks ?? [])
    .filter((b) => b.text?.trim())
    .flatMap((b) => splitLong(`${b.type === "check" ? (b.done ? "[fait] " : "[à faire] ") : ""}${b.text!.trim()}`))
  const title = n.title.trim() || blocks[0]?.slice(0, 60) || "Sans titre"
  return pack(blocks).map((group, i) => ({
    id: `${n.id}:${i}`,
    source: `/notes?note=${n.id}`,
    title: `Note perso « ${title} » (modifiée le ${frDate(n.updated_at)})`,
    kind: "note" as const,
    blocks: group,
  }))
}

/* ---------------- Index BM25 (français) ---------------- */

const STOP = new Set(
  (
    "a ai aie as au aux avec avez avons c ca car ce ceci cela celle celles celui ces cet cette ceux chez comme comment d dans de des donc du " +
    "elle elles en encore est et etaient etait ete etre eu eux fait faire faut il ils j je l la le les leur leurs lui m ma mais me meme mes " +
    "moi mon n ne ni nos notre nous on ont ou par pas peu peut peux plus pour pourquoi qu quand que quel quelle quels qui quoi s sa sans se " +
    "ses si son sont sous suis sur t ta te tes toi ton tous tout toute toutes tres tu un une va vais vas vers voila vos votre vous y " +
    "alors aussi bah ben bon bref oui non ouais genre truc trucs voir vraiment juste deja ok euh hein"
  ).split(" "),
)
const SUFFIXES = [
  "issements", "issement", "atrices", "ements", "ations", "ateurs", "atrice", "ement", "ation", "ateur", "euses", "ments",
  "iques", "ables", "istes", "ances", "ences", "euse", "eurs", "ment", "ions", "ique", "able", "iste", "ance", "ence",
  "eur", "ion", "ees", "es", "ee", "er", "ez", "e", "s", "x",
]

function stem(w: string) {
  if (w.length <= 4 || /^\d+$/.test(w)) return w
  for (const s of SUFFIXES) if (w.endsWith(s) && w.length - s.length >= 4) return w.slice(0, -s.length)
  return w
}

export function terms(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, " ")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem)
}

function buildSearch(chunks: Chunk[]) {
  const docs = chunks.map((c) => {
    const tf = new Map<string, number>()
    const words = [...terms(c.title), ...terms(c.blocks.join(" "))]
    for (const w of words) tf.set(w, (tf.get(w) ?? 0) + 1)
    return { tf, len: words.length }
  })
  const df = new Map<string, number>()
  for (const d of docs) for (const w of d.tf.keys()) df.set(w, (df.get(w) ?? 0) + 1)
  const N = docs.length || 1
  const avg = docs.reduce((n, d) => n + d.len, 0) / N || 1
  const k1 = 1.2
  const b = 0.75

  return (query: string, limit: number, exclude?: Set<string>) => {
    const q = [...new Set(terms(query))]
    if (!q.length) return []
    const scored: { c: Chunk; s: number }[] = []
    docs.forEach((d, i) => {
      if (exclude?.has(chunks[i].id)) return
      let s = 0
      let hits = 0
      for (const w of q) {
        const f = d.tf.get(w)
        if (!f) continue
        hits++
        const idf = Math.log(1 + (N - df.get(w)! + 0.5) / (df.get(w)! + 0.5))
        s += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / avg))
      }
      // Un passage qui contient plusieurs des mots cherchés passe devant celui qui en répète un seul
      if (s > 0) scored.push({ c: chunks[i], s: s * (1 + 0.25 * (hits - 1)) })
    })
    scored.sort((x, y) => y.s - x.s)
    // Pas plus de 3 passages d'un même endroit (une transcription entière ne doit pas tout prendre)
    const perSource = new Map<string, number>()
    const out: Chunk[] = []
    for (const { c } of scored) {
      const n = perSource.get(c.source) ?? 0
      if (n >= 3) continue
      perSource.set(c.source, n + 1)
      out.push(c)
      if (out.length >= limit) break
    }
    return out
  }
}

/* ---------------- Chargement (avec mémoire entre deux questions) ---------------- */

const transcripts = new Map<string, string>()
const texts = new Map<string, { at: string; pages: string[] }>()
const built = new Map<string, { sig: string; corpus: Corpus }>()

function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message)
  return res.data as T
}

/** Les modèles signées, sans rien de sensible : ni identifiant, ni code, ni limites, ni contenus, ni messages, ni revenus. */
async function loadModels(sb: SupabaseClient) {
  const [models, access, tasks, toWatch, unread, limits] = await Promise.all([
    sb.from("models").select("id,name,signed_on,adult_checked_at,created_at").order("created_at"),
    sb.from("model_private").select("model_id,activated_at,blocked_at,steps"),
    sb.from("model_tasks").select("model_id,kind,title,due,time,status,created_by").neq("status", "declined"),
    sb.from("model_files").select("model_id").eq("purpose", "content").eq("status", "new"),
    sb.from("model_messages").select("model_id").eq("author", "model").is("read_at", null),
    sb.from("model_limits").select("model_id"),
  ])
  return {
    models: must<ModelRow[]>(models),
    access: must<ModelAccessRow[]>(access),
    tasks: must<ModelTaskRow[]>(tasks),
    toWatch: must<{ model_id: string }[]>(toWatch),
    unread: must<{ model_id: string }[]>(unread),
    limits: must<{ model_id: string }[]>(limits),
  }
}

export async function loadCorpus(sb: SupabaseClient, userId: string): Promise<Corpus> {
  const [[calls, docs, categories, notes, textRows, leads, expenses], models] = await Promise.all([Promise.all([
    sb.from("calls").select("id,number,title,date,time,duration_min,participants,themes,summary,actions,transcript,status,updated_at").order("number"),
    sb.from("documents").select("id,title,kind,file_name,category_id,call_id,url,source").order("created_at"),
    sb.from("categories").select("id,name"),
    sb.from("notes").select("id,title,blocks,updated_at"),
    sb.from("document_texts").select("document_id,extracted_at"),
    sb.from("leads").select(LEAD_COLUMNS).order("created_at"),
    sb.from("expenses").select(EXPENSE_COLUMNS).order("date"),
  ]).then(([a, b, c, d, e, f, g]) => [
    must<CallRow[]>(a),
    must<DocRow[]>(b),
    must<{ id: string; name: string }[]>(c),
    must<NoteRow[]>(d),
    must<{ document_id: string; extracted_at: string }[]>(e),
    must<LeadRow[]>(f),
    must<ExpenseRow[]>(g),
  ] as const), loadModels(sb)])

  // Textes des documents et transcriptions pas encore en mémoire
  const missing = textRows.filter((t) => texts.get(t.document_id)?.at !== t.extracted_at).map((t) => t.document_id)
  if (missing.length) {
    for (const row of must<{ document_id: string; pages: string[]; extracted_at: string }[]>(
      await sb.from("document_texts").select("document_id,pages,extracted_at").in("document_id", missing),
    ))
      texts.set(row.document_id, { at: row.extracted_at, pages: row.pages })
  }
  await Promise.all(
    calls
      .map((c) => c.transcript?.path)
      .filter((p): p is string => !!p && !transcripts.has(p))
      .map(async (path) => {
        const { data } = await sb.storage.from("files").download(path)
        if (data) transcripts.set(path, await data.text())
      }),
  )

  const sig = JSON.stringify([
    calls.map((c) => [c.id, c.updated_at]),
    docs.map((d) => [d.id, d.title, d.category_id]),
    textRows.map((t) => [t.document_id, t.extracted_at]),
    notes.map((n) => [n.id, n.updated_at]),
    categories.map((c) => [c.id, c.name]),
    leads.map((l) => [l.id, l.updated_at, l.stage]),
    expenses.map((e) => [e.id, e.updated_at]),
    models,
    // « À relancer », « dans 3 jours »… changent avec la date
    fmt(new Date(), "yyyy-MM-dd"),
  ])
  const cached = built.get(userId)
  if (cached?.sig === sig) return cached.corpus

  const catName = new Map(categories.map((c) => [c.id, c.name]))
  const space = buildSpace({ leads, expenses, calls, notes, models })
  const chunks = [
    ...space.chunks,
    ...calls.flatMap((c) => callChunks(c, c.transcript?.path ? (transcripts.get(c.transcript.path) ?? null) : null)),
    ...docs.flatMap((d) => docChunks(d, d.category_id ? (catName.get(d.category_id) ?? null) : null, texts.get(d.id)?.pages ?? null)),
    ...notes.flatMap(noteChunks),
  ]

  const overview = [
    space.overview,
    "",
    `Appels (${calls.length}) :`,
    ...calls.map(
      (c) =>
        `- ${callLabel(c)}${c.status === "planned" ? " — à venir" : ""}${(c.themes ?? []).length ? ` ; thèmes : ${c.themes!.join(", ")}` : ""}${c.transcript?.path ? "" : " ; pas de transcription"}`,
    ),
    "",
    `Bibliothèque (${docs.length} documents) :`,
    ...docs.map((d) => `- « ${d.title} » (${d.category_id ? (catName.get(d.category_id) ?? "sans dossier") : "sans dossier"}, ${d.kind}${texts.has(d.id) ? "" : ", contenu non lisible"})`),
    "",
    `Notes perso de la personne connectée (${notes.length}) :`,
    ...notes.map((n) => `- « ${n.title.trim() || "Sans titre"} »`),
  ].join("\n")

  const corpus: Corpus = { chunks, overview, search: buildSearch(chunks), live: space.live }
  built.set(userId, { sig, corpus })
  return corpus
}
