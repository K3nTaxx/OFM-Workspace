// Ce qui ne change pas d'une modèle à l'autre : la liste des limites, les libellés, les étapes d'arrivée, les calculs.
import type { TagColor } from "../data/types"
import type { FileStatus, LimitValue, Model, ModelAccess, ModelFile, ModelPayment, ModelsData, ModelTask, TaskKind } from "./types"

export interface LimitInfo {
  key: string
  label: string
  hint?: string
}

/** Les niveaux 1 à 5 viennent du document « Faire une série de contenu ». */
export const LIMIT_GROUPS: { title: string; items: LimitInfo[] }[] = [
  {
    title: "Contenus",
    items: [
      { key: "level1", label: "Photos classiques", hint: "Niveau 1 : mise en valeur, rien de sexuel" },
      { key: "level2", label: "Lingerie", hint: "Niveau 2 : sexy et suggestif" },
      { key: "level3", label: "Nu", hint: "Niveau 3" },
      { key: "level4", label: "Vidéos explicites, seule", hint: "Niveau 4" },
      { key: "level5", label: "Vidéos très explicites", hint: "Niveau 5" },
      { key: "partner", label: "Avec un partenaire" },
      { key: "custom", label: "Demandes personnalisées", hint: "Un abonné demande un contenu précis" },
      { key: "live", label: "Lives et appels vidéo" },
    ],
  },
  {
    title: "Anonymat",
    items: [
      { key: "face", label: "Mon visage visible" },
      { key: "marks", label: "Mes tatouages ou signes reconnaissables" },
      { key: "firstname", label: "Mon vrai prénom" },
      { key: "city", label: "Ma ville ou ma région" },
      { key: "france", label: "Compte visible depuis la France" },
    ],
  },
  {
    title: "Compte et réseaux",
    items: [
      { key: "chat", label: "L'équipe répond aux abonnés à ma place" },
      { key: "socials", label: "Extraits sur Instagram et TikTok" },
      { key: "reddit", label: "Extraits sur X et Reddit" },
    ],
  },
]

export const LIMITS = LIMIT_GROUPS.flatMap((g) => g.items)
export const limitLabel = (key: string | null) => LIMITS.find((l) => l.key === key)?.label ?? null
/** Les types de contenu qu'on peut demander. */
export const CONTENT_TYPES = LIMIT_GROUPS[0].items

export const LIMIT_VALUES: { value: LimitValue; label: string; short: string; color: TagColor }[] = [
  { value: "yes", label: "Oui", short: "Oui", color: "green" },
  { value: "talk", label: "À discuter", short: "À voir", color: "yellow" },
  { value: "no", label: "Non", short: "Non", color: "red" },
]
export const limitValue = (v?: LimitValue | null) => LIMIT_VALUES.find((x) => x.value === v) ?? null

export const TASK_KINDS: { value: TaskKind; label: string }[] = [
  { value: "content", label: "Contenu" },
  { value: "todo", label: "Tâche" },
  { value: "event", label: "Rendez-vous" },
]
export const taskKind = (k: TaskKind) => TASK_KINDS.find((x) => x.value === k)!.label

/** Le même état, dit à l'équipe et dit à la modèle. */
const FILE_STATUS: Record<FileStatus, { team: string; her: string; color: TagColor }> = {
  new: { team: "À regarder", her: "Envoyé", color: "blue" },
  ask: { team: "En attente", her: "Ton accord ?", color: "orange" },
  ok: { team: "Validé", her: "Validé", color: "green" },
  redo: { team: "À refaire", her: "À refaire", color: "yellow" },
  published: { team: "Publié", her: "Publié", color: "purple" },
  withdrawn: { team: "Retiré", her: "Retiré", color: "red" },
}

/** Soumis par l'équipe et refusé par elle : rien à refaire, c'est non. */
export const isRefused = (f: Pick<ModelFile, "status" | "addedBy">) => f.status === "redo" && f.addedBy !== "model"
export const statusOf = (f: Pick<ModelFile, "status" | "addedBy">) => (isRefused(f) ? { team: "Elle a dit non", her: "Refusé", color: "red" as TagColor } : FILE_STATUS[f.status])

export const PLATFORMS = ["OnlyFans", "MYM", "Autre"]

/** Le nom d'un auteur (« quentin » → « Quentin »). Écrit ici pour que l'espace modèle n'embarque pas les comptes de l'équipe. */
export const authorName = (id: string) => id.charAt(0).toUpperCase() + id.slice(1)

export const byDue = (a: ModelTask, b: ModelTask) =>
  (a.due ?? "9999").localeCompare(b.due ?? "9999") || (a.time ?? "99").localeCompare(b.time ?? "99") || a.createdAt.localeCompare(b.createdAt)

export const share = (p: Pick<ModelPayment, "netCents" | "agencyPct">) => {
  const agency = Math.round((p.netCents * p.agencyPct) / 100)
  return { agency, hers: p.netCents - agency }
}

export const euros = (cents: number) => (cents / 100).toLocaleString("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: cents % 100 ? 2 : 0 })

/** Tout ce qui concerne une modèle. */
export function dossier(data: ModelsData, id: string) {
  const of = <T extends { modelId: string }>(rows: T[]) => rows.filter((r) => r.modelId === id)
  return {
    access: data.access.find((a) => a.modelId === id) ?? null,
    limits: of(data.limits),
    tasks: of(data.tasks).sort(byDue),
    contents: of(data.files).filter((f) => f.purpose === "content"),
    documents: of(data.files).filter((f) => f.purpose === "document"),
    messages: of(data.messages),
    payments: of(data.payments).sort((a, b) => b.month.localeCompare(a.month)),
  }
}
export type Dossier = ReturnType<typeof dossier>

export interface Step {
  key: string
  label: string
  done: boolean
  /** Cochée à la main par l'équipe ; sinon elle se coche toute seule. */
  manual?: boolean
}

/** L'arrivée d'une modèle, dans l'ordre du document d'onboarding, avec ce qu'il faut avant le premier contenu. */
export function arrival(model: Model, d: Dossier): Step[] {
  const steps = d.access?.steps ?? {}
  return [
    { key: "welcome", label: "Message de bienvenue", done: !!steps.welcome, manual: true },
    { key: "access", label: "Elle a ouvert son espace", done: !!d.access?.activatedAt },
    { key: "group", label: "Groupe avec vous deux", done: !!steps.group, manual: true },
    { key: "call", label: "Appel pour caler ses créneaux", done: !!steps.call, manual: true },
    { key: "adult", label: "Majorité vérifiée", done: !!model.adultCheckedAt },
    { key: "contract", label: "Contrat signé", done: !!model.signedOn },
    { key: "limits", label: "Ses limites remplies", done: d.limits.length >= LIMITS.length },
  ]
}

export interface Alert {
  key: string
  text: string
  section: Section
  count?: number
}

export type Section = "apercu" | "contenus" | "taches" | "messages" | "limites" | "revenus" | "dossier"

const count = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`

/** Ce qui attend l'équipe pour cette modèle, du plus important au moins important. */
export function alerts(model: Model, d: Dossier): Alert[] {
  const out: Alert[] = []
  const takeDown = d.contents.filter((f) => f.status === "withdrawn" && f.wasPublished && !f.seenAt)
  if (takeDown.length) out.push({ key: "down", text: count(takeDown.length, "contenu publié à retirer", "contenus publiés à retirer"), section: "contenus", count: takeDown.length })
  const unread = d.messages.filter((m) => m.author === "model" && !m.readAt).length
  if (unread) out.push({ key: "msg", text: count(unread, "message non lu", "messages non lus"), section: "messages", count: unread })
  if (!model.adultCheckedAt && d.documents.some((f) => f.docType === "identity" && f.path)) out.push({ key: "id", text: "Pièce d'identité à vérifier", section: "dossier", count: 1 })
  const fresh = d.contents.filter((f) => f.status === "new").length
  if (fresh) out.push({ key: "new", text: count(fresh, "contenu à regarder", "contenus à regarder"), section: "contenus", count: fresh })
  return out
}

export const pendingCount = (model: Model, d: Dossier) => alerts(model, d).reduce((n, a) => n + (a.count ?? 0), 0)

export interface Event {
  key: string
  at: string
  text: string
  by: string
  section: Section
}

/** Le fil : ce qui s'est passé entre elle et l'équipe, reconstitué depuis les dates. Les envois d'un même moment sont regroupés. */
export function timeline(d: Dossier, name: string): Event[] {
  const out: Event[] = []
  const add = (key: string, at: string | null, by: string, text: string, section: Section) => at && out.push({ key, at, by, text, section })

  const sent = [...d.contents].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  let group: ModelFile[] = []
  const flush = () => {
    if (!group.length) return
    const last = group.at(-1)!
    const mine = last.addedBy !== "model"
    add(`f-${last.id}`, last.createdAt, last.addedBy, `${mine ? authorName(last.addedBy) : name} a ${mine ? "soumis" : "envoyé"} ${count(group.length, "contenu", "contenus")}`, "contenus")
    group = []
  }
  for (const f of sent) {
    const prev = group.at(-1)
    if (prev && (prev.addedBy !== f.addedBy || Date.parse(f.createdAt) - Date.parse(prev.createdAt) > 3_600_000)) flush()
    group.push(f)
    if (f.status === "withdrawn") add(`w-${f.id}`, f.answeredAt, "model", `${name} a retiré « ${f.name} »`, "contenus")
    else if (f.addedBy !== "model" && f.answeredAt) add(`a-${f.id}`, f.answeredAt, "model", `${name} ${f.status === "redo" ? "n'est pas d'accord pour" : "est d'accord pour"} « ${f.name} »`, "contenus")
  }
  flush()
  for (const f of d.documents) add(`d-${f.id}`, f.createdAt, f.addedBy, `${f.addedBy === "model" ? name : authorName(f.addedBy)} a ajouté « ${f.name} »`, "dossier")
  for (const t of d.tasks) {
    if (t.createdBy === "model") add(`p-${t.id}`, t.createdAt, "model", `${name} propose « ${t.title} »`, "taches")
    if (t.answeredAt) add(`t-${t.id}`, t.answeredAt, "model", `${name} ${t.status === "declined" ? "a dit non à" : t.kind === "event" ? "a confirmé" : "a fait"} « ${t.title} »`, "taches")
  }
  for (const l of d.limits)
    if (l.previous && l.previous !== l.value) add(`l-${l.key}`, l.updatedAt, "model", `${limitLabel(l.key)} : ${limitValue(l.previous)!.label.toLowerCase()} → ${limitValue(l.value)!.label.toLowerCase()}`, "limites")
  if (d.access?.activatedAt) add("open", d.access.activatedAt, "model", `${name} a ouvert son espace`, "apercu")
  return out.sort((a, b) => b.at.localeCompare(a.at))
}

export const spaceUrl = () => `${window.location.origin}/espace`

/** Le lien ouvre son espace directement : l'identifiant et le code sont après le « # », que le navigateur n'envoie à aucun serveur. */
export const accessLink = (a: Pick<ModelAccess, "login" | "code">) => `${spaceUrl()}#${a.login}.${a.code}`

export const accessMessage = (name: string, a: Pick<ModelAccess, "login" | "code">) =>
  `Coucou ${name} ! Voici ton espace à toi. Ouvre ce lien et choisis ton mot de passe :\n${accessLink(a)}\n\nPour te reconnecter plus tard : ${spaceUrl()}\nTon identifiant : ${a.login}`

export const accessState = (a: ModelAccess | null): { label: string; tone: "ok" | "wait" | "off" } => {
  if (!a?.login) return { label: "Pas d'accès", tone: "off" }
  if (a.blockedAt) return { label: "Accès coupé", tone: "off" }
  if (a.activatedAt) return { label: "Espace ouvert", tone: "ok" }
  if (a.codeExpiresAt && Date.parse(a.codeExpiresAt) < Date.now()) return { label: "Code expiré", tone: "off" }
  return { label: "Accès à envoyer", tone: "wait" }
}
