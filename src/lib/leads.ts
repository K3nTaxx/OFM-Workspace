// Profils (pistes Tinder) : les étapes, le passage de l'une à l'autre, les relances et la saisie en une ligne.
import { differenceInCalendarDays, parseISO } from "date-fns"
import type { Lead, LeadExperience, LeadInput, LeadStage, TagColor } from "../data/types"

/** Ceux qui prennent le relais une fois la fille partante. */
export const CLOSER = "Enzo"

export const MIN_AGE = 18

export interface StageInfo {
  id: LeadStage
  /** Titre de la colonne. */
  label: string
  /** Libellé court (accueil, téléphone). */
  short: string
  color: TagColor
  /** Affiché quand il n'y a personne à cette étape. */
  hint: string
  /** Le bouton qui fait avancer d'un cran. */
  next?: { to: LeadStage; label: string }
}

export const STAGES: StageInfo[] = [
  {
    id: "discussion",
    label: "En discussion",
    short: "Discussion",
    color: "blue",
    hint: "Les filles avec qui vous parlez sur Tinder",
    next: { to: "ready", label: "Partante" },
  },
  {
    id: "ready",
    label: `À envoyer à ${CLOSER}`,
    short: "À envoyer",
    color: "orange",
    hint: `Partantes, pas encore envoyées à ${CLOSER}`,
    next: { to: "sent", label: `Envoyer à ${CLOSER}` },
  },
  {
    id: "sent",
    label: `Envoyées à ${CLOSER}`,
    short: `Chez ${CLOSER}`,
    color: "purple",
    hint: `${CLOSER} leur parle et les appelle`,
    next: { to: "signed", label: "Closée" },
  },
  { id: "signed", label: "Nos modèles", short: "Closées", color: "green", hint: "Celles qui ont signé avec vous" },
]

export const LOST: StageInfo = { id: "lost", label: "Sans suite", short: "Sans suite", color: "gray", hint: "" }

export const stageInfo = (id: LeadStage) => STAGES.find((s) => s.id === id) ?? LOST
export const stageIndex = (id: LeadStage) => STAGES.findIndex((s) => s.id === id)

export const EXPERIENCES: { id: LeadExperience; label: string; tag: string; color: TagColor }[] = [
  { id: "never", label: "Jamais", tag: "Jamais fait d'OF", color: "gray" },
  { id: "before", label: "Déjà fait", tag: "A déjà fait de l'OF", color: "yellow" },
  { id: "current", label: "En fait", tag: "Fait de l'OF", color: "green" },
]

export const experienceInfo = (id?: LeadExperience | null) => EXPERIENCES.find((e) => e.id === id) ?? null

/** En cours : tout sauf les signées et les « sans suite ». */
export const inProgress = (leads: Lead[]) => leads.filter((l) => l.stage === "discussion" || l.stage === "ready" || l.stage === "sent")

/** Profils d'une étape : fort potentiel d'abord, puis les derniers arrivés. */
export const atStage = (leads: Lead[], stage: LeadStage) =>
  leads.filter((l) => l.stage === stage).sort((a, b) => Number(b.starred) - Number(a.starred) || b.stageAt.localeCompare(a.stageAt))

const MISTAKE_MS = 2 * 60_000

/**
 * Passe un profil à une autre étape, avec la date et l'auteur. Une erreur corrigée dans les deux minutes ne laisse pas
 * de trace : le parcours et la date d'origine reviennent.
 */
export function moveLead(lead: Lead, stage: LeadStage, by: string): LeadInput {
  if (lead.stage === stage) return {}
  const at = new Date().toISOString()
  let history = lead.history.length ? [...lead.history] : [{ stage: lead.stage, at: lead.stageAt, by: lead.createdBy }]
  const last = history[history.length - 1]
  if (history.length > 1 && Date.now() - parseISO(last.at).getTime() < MISTAKE_MS) {
    history = history.slice(0, -1)
    const before = history[history.length - 1]
    if (before.stage === stage) return { stage, stageAt: before.at, history }
  }
  return { stage, stageAt: at, history: [...history, { stage, at, by }] }
}

/** Au bout de combien de jours sans rien de neuf une piste mérite une relance. */
const LATE_AFTER: Partial<Record<LeadStage, number>> = { discussion: 4, ready: 1, sent: 4 }

/** Temps passé à l'étape, et s'il faut la relancer (aucune modification de la fiche depuis trop longtemps). */
export function waiting(lead: Lead): { text: string; late: boolean } {
  const now = new Date()
  const days = Math.max(0, differenceInCalendarDays(now, parseISO(lead.stageAt)))
  const quiet = Math.max(0, differenceInCalendarDays(now, parseISO(lead.updatedAt)))
  const limit = LATE_AFTER[lead.stage]
  const late = limit !== undefined && quiet >= limit
  const since = days === 0 ? "aujourd'hui" : days === 1 ? "hier" : `${days} j`
  if (!late) return { text: days < 2 ? since.charAt(0).toUpperCase() + since.slice(1) : `Depuis ${since}`, late }
  return { text: lead.stage === "ready" ? `Attend · ${quiet} j` : `À relancer · ${quiet} j`, late }
}

/** « @ines.mnt », « instagram.com/ines.mnt/ » → « ines.mnt » ; null si ce n'est pas un pseudo valable. */
export function cleanInsta(text: string): string | null {
  const t = text
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "")
    .replace(/[/?].*$/, "")
    .replace(/^@/, "")
  return /^[\w.]{1,30}$/.test(t) ? t : null
}

/** « de Chloé », « d'Inès ». */
export const ofName = (name: string) => (/^[aeiouyh]/i.test(name.normalize("NFD")) ? `d'${name}` : `de ${name}`)

export const instaUrl = (handle: string) => `https://www.instagram.com/${encodeURIComponent(handle)}/`

/** La fiche en quelques lignes, prête à coller à Enzo sur WhatsApp. */
export function leadMessage(l: Lead): string {
  const about = [l.name, l.age ? `${l.age} ans` : null, l.city, l.job].filter(Boolean).join(", ")
  const xp = experienceInfo(l.experience)
  return [about, l.insta ? `Insta : @${l.insta}` : null, xp?.tag, l.notes.trim() || null].filter(Boolean).join("\n")
}

// ---------- Saisie en une ligne : « Inès 23 Lille esthéticienne @ines.mnt », dans n'importe quel ordre ----------

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()

const CITIES = new Set(
  `Paris,Marseille,Lyon,Toulouse,Nice,Nantes,Montpellier,Strasbourg,Bordeaux,Lille,Rennes,Reims,Toulon,Saint-Étienne,Le Havre,Grenoble,Dijon,
Angers,Nîmes,Villeurbanne,Clermont-Ferrand,Aix-en-Provence,Le Mans,Brest,Tours,Amiens,Limoges,Annecy,Perpignan,Metz,Besançon,Orléans,Rouen,
Mulhouse,Caen,Nancy,Argenteuil,Saint-Denis,Montreuil,Roubaix,Tourcoing,Avignon,Dunkerque,Poitiers,Versailles,Pau,La Rochelle,Calais,Cannes,
Antibes,Béziers,Colmar,Bourges,Quimper,Valence,Troyes,Lorient,Chambéry,Niort,Saint-Malo,Saint-Nazaire,Vannes,Bayonne,Biarritz,Anglet,Arcachon,
Deauville,Trouville,Le Touquet,Les Sables-d'Olonne,La Baule,Royan,Fréjus,Saint-Raphaël,Saint-Tropez,Hyères,Menton,Monaco,Ajaccio,Bastia,Évian,
Thonon,Albi,Agen,Tarbes,Lourdes,Carcassonne,Narbonne,Sète,Arles,Gap,Évreux,Chartres,Laval,Cholet,Beauvais,Compiègne,Arras,Lens,Douai,
Valenciennes,Cambrai,Boulogne-sur-Mer,Boulogne-Billancourt,Neuilly,Neuilly-sur-Seine,Levallois,Courbevoie,Nanterre,Créteil,Vincennes,Cergy,
Meaux,Melun,Fontainebleau,Épinal,Belfort,Montbéliard,Mâcon,Chalon-sur-Saône,Roanne,Vichy,Moulins,Aurillac,Brive,Périgueux,Bergerac,Angoulême,
Saintes,Cognac,Rodez,Millau,Montauban,Cahors,Dax,Mont-de-Marsan,Saint-Brieuc,Lannion,Dinard,Fougères,Cherbourg,Granville,Honfleur,Dieppe,
Fécamp,Bruxelles,Liège,Namur,Charleroi,Mons,Genève,Lausanne,Fribourg,Neuchâtel,Luxembourg,Londres,Dubaï,Barcelone,Madrid,Milan,Montréal`
    .split(/,\s*/)
    .map(norm),
)

const JOB = /(euse|iere|iste|ienne|ante|ente|rice|eure|ologue|aire|iere)s?$|^(etudiante?|coach|mannequin|barmaid|modele|photographe|chef|agent|prof|avocate|medecin|styliste|dj|sans)$/
const LINK_WORDS = /^(a|au|aux|de|du|des|d|la|le|sur|dans|est|elle|habite|vit|ans|et|qui|vers)$/

/** Ce qu'on sait d'elle, hors notes et suivi. */
export interface LeadFacts {
  name: string
  age: number | null
  city: string | null
  job: string | null
  insta: string | null
  experience: LeadExperience | null
}

export interface ParsedLead extends LeadFacts {
  /** Âge compris, mais en dessous de 18 ans : la fiche est refusée. */
  tooYoung: boolean
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** La ligne qui redonne ces informations une fois relue par `parseLead` : « Inès, 23 ans, Lille, Esthéticienne, @ines.mnt ». */
export function leadLine(l: LeadFacts): string {
  const xp = experienceInfo(l.experience)?.tag
  return [l.name, l.age && `${l.age} ans`, l.city, l.job, l.insta && `@${l.insta}`, xp && xp.charAt(0).toLowerCase() + xp.slice(1)].filter(Boolean).join(", ")
}

/** `known` : ville et métier déjà reconnus (lus sur des captures), retrouvés tels quels dans le texte même s'ils sont rares. */
export function parseLead(text: string, known?: Pick<LeadFacts, "city" | "job">): ParsedLead {
  const out: ParsedLead = { name: "", age: null, city: null, job: null, insta: null, experience: null, tooYoung: false }
  let rest = ` ${text} `

  for (const key of ["city", "job"] as const) {
    const at = known?.[key] ? rest.indexOf(known[key]) : -1
    if (at < 0) continue
    out[key] = known![key]!
    rest = `${rest.slice(0, at)} , ${rest.slice(at + out[key]!.length)}`
  }

  const handle = rest.match(/(?:https?:\/\/)?(?:www\.)?instagram\.com\/([\w.]{1,30})[^\s,]*/i) ?? rest.match(/@([\w.]{1,30})/)
  if (handle) {
    out.insta = handle[1].replace(/\.$/, "")
    rest = rest.replace(handle[0], " , ")
  }

  // « a déjà fait de l'OF », « fait de l'OFM », « jamais fait d'OF », « MYM »
  const of = rest.match(/((?:elle\s+)?(?:n'?\s?a\s+|a\s+)?(?:(jamais|d[ée]j[àa]|ancienne?)\s+)?(?:fait\s+)?(?:du\s+|de\s+l['’]|d['’])?)(?<![\p{L}])(only\s?fans|ofm?|mym)(?![\p{L}])/iu)
  if (of) {
    const when = of[2]?.toLowerCase()
    out.experience = when === "jamais" ? "never" : when ? "before" : "current"
    rest = rest.replace(of[0], " , ")
  }

  const age = rest.match(/(?<![\d\p{L}])(\d{1,2})(?:\s*ans?(?![\p{L}]))?(?![\d\p{L}])/iu)
  if (age) {
    const n = Number(age[1])
    if (n >= MIN_AGE) out.age = n
    else out.tooYoung = true
    rest = rest.replace(age[0], " , ")
  }

  // Une ville connue, même en plusieurs mots (« La Rochelle », « Aix-en-Provence »)
  const words = [...rest.matchAll(/[^\s,;]+/g)].map((m) => ({ text: m[0], at: m.index }))
  city: for (let size = out.city ? 0 : 4; size >= 1; size--)
    for (let i = 0; i + size <= words.length; i++) {
      // Le premier mot est le prénom, sauf s'il n'y a que lui
      if (i === 0 && words.length > size) continue
      const from = words[i].at
      const to = words[i + size - 1].at + words[i + size - 1].text.length
      const candidate = rest.slice(from, to)
      if (i > 0 && !candidate.includes(",") && CITIES.has(norm(candidate))) {
        out.city = capital(candidate)
        rest = `${rest.slice(0, from)} , ${rest.slice(to)}`
        break city
      }
    }

  const tidy = (s: string) => {
    const w = s.trim().split(/\s+/)
    while (w.length && LINK_WORDS.test(norm(w[0]))) w.shift()
    while (w.length && LINK_WORDS.test(norm(w[w.length - 1]))) w.pop()
    return w.join(" ")
  }
  const parts = rest.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean)
  // Prénom : le premier morceau ; sans virgule, seulement son premier mot
  const first = parts.shift() ?? ""
  if (/[,;\n]/.test(text)) out.name = first
  else {
    const [name, ...more] = first.split(/\s+/)
    out.name = name ?? ""
    if (more.length) parts.unshift(more.join(" "))
  }
  out.name = capital(out.name)

  for (const part of parts.map(tidy).filter(Boolean)) {
    const looksLikeJob = part.split(/\s+/).some((w) => JOB.test(norm(w)))
    if (looksLikeJob || out.city) out.job = out.job ? `${out.job} ${part}` : capital(part)
    else if (/^[A-ZÀ-Ý]/.test(part)) out.city = part
    else out.job = out.job ? `${out.job} ${part}` : capital(part)
  }
  return out
}
