import type { Photo } from "../lib/photo"

export type TagColor = "gray" | "blue" | "purple" | "pink" | "red" | "orange" | "yellow" | "green" | "brown"

export type CallType = "mentorat" | "decouverte" | "questions" | "interne"

export type CallStatus = "ready" | "planned"

export interface ActionItem {
  id: string
  text: string
  owner?: string
  done: boolean
}

/** Résumé collé, tel quel (Markdown). Le titre « # … » et le bloc « ## Infos » remplissent la fiche et n'y sont pas. */
export interface CallSummary {
  markdown: string
}

export interface TranscriptFile {
  name: string
  size: number
  path: string
}

export interface Call {
  id: string
  number: number
  title: string
  date: string // AAAA-MM-JJ
  time?: string | null // HH:mm
  durationMin?: number | null
  type: CallType
  participants: string[]
  themes: string[]
  videoUrl?: string | null
  summary?: CallSummary | null
  actions: ActionItem[]
  transcript?: TranscriptFile | null
  status: CallStatus
  hue: number
  createdBy?: string | null
  createdAt: string
  updatedAt: string
}

export type CallInput = Partial<Omit<Call, "id" | "createdAt" | "updatedAt">>

export interface Category {
  id: string
  name: string
  color: TagColor
  position: number
}

export type DocumentKind = "pdf" | "image" | "video" | "link" | "text" | "other"

export interface DocumentItem {
  id: string
  title: string
  categoryId: string | null
  kind: DocumentKind
  fileName?: string | null
  size?: number | null
  path?: string | null
  url?: string | null
  source?: string | null
  callId?: string | null
  createdBy?: string | null
  createdAt: string
}

export type DocumentInput = Partial<Omit<DocumentItem, "id" | "createdAt">>

export interface Session {
  userId: string
  memberId: "quentin" | "logan"
  name: string
  email: string
}

/** Ligne d'une note : paragraphe, case à cocher, puce ou intertitre (une ligne peut être barrée). */
export type NoteBlockType = "text" | "check" | "bullet" | "heading"

export interface NoteBlock {
  id: string
  type: NoteBlockType
  text: string
  done?: boolean
  struck?: boolean
}

/** Note personnelle : chaque compte ne voit que les siennes. */
export interface Note {
  id: string
  title: string
  blocks: NoteBlock[]
  pinned: boolean
  createdAt: string
  updatedAt: string
}

export type NoteInput = Partial<Pick<Note, "title" | "blocks" | "pinned">>

/**
 * Dépense partagée (« expense ») ou remboursement (« settlement »), visible par toute l'équipe.
 * `paidBy` a payé `amountCents` pour les personnes de `forWhom`, à parts égales. Un remboursement de Logan à Quentin :
 * paidBy = logan, forWhom = [quentin].
 */
export interface Expense {
  id: string
  kind: "expense" | "settlement"
  amountCents: number
  label?: string | null
  paidBy: string
  forWhom: string[]
  date: string // AAAA-MM-JJ
  createdBy?: string | null
  createdAt: string
  updatedAt: string
}

export type ExpenseInput = Partial<Omit<Expense, "id" | "createdAt" | "updatedAt">>

/** Où en est une piste : on discute → à envoyer à Enzo → chez Enzo → signée (notre modèle), ou sans suite. */
export type LeadStage = "discussion" | "ready" | "sent" | "signed" | "lost"

/** OnlyFans : jamais fait, déjà fait avant, en fait en ce moment. */
export type LeadExperience = "never" | "before" | "current"

/** Une fille rencontrée sur Tinder, suivie par toute l'équipe. `age` : 18 ans minimum (refusé aussi par la base). */
export interface Lead {
  id: string
  name: string
  age?: number | null
  city?: string | null
  job?: string | null
  /** Pseudo Instagram, sans le « @ ». */
  insta?: string | null
  experience?: LeadExperience | null
  /** Chemin de sa photo dans l'espace de fichiers privé (le visage cadré est à côté, voir lib/photo). */
  photo?: string | null
  /** Fort potentiel : en haut de son étape. */
  starred: boolean
  notes: string
  /** Qui lui parle (quentin ou logan). */
  owner?: string | null
  stage: LeadStage
  /** Date d'entrée dans l'étape actuelle. */
  stageAt: string
  history: { stage: LeadStage; at: string; by?: string | null }[]
  createdBy?: string | null
  createdAt: string
  updatedAt: string
}

export type LeadInput = Partial<Omit<Lead, "id" | "createdAt" | "updatedAt">>

export interface DataStore {
  readonly mode: "demo" | "supabase"
  listCalls(): Promise<Call[]>
  createCall(input: CallInput): Promise<Call>
  updateCall(id: string, patch: CallInput): Promise<Call>
  deleteCall(id: string): Promise<void>
  uploadTranscript(callId: string, file: Blob, name: string): Promise<TranscriptFile>
  readTranscript(call: Call): Promise<string>

  listCategories(): Promise<Category[]>
  createCategory(input: Omit<Category, "id">): Promise<Category>
  updateCategory(id: string, patch: Partial<Category>): Promise<Category>
  deleteCategory(id: string): Promise<void>

  listDocuments(): Promise<DocumentItem[]>
  createDocument(input: DocumentInput, file?: File | Blob | null): Promise<DocumentItem>
  updateDocument(id: string, patch: DocumentInput): Promise<DocumentItem>
  deleteDocument(doc: DocumentItem): Promise<void>
  getFileUrl(doc: DocumentItem): Promise<string | null>

  /** Notes du compte connecté uniquement. */
  listNotes(): Promise<Note[]>
  createNote(input: NoteInput): Promise<Note>
  updateNote(id: string, patch: NoteInput): Promise<Note>
  deleteNote(id: string): Promise<void>

  /** Dépenses et remboursements de l'équipe. */
  listExpenses(): Promise<Expense[]>
  createExpense(input: ExpenseInput): Promise<Expense>
  updateExpense(id: string, patch: ExpenseInput): Promise<Expense>
  deleteExpense(id: string): Promise<void>

  /** Profils (pistes Tinder) de l'équipe. */
  listLeads(): Promise<Lead[]>
  createLead(input: LeadInput): Promise<Lead>
  updateLead(id: string, patch: LeadInput): Promise<Lead>
  /** Supprime la fiche et ses photos. */
  deleteLead(id: string): Promise<void>
  savePhoto(path: string, photo: Photo): Promise<void>
  readPhoto(path: string): Promise<Blob>
  deletePhoto(path: string): Promise<void>

  /** Prévient quand quelqu'un (soi-même ou l'autre compte) modifie les données. */
  subscribe(onChange: () => void): () => void
}
