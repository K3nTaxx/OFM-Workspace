/**
 * Ce qui bouge tous les jours dans le logiciel, pour l'assistant : profils outreach, dépenses, calendrier et choses à
 * faire. Contrairement aux appels et aux documents (cherchés par mots), ces listes sont données entières quand la
 * question en parle : « qui relancer ? » ou « qui doit combien à qui ? » demandent de tout voir, pas un passage.
 * Mêmes calculs que les pages du site (src/lib/leads.ts et src/lib/expenses.ts) : l'assistant dit ce que l'écran affiche.
 */
import { differenceInCalendarDays, parseISO } from "date-fns"
import type { Expense, Lead } from "../../src/data/types.ts"
import { byMonth, debts, euros, memberName, monthName, paidBy, shares, totalSpent } from "../../src/lib/expenses.ts"
import { fmt, longDay, parseDay } from "../../src/lib/format.ts"
import { CLOSER, experienceInfo, LOST, STAGES, stageInfo, waiting } from "../../src/lib/leads.ts"
import { LIMITS } from "../../src/models/catalog.ts"
import type { CallRow, Chunk, NoteRow } from "./recherche.ts"

/** Ligne de la table « leads » / « expenses », telle que la base la renvoie. */
export interface LeadRow {
  id: string
  name: string
  age: number | null
  city: string | null
  job: string | null
  insta: string | null
  experience: Lead["experience"]
  starred: boolean
  notes: string | null
  owner: string | null
  stage: Lead["stage"]
  stage_at: string
  history: Lead["history"] | null
  created_by: string | null
  created_at: string
  updated_at: string
}
export interface ExpenseRow {
  id: string
  kind: Expense["kind"]
  amount_cents: number
  label: string | null
  paid_by: string
  for_whom: string[] | null
  date: string
  created_at: string
  updated_at: string
}

export const LEAD_COLUMNS = "id,name,age,city,job,insta,experience,starred,notes,owner,stage,stage_at,history,created_by,created_at,updated_at"
export const EXPENSE_COLUMNS = "id,kind,amount_cents,label,paid_by,for_whom,date,created_at,updated_at"

/**
 * Où en est chaque modèle signée. Seulement l'organisation : ni ses limites, ni ses contenus, ni ses messages, ni ses
 * revenus, ni ses identifiants ne partent vers l'IA (rien de tout ça n'est demandé à la base, voir `recherche.ts`).
 */
export interface ModelRow {
  id: string
  name: string
  signed_on: string | null
  adult_checked_at: string | null
  created_at: string
}
export interface ModelAccessRow {
  model_id: string
  activated_at: string | null
  blocked_at: string | null
  steps: Record<string, string> | null
}
export interface ModelTaskRow {
  model_id: string
  kind: "content" | "todo" | "event"
  title: string
  due: string | null
  time: string | null
  status: "open" | "done" | "declined"
  created_by: string
}
export interface ModelsInput {
  models: ModelRow[]
  access: ModelAccessRow[]
  tasks: ModelTaskRow[]
  /** Une ligne par contenu à regarder, par message non lu, par limite remplie : on ne compte que les lignes. */
  toWatch: { model_id: string }[]
  unread: { model_id: string }[]
  limits: { model_id: string }[]
}

export interface Space {
  /** Quelques chiffres sans aucun nom, toujours donnés au modèle. */
  overview: string
  /** Fiches et vieilles dépenses, cherchées par mots comme le reste. */
  chunks: Chunk[]
  /** Listes à jour et fiches dont la question parle (`context` : question précédente et dernière réponse, pour « et elle ? »). */
  live: (question: string, context?: string) => Chunk[]
}

/** Au-delà, une liste ne rentre plus dans une question : le reste se trouve par la recherche. */
const MAX_LEADS = 120
const MAX_CARDS = 12
const MAX_EXPENSES = 60
const MAX_CALLS = 40
const MAX_TODO = 60

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, " ")

const day = (d: string) => fmt(d, "dd/MM/yyyy")
const days = (n: number) => (n <= 0 ? "aujourd'hui" : n === 1 ? "hier" : `il y a ${n} jours`)
const since = (iso: string) => Math.max(0, differenceInCalendarDays(new Date(), parseISO(iso)))

/* ---------------- Profils outreach ---------------- */

const toLead = (r: LeadRow): Lead => ({
  id: r.id,
  name: r.name.trim(),
  age: r.age,
  city: r.city,
  job: r.job,
  insta: r.insta,
  experience: r.experience,
  starred: r.starred,
  notes: r.notes ?? "",
  owner: r.owner,
  stage: r.stage,
  stageAt: r.stage_at,
  history: r.history ?? [],
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const followed = (l: Lead) => l.stage !== "signed" && l.stage !== "lost"

/** « Envoyées à Enzo depuis le 25/12/2026 (hier) ; à relancer, rien de neuf depuis le … » */
function status(l: Lead) {
  const step = `étape « ${stageInfo(l.stage).label} » depuis le ${day(l.stageAt)} (${days(since(l.stageAt))})`
  if (!followed(l)) return step
  const quiet = `dernière nouvelle ${days(since(l.updatedAt))}`
  if (!waiting(l).late) return `${step}, ${quiet}, pas encore à relancer`
  return `${step}, ${quiet} : ${l.stage === "ready" ? `À ENVOYER à ${CLOSER}` : "À RELANCER"}`
}

function leadCard(l: Lead): Chunk {
  const facts = [
    `${l.name}${l.age ? `, ${l.age} ans` : ""}`,
    l.city && `habite ${l.city}`,
    l.job && `métier : ${l.job}`,
    l.insta && `Insta : @${l.insta}`,
    experienceInfo(l.experience)?.tag ?? "OnlyFans : pas encore demandé",
    l.starred && "marquée « fort potentiel »",
  ].filter(Boolean)
  const steps = l.history.map((h) => `${stageInfo(h.stage).label} le ${day(h.at)}${h.by ? ` (${memberName(h.by)})` : ""}`)
  return {
    id: `lead:${l.id}`,
    source: `/profils?profil=${l.id}`,
    title: `Profil outreach « ${l.name} »`,
    kind: "profil",
    blocks: [
      facts.join(", "),
      `Suivi : ${status(l)}${l.owner ? ` ; c'est ${memberName(l.owner)} qui lui parle` : ""}`,
      ...(steps.length > 1 ? [`Parcours : ${steps.join(" → ")}`] : []),
      ...l.notes
        .split("\n")
        .map((n) => n.trim())
        .filter(Boolean),
    ],
  }
}

const leadCounts = (leads: Lead[]) =>
  leads.length
    ? `${leads.length} au total : ${[...STAGES, LOST].map((s) => `${leads.filter((l) => l.stage === s.id).length} « ${s.label} »`).join(", ")}`
    : "aucun pour l'instant"

function leadList(leads: Lead[]): Chunk {
  const order = [...STAGES.map((s) => s.id), LOST.id]
  const sorted = [...leads].sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage) || Number(b.starred) - Number(a.starred) || a.updatedAt.localeCompare(b.updatedAt))
  return {
    id: "live:leads",
    source: "/profils",
    title: "Profils outreach — la liste complète, à jour",
    kind: "profil",
    blocks: [
      `Profils outreach : ${leadCounts(leads)}`,
      ...sorted
        .slice(0, MAX_LEADS)
        .map((l) => [l.name, l.age && `${l.age} ans`, l.city, l.job, l.starred && "fort potentiel", l.owner && `suivie par ${memberName(l.owner)}`].filter(Boolean).join(", ") + ` : ${status(l)}`),
    ],
  }
}

/* ---------------- Dépenses ---------------- */

const toExpense = (r: ExpenseRow): Expense => ({
  id: r.id,
  kind: r.kind,
  amountCents: r.amount_cents,
  label: r.label,
  paidBy: r.paid_by,
  forWhom: r.for_whom ?? [],
  date: r.date,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

const balanceText = (expenses: Expense[]) => {
  const due = debts(expenses)
  return due.length ? due.map((d) => `${memberName(d.from)} doit ${euros(d.cents)} à ${memberName(d.to)}`).join(", ") : "personne ne doit rien à personne, tout est réglé"
}

function expenseLine(e: Expense) {
  if (e.kind === "settlement") return `${day(e.date)} : remboursement, ${memberName(e.paidBy)} a rendu ${euros(e.amountCents)} à ${e.forWhom.map(memberName).join(" et ")}`
  const parts = [...shares(e)]
  const split = parts.length > 1 ? `partagé, ${parts.map(([id, cents]) => `${euros(cents)} pour ${memberName(id)}`).join(" et ")}` : `pour ${parts.map(([id]) => memberName(id)).join("")}`
  return `${day(e.date)} : ${e.label?.trim() || "dépense sans nom"}, ${euros(e.amountCents)}, payé par ${memberName(e.paidBy)} (${split})`
}

function expenseList(expenses: Expense[]): Chunk {
  const spent = expenses.filter((e) => e.kind === "expense")
  return {
    id: "live:expenses",
    source: "/depenses",
    title: "Dépenses — solde et historique, à jour",
    kind: "depenses",
    blocks: [
      `Solde actuel, remboursements compris : ${balanceText(expenses)}`,
      `Total dépensé depuis le début : ${euros(totalSpent(expenses))} en ${spent.length} dépense${spent.length > 1 ? "s" : ""}`,
      `Payé de sa poche, avant remboursements : ${[...paidBy(expenses)].map(([id, cents]) => `${memberName(id)} ${euros(cents)}`).join(", ")}`,
      ...(spent.length ? [`Total par mois : ${byMonth(spent).slice(0, 12).map(([key, list]) => `${monthName(key)} ${euros(totalSpent(list))}`).join(", ")}`] : []),
      ...expenses.slice(0, MAX_EXPENSES).map(expenseLine),
    ],
  }
}

/* ---------------- Modèles signées ---------------- */

const LIMITS_TOTAL = LIMITS.length

function modelCard(m: ModelRow, input: ModelsInput, today: string): Chunk {
  const mine = <T extends { model_id: string }>(rows: T[]) => rows.filter((r) => r.model_id === m.id)
  const a = mine(input.access)[0]
  const steps = a?.steps ?? {}
  const left = [
    !steps.welcome && "message de bienvenue",
    !a?.activated_at && "ouvrir son espace",
    !steps.group && "groupe avec Quentin et Logan",
    !steps.call && "appel pour caler ses créneaux",
    !m.adult_checked_at && "vérifier sa majorité",
    !m.signed_on && "contrat signé",
    mine(input.limits).length < LIMITS_TOTAL && "remplir ses limites",
  ].filter(Boolean)
  const tasks = mine(input.tasks)
  const when = (t: ModelTaskRow) => (t.due ? ` le ${day(t.due)}${t.time ? ` à ${t.time}` : ""}` : "")
  const open = tasks.filter((t) => t.status === "open" && t.kind !== "event")
  const events = tasks.filter((t) => t.kind === "event" && t.status !== "declined" && (t.due ?? "") >= today).sort((x, y) => x.due!.localeCompare(y.due!))
  // Le titre d'une demande de contenu peut dire ce qu'elle fait : on n'en donne que le nombre et la date
  const shoots = open.filter((t) => t.kind === "content")
  const watch = mine(input.toWatch).length
  const unread = mine(input.unread).length
  return {
    id: `live:model:${m.id}`,
    source: `/modeles?m=${m.id}`,
    title: `Modèle ${m.name.trim()} — son arrivée et ce qui attend, à jour`,
    kind: "profil",
    blocks: [
      `${m.name.trim()} est une modèle de l'agence depuis le ${day(m.signed_on ?? m.created_at)}. Son espace : ${a?.blocked_at ? "accès coupé" : a?.activated_at ? "ouvert" : "pas encore ouvert, message d'accès à lui envoyer"}`,
      left.length ? `Arrivée, il reste : ${left.join(", ")}` : "Arrivée : tout est fait",
      ...(watch ? [`${watch} contenu${watch > 1 ? "s" : ""} qu'elle a envoyé${watch > 1 ? "s" : ""} à regarder`] : []),
      ...(unread ? [`${unread} message${unread > 1 ? "s" : ""} d'elle pas encore lu${unread > 1 ? "s" : ""}`] : []),
      ...events.map((t) => `Rendez-vous${when(t)} : ${t.title.trim()}${t.status === "done" ? " (confirmé)" : t.created_by === "model" ? " (proposé par elle, à confirmer)" : " (elle n'a pas encore confirmé)"}`),
      ...open.filter((t) => t.kind === "todo").map((t) => `Tâche qu'elle a à faire${t.due ? `, pour${when(t)}` : ""}${t.due && t.due < today ? " (en retard)" : ""} : ${t.title.trim()}`),
      ...(shoots.length ? [`${shoots.length} demande${shoots.length > 1 ? "s" : ""} de contenu en cours${shoots.some((t) => t.due && t.due < today) ? ", dont une en retard" : ""}`] : []),
    ],
  }
}

/* ---------------- Calendrier et choses à faire ---------------- */

const callName = (c: CallRow) => `Appel #${c.number} « ${c.title.replace(/^APPEL #\d+\s*/i, "")} »`
const withPeople = (c: CallRow) => ((c.participants ?? []).length ? ` avec ${c.participants!.join(", ")}` : "")

function calendar(calls: CallRow[], today: string): Chunk {
  const planned = calls.filter((c) => c.status === "planned").sort((a, b) => a.date.localeCompare(b.date))
  const coming = planned.filter((c) => c.date >= today)
  const missed = planned.filter((c) => c.date < today)
  const done = calls.filter((c) => c.status !== "planned").sort((a, b) => b.date.localeCompare(a.date))
  const inDays = (d: string) => {
    const n = differenceInCalendarDays(parseDay(d), new Date())
    return n <= 0 ? "aujourd'hui" : n === 1 ? "demain" : `dans ${n} jours`
  }
  return {
    id: "live:calendar",
    source: "/appels?vue=calendrier",
    title: "Calendrier — appels prévus et passés, à jour",
    kind: "calendrier",
    blocks: [
      ...(coming.length ? coming.map((c) => `À venir : ${longDay(c.date)}${c.time ? ` à ${c.time}` : ""} (${inDays(c.date)}), ${callName(c)}${withPeople(c)}`) : ["À venir : aucun appel prévu dans le calendrier"]),
      ...missed.map((c) => `Prévu le ${day(c.date)}, date passée, pas encore de résumé : ${callName(c)}`),
      ...done.slice(0, MAX_CALLS).map((c) => `Passé : ${longDay(c.date)}${c.time ? ` à ${c.time}` : ""}, ${callName(c)}${withPeople(c)}${c.duration_min ? `, ${c.duration_min} min` : ""}`),
    ],
  }
}

function todo(calls: CallRow[], notes: NoteRow[]): Chunk[] {
  const all = calls.flatMap((c) => (c.actions ?? []).filter((a) => a.text?.trim()).map((a) => ({ c, a })))
  const open = all.filter(({ a }) => !a.done).sort((x, y) => y.c.number - x.c.number)
  return [
    {
      id: "live:todo",
      source: "/",
      title: "À faire — actions des appels pas encore cochées, à jour",
      kind: "actions",
      blocks: open.length
        ? open.slice(0, MAX_TODO).map(({ c, a }) => `Appel #${c.number} du ${day(c.date)} : ${a.text.trim()}${a.owner ? ` (${a.owner})` : ""}`)
        : [all.length ? `Les ${all.length} actions des appels sont toutes cochées : plus rien en attente de ce côté` : "Aucune action enregistrée dans les appels"],
    },
    ...notes
      .map((n) => ({ n, left: (n.blocks ?? []).filter((b) => b.type === "check" && !b.done && b.text?.trim()) }))
      .filter(({ left }) => left.length)
      .sort((a, b) => b.n.updated_at.localeCompare(a.n.updated_at))
      .slice(0, 4)
      .map(({ n, left }) => ({
        id: `live:note:${n.id}`,
        source: `/notes?note=${n.id}`,
        title: `Note perso « ${n.title.trim() || "Sans titre"} » — cases pas encore cochées`,
        kind: "note" as const,
        blocks: left.slice(0, 30).map((b) => b.text!.trim()),
      })),
  ]
}

/* ---------------- De quoi parle la question ---------------- */

const ABOUT = {
  /** Vue d'ensemble : tout est utile. */
  all: /\b(aujourd hui|cette semaine|ce mois|ce soir|demain|bilan|en est|situation|priorit\w+|urgent\w*|programme|fai[st]?\w* le point|avance\w*|oubli\w*)\b/,
  models: /\b(nos modeles?|notre modele|modeles? signees?|(?:son|leurs?|ses) espaces?|onboarding|arrivee)\b/,
  // « Closer une fille » ou « la meuf » parlent de la méthode, pas de nos profils : les fiches restent de côté
  leads: /\b(profils? outreach|nos profils|(?<!des |aux )(?:filles|meufs|nanas)|quelle (?:fille|meuf|nana)|pistes?|leads?|prospects?|outreach|candidates?|nos modeles?|notre modele|nouvelles? modeles?|relanc\w*|closees?|sign(?:e|ee|es|ees)|partantes?|potentiels?|sans suite|chez enzo|envoy\w+ a enzo)\b/,
  // « On doit relancer » n'est pas une dette ; « il me doit », « qui doit combien » et « je dois à Logan », si
  money: /\b(depens\w*|rembours\w*|argent|(?:me|te|lui|nous) doi[ts]|doi[ts] (?:a|combien|encore|quelque chose)|combien (?:je|tu|on|il|quentin|logan) (?:me |te |lui )?doi[ts]|euros?|pay\w*|cout\w*|prix|budget|solde|achat\w*|achet\w*|frais|abonnement\w*)\b|€/,
  calendar: /\b(calendrier|planning|agenda|prochains?|rendez vous|rdv|prevus?|(?:^|c ?est )quand|quand est|dates?|dernier appel|derniers appels)\b/,
  todo: /\b(a faire|reste\w*|taches?|actions?|todo|to do|on doit|je dois|doit on|dois je)\b/,
}

export function buildSpace(input: { leads: LeadRow[]; expenses: ExpenseRow[]; calls: CallRow[]; notes: NoteRow[]; models: ModelsInput }): Space {
  const today = fmt(new Date(), "yyyy-MM-dd")
  const leads = input.leads.map(toLead)
  const expenses = input.expenses.map(toExpense).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  const upcoming = input.calls.filter((c) => c.status === "planned" && c.date >= today).length
  const signed = input.models.models.map((m) => ({ name: m.name, card: modelCard(m, input.models, today) }))
  const cards = new Map(leads.map((l) => [l.id, leadCard(l)]))

  /** Sur qui répondre en détail : celles qu'on nomme, sinon les plus pressées d'abord. */
  const urgent = leads
    .filter(followed)
    .sort((a, b) => Number(waiting(b).late) - Number(waiting(a).late) || Number(b.starred) - Number(a.starred) || a.updatedAt.localeCompare(b.updatedAt))

  const live = (question: string, context = "") => {
    const q = ` ${fold(question).replace(/[^a-z0-9€]+/g, " ")} `
    const around = `${q}${fold(context).replace(/[^a-z0-9€]+/g, " ")} `
    const all = ABOUT.all.test(q)
    const out: Chunk[] = []

    const says = (text: string, name: string) => name.length > 1 && text.includes(` ${fold(name).replace(/[^a-z0-9]+/g, " ").trim()} `)
    const nameIn = (text: string) => leads.filter((l) => says(text, l.name))
    const named = nameIn(q)
    const aboutLeads = all || ABOUT.leads.test(q)
    // « Et elle, elle habite où ? » : la fille dont on vient de parler
    if (!named.length && !aboutLeads && /\b(elles?|lui|sa|son|ses)\b/.test(q)) named.push(...nameIn(around).slice(0, 4))
    if (aboutLeads) out.push(leadList(leads))
    const detailed = [...new Set([...named, ...(aboutLeads ? urgent : [])])].slice(0, MAX_CARDS)
    out.push(...detailed.map((l) => cards.get(l.id)!))

    const aboutModels = all || ABOUT.models.test(q) || ABOUT.calendar.test(q) || ABOUT.todo.test(q)
    const her = /\b(elles?|lui|sa|son|ses)\b/.test(q)
    out.push(...signed.filter((m) => aboutModels || says(q, m.name) || (her && says(around, m.name))).slice(0, MAX_CARDS).map((m) => m.card))

    if (all || ABOUT.money.test(q)) out.push(expenseList(expenses))
    if (all || ABOUT.calendar.test(q)) out.push(calendar(input.calls, today))
    if (all || ABOUT.todo.test(q)) out.push(...todo(input.calls, input.notes))
    return out
  }

  const older = expenses.slice(MAX_EXPENSES).map(expenseLine)
  return {
    overview: [
      `Profils outreach (filles rencontrées sur Tinder) : ${leadCounts(leads)}.`,
      `Nos modèles : ${signed.length ? `${signed.length} (${signed.map((m) => m.name.trim()).join(", ")})` : "aucune pour l'instant"}.`,
      `Dépenses : ${euros(totalSpent(expenses))} dépensés en tout ; ${balanceText(expenses)}.`,
      `Calendrier : ${upcoming ? `${upcoming} appel${upcoming > 1 ? "s" : ""} à venir` : "aucun appel prévu"}.`,
    ].join("\n"),
    chunks: [
      ...cards.values(),
      ...Array.from({ length: Math.ceil(older.length / 25) }, (_, i) => ({
        id: `expenses:${i}`,
        source: "/depenses",
        title: "Dépenses — historique plus ancien",
        kind: "depenses" as const,
        blocks: older.slice(i * 25, i * 25 + 25),
      })),
    ],
    live,
  }
}
