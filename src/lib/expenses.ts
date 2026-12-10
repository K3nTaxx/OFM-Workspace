// Calculs de la page Dépenses : montants en centimes (jamais de virgule flottante), soldes, qui doit quoi à qui.
import { TEAM } from "../data/team"
import type { Expense } from "../data/types"
import { fmt } from "./format"

export const MEMBERS = TEAM.map((m) => ({ id: m.id as string, name: m.name as string }))
export const memberName = (id: string) => MEMBERS.find((m) => m.id === id)?.name ?? id

const euroFormat = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" })
const euroShort = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 })

/** 1050 → « 10,50 € » ; `short` arrondit à l'euro (graphiques). */
export const euros = (cents: number, short = false) => (short ? euroShort : euroFormat).format(cents / 100)

/** « 10 », « 10,5 », « 10.50 », « 1 250,00 € » → centimes ; null si ce n'est pas un montant positif. */
export function parseAmount(text: string): number | null {
  const clean = text.replace(/[\s  €]/g, "").replace(",", ".")
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null
  const cents = Math.round(Number(clean) * 100)
  return cents > 0 && cents < 100_000_000 ? cents : null
}

/** Centimes → texte modifiable dans un champ : 1050 → « 10,50 », 1000 → « 10 ». */
export const amountText = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace(".", ","))

/** Part de chacun d'une dépense, au centime près (le centime restant va au premier, dans l'ordre de l'équipe). */
export function shares(e: Expense): Map<string, number> {
  const people = MEMBERS.map((m) => m.id).filter((id) => e.forWhom.includes(id))
  const out = new Map<string, number>()
  if (!people.length) return out
  const base = Math.floor(e.amountCents / people.length)
  let rest = e.amountCents - base * people.length
  for (const id of people) {
    out.set(id, base + (rest > 0 ? 1 : 0))
    rest--
  }
  return out
}

/** Solde de chacun : positif = on lui doit de l'argent, négatif = il en doit. Remboursements compris. */
export function balances(expenses: Expense[]): Map<string, number> {
  const out = new Map(MEMBERS.map((m) => [m.id, 0]))
  for (const e of expenses) {
    out.set(e.paidBy, (out.get(e.paidBy) ?? 0) + e.amountCents)
    for (const [id, part] of shares(e)) out.set(id, (out.get(id) ?? 0) - part)
  }
  return out
}

export interface Debt {
  from: string
  to: string
  cents: number
}

/** Qui doit combien à qui, avec le moins de virements possible. */
export function debts(expenses: Expense[]): Debt[] {
  const owe = [...balances(expenses)].filter(([, v]) => v < 0).map(([id, v]) => ({ id, v: -v }))
  const get = [...balances(expenses)].filter(([, v]) => v > 0).map(([id, v]) => ({ id, v }))
  owe.sort((a, b) => b.v - a.v)
  get.sort((a, b) => b.v - a.v)
  const out: Debt[] = []
  let i = 0
  let j = 0
  while (i < owe.length && j < get.length) {
    const cents = Math.min(owe[i].v, get[j].v)
    if (cents > 0) out.push({ from: owe[i].id, to: get[j].id, cents })
    owe[i].v -= cents
    get[j].v -= cents
    if (!owe[i].v) i++
    if (!get[j].v) j++
  }
  return out
}

/** Ce que chacun a payé de sa poche (dépenses seulement, sans les remboursements). */
export function paidBy(expenses: Expense[]): Map<string, number> {
  const out = new Map(MEMBERS.map((m) => [m.id, 0]))
  for (const e of expenses) if (e.kind === "expense") out.set(e.paidBy, (out.get(e.paidBy) ?? 0) + e.amountCents)
  return out
}

/** Ce que chaque dépense a réellement coûté à chacun (sa part), sans les remboursements. */
export function consumedBy(expenses: Expense[]): Map<string, number> {
  const out = new Map(MEMBERS.map((m) => [m.id, 0]))
  for (const e of expenses) if (e.kind === "expense") for (const [id, part] of shares(e)) out.set(id, (out.get(id) ?? 0) + part)
  return out
}

export const totalSpent = (expenses: Expense[]) => expenses.reduce((s, e) => s + (e.kind === "expense" ? e.amountCents : 0), 0)

/** Effet d'une ligne sur le solde de `me` : + on me doit plus, − je dois plus. */
export function effectFor(e: Expense, me: string) {
  return (e.paidBy === me ? e.amountCents : 0) - (shares(e).get(me) ?? 0)
}

export const monthKey = (d: string) => d.slice(0, 7)
export const monthName = (key: string, pattern = "LLLL yyyy") => {
  const label = fmt(`${key}-15`, pattern)
  return label.charAt(0).toUpperCase() + label.slice(1)
}

/** Les n derniers mois (le mois en cours compris), du plus ancien au plus récent. */
export function lastMonths(n = 6) {
  const now = new Date()
  return Array.from({ length: n }, (_, i) => fmt(new Date(now.getFullYear(), now.getMonth() - (n - 1 - i), 15), "yyyy-MM"))
}

/** Dépenses rangées par mois, du plus récent au plus ancien. */
export function byMonth(expenses: Expense[]): [string, Expense[]][] {
  const map = new Map<string, Expense[]>()
  for (const e of expenses) map.set(monthKey(e.date), [...(map.get(monthKey(e.date)) ?? []), e])
  return [...map].sort((a, b) => b[0].localeCompare(a[0]))
}

/** Une touche du clavier de montant (téléphone) : chiffre, « , » ou « back ». Au plus 6 chiffres et 2 décimales. */
export function pressKey(amount: string, key: string): string {
  if (key === "back") return amount.slice(0, -1)
  const [whole, decimals] = amount.split(",")
  if (key === ",") return decimals === undefined ? `${amount || "0"},` : amount
  if (decimals !== undefined) return decimals.length < 2 ? amount + key : amount
  if (whole === "0") return key
  return whole.length < 6 ? amount + key : amount
}
