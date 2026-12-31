// L'espace modèle : les données partagées entre l'équipe (page Modèles) et la modèle (son espace, /espace).
// Ce que chacun peut lire ou écrire est décidé par la base (supabase/modeles.sql).

export interface Model {
  id: string
  name: string
  owner: string | null
  /** Part de l'agence, en %. */
  agencyPct: number | null
  /** Contrat signé le (AAAA-MM-JJ). */
  signedOn: string | null
  adultCheckedAt: string | null
  adultCheckedBy: string | null
  createdAt: string
}

/** Réservé à l'équipe. `code` : code provisoire, effacé dès qu'elle a choisi son mot de passe. */
export interface ModelAccess {
  modelId: string
  leadId: string | null
  login: string | null
  code: string | null
  codeExpiresAt: string | null
  activatedAt: string | null
  blockedAt: string | null
  lastSeenAt: string | null
  notes: string
  /** Étapes d'arrivée cochées à la main : clé → date. */
  steps: Record<string, string>
}

export type LimitValue = "yes" | "talk" | "no"

export interface ModelLimit {
  modelId: string
  key: string
  value: LimitValue
  previous: LimitValue | null
  note: string | null
  updatedAt: string
}

export type TaskKind = "content" | "todo" | "event"
export type TaskStatus = "open" | "done" | "declined"

export interface ModelTask {
  id: string
  modelId: string
  kind: TaskKind
  title: string
  details: string | null
  /** Type de contenu demandé (clé d'une limite) : impossible à créer si elle le refuse. */
  limitKey: string | null
  due: string | null
  time: string | null
  status: TaskStatus
  answer: string | null
  answeredAt: string | null
  createdBy: string
  createdAt: string
}

export type TaskInput = Partial<Pick<ModelTask, "kind" | "title" | "details" | "limitKey" | "due" | "time" | "status">>

/** new : elle vient de l'envoyer · ask : on attend son accord · ok · redo : à refaire · published · withdrawn : retiré par elle. */
export type FileStatus = "new" | "ask" | "ok" | "redo" | "published" | "withdrawn"
export type DocType = "identity" | "contract" | "other"

export interface ModelFile {
  id: string
  modelId: string
  taskId: string | null
  purpose: "content" | "document"
  docType: DocType | null
  kind: "photo" | "video" | "file"
  name: string
  mime: string | null
  size: number
  /** Un fichier trop lourd pour un seul envoi est découpé : « path/0 », « path/1 »… */
  parts: number
  path: string | null
  thumb: string | null
  width: number | null
  height: number | null
  seconds: number | null
  note: string | null
  status: FileStatus
  feedback: string | null
  wasPublished: boolean
  answeredAt: string | null
  seenAt: string | null
  addedBy: string
  createdAt: string
}

export interface ModelMessage {
  id: string
  modelId: string
  author: string
  body: string
  readAt: string | null
  createdAt: string
}

/** Relevé d'un mois. `netCents` : ce qu'elle a touché, après la commission de la plateforme. */
export interface ModelPayment {
  id: string
  modelId: string
  month: string
  platform: string
  netCents: number
  agencyPct: number
  settledOn: string | null
  note: string | null
  createdAt: string
}

export type PaymentInput = Pick<ModelPayment, "month" | "platform" | "netCents" | "agencyPct"> & { note?: string | null }

export interface ModelsData {
  models: Model[]
  access: ModelAccess[]
  limits: ModelLimit[]
  tasks: ModelTask[]
  files: ModelFile[]
  messages: ModelMessage[]
  payments: ModelPayment[]
}

/** Un fichier prêt à partir : nettoyé, avec son aperçu. */
export interface ReadyFile {
  blob: Blob
  thumb: Blob | null
  name: string
  mime: string
  kind: ModelFile["kind"]
  width: number | null
  height: number | null
  seconds: number | null
}

export interface FileTarget {
  modelId: string
  purpose: ModelFile["purpose"]
  docType?: DocType | null
  taskId?: string | null
  note?: string | null
}

export interface Room {
  used: number
  limit: number
}

export interface ModelsStore {
  readonly mode: "demo" | "supabase"
  load(): Promise<ModelsData>
  subscribe(onChange: () => void): () => void

  // Équipe
  create(name: string, leadId?: string | null): Promise<string>
  updateModel(id: string, patch: Partial<Pick<Model, "name" | "owner" | "agencyPct" | "signedOn" | "adultCheckedAt" | "adultCheckedBy">>): Promise<void>
  updateAccess(id: string, patch: Partial<Pick<ModelAccess, "notes" | "steps">>): Promise<void>
  newCode(id: string): Promise<string>
  block(id: string, blocked: boolean): Promise<void>
  /** Supprime la modèle, son accès et tous ses fichiers. */
  remove(id: string): Promise<void>
  addPayment(modelId: string, input: PaymentInput): Promise<void>
  updatePayment(id: string, patch: Partial<PaymentInput> & { settledOn?: string | null }): Promise<void>
  deletePayment(id: string): Promise<void>
  updateTask(id: string, patch: TaskInput): Promise<void>
  updateFile(id: string, patch: Partial<Pick<ModelFile, "status" | "feedback" | "seenAt" | "note">>): Promise<void>

  // Modèle
  setLimit(modelId: string, key: string, value: LimitValue, note?: string | null): Promise<void>
  answerTask(id: string, status: TaskStatus, answer?: string): Promise<void>
  answerFile(id: string, ok: boolean, comment?: string): Promise<void>
  /** Retire un contenu : le fichier est effacé tout de suite. */
  withdraw(file: ModelFile): Promise<void>
  seen(): Promise<void>

  // Les deux
  addTask(modelId: string, input: TaskInput): Promise<void>
  deleteTask(id: string): Promise<void>
  addFile(target: FileTarget, file: ReadyFile, onProgress: (ratio: number) => void, signal: AbortSignal): Promise<void>
  deleteFile(file: ModelFile): Promise<void>
  send(modelId: string, body: string): Promise<void>
  readMessages(modelId: string): Promise<void>
  /** Efface le fichier lourd en gardant son aperçu et sa fiche (déjà téléchargé par l'équipe). */
  freeFile(file: ModelFile): Promise<void>
  /** Adresses temporaires d'objets de l'espace de fichiers (« path/0 », miniatures…). */
  urls(paths: string[]): Promise<Record<string, string>>
  /** Adresse qui télécharge le fichier sous ce nom. */
  downloadUrl(path: string, name: string): Promise<string>
  room(): Promise<Room>
}
