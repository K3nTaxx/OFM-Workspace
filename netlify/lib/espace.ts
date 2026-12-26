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
  // « Closer une fille » ou « la meuf » parlent de la méthode, pas de nos profils : les fiches restent de côté
  leads: /\b(profils? outreach|nos profils|(?<!des |aux )(?:filles|meufs|nanas)|quelle (?:fille|meuf|nana)|pistes?|leads?|prospects?|outreach|candidates?|nos modeles?|notre modele|nouvelles? modeles?|relanc\w*|closees?|sign(?:e|ee|es|ees)|partantes?|potentiels?|sans suite|chez enzo|envoy\w+ a enzo)\b/,
  // « On doit relancer » n'est pas une dette ; « il me doit », « qui doit combien » et « je dois à Logan », si
  money: /\b(depens\w*|rembours\w*|argent|(?:me|te|lui|nous) doi[ts]|doi[ts] (?:a|combien|encore|quelque chose)|combien (?:je|tu|on|il|quentin|logan) (?:me |te |lui )?doi[ts]|euros?|pay\w*|cout\w*|prix|budget|solde|achat\w*|achet\w*|frais|abonnement\w*)\b|€/,
  calendar: /\b(calendrier|planning|agenda|prochains?|rendez vous|rdv|prevus?|(?:^|c ?est )quand|quand est|dates?|dernier appel|derniers appels)\b/,
  todo: /\b(a faire|reste\w*|taches?|actions?|todo|to do|on doit|je dois|doit on|dois je)\b/,
}

export function buildSpace(input: { leads: LeadRow[]; expenses: ExpenseRow[]; calls: CallRow[]; notes: NoteRow[] }): Space {
  const today = fmt(new Date(), "yyyy-MM-dd")
  const leads = input.leads.map(toLead)
  const expenses = input.expenses.map(toExpense).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  const upcoming = input.calls.filter((c) => c.status === "planned" && c.date >= today).length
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

    const nameIn = (text: string) => leads.filter((l) => l.name.length > 1 && text.includes(` ${fold(l.name).replace(/[^a-z0-9]+/g, " ").trim()} `))
    const named = nameIn(q)
    const aboutLeads = all || ABOUT.leads.test(q)
    // « Et elle, elle habite où ? » : la fille dont on vient de parler
    if (!named.length && !aboutLeads && /\b(elles?|lui|sa|son|ses)\b/.test(q)) named.push(...nameIn(around).slice(0, 4))
    if (aboutLeads) out.push(leadList(leads))
    const detailed = [...new Set([...named, ...(aboutLeads ? urgent : [])])].slice(0, MAX_CARDS)
    out.push(...detailed.map((l) => cards.get(l.id)!))

    if (all || ABOUT.money.test(q)) out.push(expenseList(expenses))
    if (all || ABOUT.calendar.test(q)) out.push(calendar(input.calls, today))
    if (all || ABOUT.todo.test(q)) out.push(...todo(input.calls, input.notes))
    return out
  }

  const older = expenses.slice(MAX_EXPENSES).map(expenseLine)
  return {
    overview: [
      `Profils outreach (filles rencontrées sur Tinder) : ${leadCounts(leads)}.`,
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
