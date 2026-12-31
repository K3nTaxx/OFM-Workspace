// L'espace modèle en mode démo : tout vit dans le navigateur, avec un exemple. Les règles de la vraie base y sont
// rejouées (limites, majorité, accord) pour que l'aperçu se comporte pareil.
import { del as idbDel, get as idbGet, set as idbSet } from "idb-keyval"
import { LIMITS } from "./catalog"
import type { Model, ModelAccess, ModelFile, ModelsData, ModelsStore, ModelTask } from "./types"

export const DEMO_MODELS_KEY = "ofm.demo.modeles.v1"

interface DemoState extends ModelsData {
  /** Empreinte du mot de passe choisi (démo uniquement). */
  secrets: Record<string, string>
}

const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()
const ago = (days: number, hours = 0) => new Date(Date.now() - days * 86_400_000 - hours * 3_600_000).toISOString()
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
const month = (offset: number) => {
  const d = new Date()
  return `${new Date(Date.UTC(d.getFullYear(), d.getMonth() + offset, 1)).toISOString().slice(0, 10)}`
}

export const hash = async (text: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("")

const code = () => {
  const letters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
  const pick = [...crypto.getRandomValues(new Uint8Array(10))].map((b) => letters[b % letters.length]).join("")
  return `${pick.slice(0, 5)}-${pick.slice(5)}`
}
const loginFor = (name: string) => {
  const base = name.split(" ")[0].normalize("NFD").replace(/[^a-zA-Z0-9]/g, "").toLowerCase().slice(0, 16) || "espace"
  return `${base}-${String(crypto.getRandomValues(new Uint16Array(1))[0] % 10_000).padStart(4, "0")}`
}

/** Un paysage abstrait pour les exemples (aucune vraie photo). */
async function sample(seed: number, side: number): Promise<Blob> {
  const c = document.createElement("canvas")
  c.width = side * 0.75
  c.height = side
  const g = c.getContext("2d")!
  const hue = (seed * 47) % 360
  const sky = g.createLinearGradient(0, 0, 0, c.height)
  sky.addColorStop(0, `hsl(${hue} 30% 62%)`)
  sky.addColorStop(1, `hsl(${(hue + 40) % 360} 34% 34%)`)
  g.fillStyle = sky
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = `hsl(${(hue + 20) % 360} 60% 84%)`
  g.beginPath()
  g.arc(c.width * (0.25 + (seed % 5) * 0.12), c.height * 0.3, c.width * 0.1, 0, 7)
  g.fill()
  for (let i = 0; i < 3; i++) {
    g.fillStyle = `hsl(${(hue + 200) % 360} 22% ${30 - i * 8}%)`
    g.beginPath()
    g.moveTo(0, c.height)
    for (let x = 0; x <= c.width; x += 4) g.lineTo(x, c.height * (0.58 + i * 0.13) + Math.sin(x / (c.width * 0.12) + seed + i * 2) * c.height * 0.035)
    g.lineTo(c.width, c.height)
    g.fill()
  }
  return new Promise((r) => c.toBlob((b) => r(b!), "image/jpeg", 0.85))
}

function seed(): DemoState {
  const id = uid()
  const model: Model = { id, name: "Lola", owner: "quentin", agencyPct: 40, signedOn: day(-3), adultCheckedAt: ago(2, 4), adultCheckedBy: "quentin", createdAt: ago(3) }
  const access: ModelAccess = {
    modelId: id,
    leadId: null,
    login: "lola-4821",
    code: null,
    codeExpiresAt: null,
    activatedAt: ago(2, 20),
    blockedAt: null,
    lastSeenAt: ago(0, 2),
    notes: "Préfère être appelée le soir après 19 h.",
    steps: { welcome: ago(3), group: ago(3), call: ago(2) },
  }
  const task = (t: Partial<ModelTask> & { title: string; kind: ModelTask["kind"] }): ModelTask => ({
    id: uid(),
    modelId: id,
    details: null,
    limitKey: null,
    due: null,
    time: null,
    status: "open",
    answer: null,
    answeredAt: null,
    createdBy: "quentin",
    createdAt: ago(1),
    ...t,
  })
  const series = task({ title: "Série photos classiques", kind: "content", limitKey: "level1", details: "12 photos à la lumière du jour, devant une fenêtre.\nDeux tenues différentes, cadrage vertical.", due: day(2) })
  const file = (n: number, f: Partial<ModelFile> = {}): ModelFile => ({
    id: uid(),
    modelId: id,
    taskId: series.id,
    purpose: "content",
    docType: null,
    kind: "photo",
    name: `IMG_20${40 + n}.jpg`,
    mime: "image/jpeg",
    size: 3_200_000 + n * 170_000,
    parts: 1,
    path: `demo/${n}`,
    thumb: `demo/${n}/apercu.jpg`,
    width: 900,
    height: 1200,
    seconds: null,
    note: null,
    status: "new",
    feedback: null,
    wasPublished: false,
    answeredAt: null,
    seenAt: null,
    addedBy: "model",
    createdAt: ago(0, 3 + n / 60),
    ...f,
  })
  const limits = LIMITS.slice(0, 14).map((l, i) => ({
    modelId: id,
    key: l.key,
    value: (["yes", "yes", "talk", "no", "no", "no", "talk", "no", "no", "yes", "no", "no", "talk", "yes"] as const)[i],
    previous: l.key === "level3" ? ("no" as const) : null,
    note: l.key === "face" ? "Jamais mon visage, même flouté." : null,
    updatedAt: l.key === "level3" ? ago(0, 5) : ago(2, 18),
  }))
  return {
    models: [model],
    access: [access],
    limits,
    tasks: [
      series,
      task({ title: "Appel du dimanche", kind: "event", due: day(3), time: "18:30", createdBy: "logan" }),
      task({ title: "Choisir ton pseudo", kind: "todo", due: day(1) }),
      task({ title: "Vidéo de présentation", kind: "content", limitKey: "level1", status: "done", answeredAt: ago(1, 4), createdAt: ago(3) }),
    ],
    files: [
      ...Array.from({ length: 5 }, (_, i) => file(i + 1)),
      file(6, { status: "ok", createdAt: ago(1, 3), taskId: null }),
      file(7, { status: "published", wasPublished: true, createdAt: ago(1, 4), taskId: null }),
      file(8, { status: "redo", feedback: "Un peu sombre, tu peux la refaire près de la fenêtre ?", createdAt: ago(1, 5), taskId: null }),
      file(9, { status: "ask", addedBy: "logan", name: "Bannière.jpg", note: "Pour la bannière de ton compte.", createdAt: ago(0, 6), taskId: null }),
      file(10, { purpose: "document", docType: "contract", addedBy: "quentin", name: "Contrat signé.pdf", kind: "file", mime: "application/pdf", thumb: null, taskId: null, createdAt: ago(3) }),
    ],
    messages: [
      { id: uid(), modelId: id, author: "quentin", body: "Bienvenue Lola ! Ici tu peux nous écrire quand tu veux.", readAt: ago(2, 19), createdAt: ago(3) },
      { id: uid(), modelId: id, author: "model", body: "Merci ! J'ai rempli mes limites, dites-moi si c'est clair.", readAt: ago(2, 10), createdAt: ago(2, 18) },
      { id: uid(), modelId: id, author: "logan", body: "Parfait, tout est clair. On s'appelle dimanche ?", readAt: ago(2, 8), createdAt: ago(2, 9) },
      { id: uid(), modelId: id, author: "model", body: "Oui, plutôt vers 18 h 30.", readAt: null, createdAt: ago(0, 2) },
    ],
    payments: [
      { id: uid(), modelId: id, month: month(-1), platform: "OnlyFans", netCents: 124_000, agencyPct: 40, settledOn: day(-4), note: null, createdAt: ago(4) },
      { id: uid(), modelId: id, month: month(0), platform: "OnlyFans", netCents: 86_050, agencyPct: 40, settledOn: null, note: null, createdAt: ago(1) },
    ],
    secrets: {},
  }
}

export function readDemo(): DemoState {
  const raw = localStorage.getItem(DEMO_MODELS_KEY)
  if (raw) {
    try {
      return JSON.parse(raw) as DemoState
    } catch {
      /* état abîmé : on repart de l'exemple */
    }
  }
  const s = seed()
  localStorage.setItem(DEMO_MODELS_KEY, JSON.stringify(s))
  return s
}

const local = new Set<() => void>()
export function writeDemo(change: (s: DemoState) => DemoState) {
  localStorage.setItem(DEMO_MODELS_KEY, JSON.stringify(change(readDemo())))
  local.forEach((l) => l())
}

/** Comme la base après la signature : une fiche, un identifiant et un code provisoire. */
function open(s: DemoState, name: string, leadId: string | null, owner: string): [DemoState, string] {
  const existing = leadId && s.access.find((a) => a.leadId === leadId)
  if (existing) return [s, existing.modelId]
  const id = uid()
  const model: Model = { id, name, owner, agencyPct: null, signedOn: null, adultCheckedAt: null, adultCheckedBy: null, createdAt: now() }
  const access: ModelAccess = { modelId: id, leadId, login: loginFor(name), code: code(), codeExpiresAt: ago(-14), activatedAt: null, blockedAt: null, lastSeenAt: null, notes: "", steps: {} }
  return [{ ...s, models: [model, ...s.models], access: [...s.access, access] }, id]
}

export function createDemoModels(me: () => string, only?: () => string | null): ModelsStore {
  const each = <T extends { id: string }>(rows: T[], id: string, patch: Partial<NoInfer<T>>): T[] => rows.map((r) => (r.id === id ? { ...r, ...patch } : r))
  const erase = (f: ModelFile) => Promise.all([f.path && idbDel(`modele:${f.path}`), f.thumb && idbDel(`modele:${f.thumb}`)])
  const blobAt = async (path: string) => {
    const key = path.replace(/\/0$/, "")
    const stored = await idbGet<Blob>(`modele:${path.endsWith("apercu.jpg") ? path : key}`)
    return stored ?? (path.startsWith("demo/") ? sample(Number(path.split("/")[1]), path.endsWith("apercu.jpg") ? 360 : 1200) : null)
  }

  const store: ModelsStore = {
    mode: "demo",
    async load() {
      const s = readDemo()
      // L'exemple est relié à la première fille « closée » de la démo
      const unlinked = s.access.find((a) => a.login === "lola-4821" && !a.leadId)
      if (unlinked) {
        const leads = (JSON.parse(localStorage.getItem("ofm.demo.v1") ?? "{}").leads ?? []) as { id: string; name: string; stage: string }[]
        const lead = leads.find((l) => l.stage === "signed" && l.name === "Lola")
        if (lead) {
          unlinked.leadId = lead.id
          localStorage.setItem(DEMO_MODELS_KEY, JSON.stringify(s))
        }
      }
      const id = only?.()
      if (only) {
        const mine = <T extends { modelId: string }>(rows: T[]) => rows.filter((r) => r.modelId === id)
        return { models: s.models.filter((m) => m.id === id), access: [], limits: mine(s.limits), tasks: mine(s.tasks), files: mine(s.files), messages: mine(s.messages), payments: mine(s.payments) }
      }
      return s
    },
    subscribe(onChange) {
      const other = (e: StorageEvent) => e.key === DEMO_MODELS_KEY && onChange()
      local.add(onChange)
      window.addEventListener("storage", other)
      return () => {
        local.delete(onChange)
        window.removeEventListener("storage", other)
      }
    },
    async create(name, leadId) {
      let id = ""
      writeDemo((s) => {
        const [next, made] = open(s, name, leadId ?? null, me())
        id = made
        return next
      })
      return id
    },
    async updateModel(id, patch) {
      writeDemo((s) => ({ ...s, models: each(s.models, id, patch) }))
    },
    async updateAccess(id, patch) {
      writeDemo((s) => ({ ...s, access: s.access.map((a) => (a.modelId === id ? { ...a, ...patch } : a)) }))
    },
    async newCode(id) {
      const fresh = code()
      writeDemo((s) => ({ ...s, access: s.access.map((a) => (a.modelId === id ? { ...a, code: fresh, codeExpiresAt: ago(-14), activatedAt: null, blockedAt: null } : a)) }))
      return fresh
    },
    async block(id, blocked) {
      writeDemo((s) => ({ ...s, access: s.access.map((a) => (a.modelId === id ? { ...a, blockedAt: blocked ? now() : null } : a)) }))
    },
    async remove(id) {
      await Promise.all(readDemo().files.filter((f) => f.modelId === id).map(erase))
      const out = <T extends { modelId: string }>(rows: T[]) => rows.filter((r) => r.modelId !== id)
      writeDemo((s) => ({ ...s, models: s.models.filter((m) => m.id !== id), access: out(s.access), limits: out(s.limits), tasks: out(s.tasks), files: out(s.files), messages: out(s.messages), payments: out(s.payments) }))
    },
    async addPayment(modelId, input) {
      if (readDemo().payments.some((p) => p.modelId === modelId && p.month === input.month && p.platform === input.platform)) throw new Error("duplicate key")
      writeDemo((s) => ({ ...s, payments: [...s.payments, { id: uid(), modelId, note: null, settledOn: null, createdAt: now(), ...input }] }))
    },
    async updatePayment(id, patch) {
      writeDemo((s) => ({ ...s, payments: each(s.payments, id, patch) }))
    },
    async deletePayment(id) {
      writeDemo((s) => ({ ...s, payments: s.payments.filter((p) => p.id !== id) }))
    },
    async addTask(modelId, input) {
      if (input.kind === "content" && readDemo().limits.some((l) => l.modelId === modelId && l.key === input.limitKey && l.value === "no")) throw new Error("Elle refuse ce type de contenu")
      const t: ModelTask = { id: uid(), modelId, kind: "todo", title: "", details: null, limitKey: null, due: null, time: null, status: "open", answer: null, answeredAt: null, createdBy: me(), createdAt: now(), ...input }
      writeDemo((s) => ({ ...s, tasks: [t, ...s.tasks] }))
    },
    async updateTask(id, patch) {
      writeDemo((s) => ({ ...s, tasks: each(s.tasks, id, patch) }))
    },
    async deleteTask(id) {
      writeDemo((s) => ({ ...s, tasks: s.tasks.filter((t) => t.id !== id), files: s.files.map((f) => (f.taskId === id ? { ...f, taskId: null } : f)) }))
    },
    async answerTask(id, status, answer) {
      writeDemo((s) => ({ ...s, tasks: each(s.tasks, id, { status, answer: answer?.trim() || null, answeredAt: status === "open" ? null : now() }) }))
    },
    async updateFile(id, patch) {
      writeDemo((s) => ({ ...s, files: each(s.files, id, patch) }))
    },
    async answerFile(id, ok, comment) {
      writeDemo((s) => ({ ...s, files: each(s.files, id, { status: ok ? "ok" : "redo", feedback: comment?.trim() || null, answeredAt: now(), seenAt: null }) }))
    },
    async withdraw(file) {
      await erase(file)
      writeDemo((s) => ({
        ...s,
        files:
          file.addedBy === "model" && (file.status === "new" || file.status === "redo")
            ? s.files.filter((f) => f.id !== file.id)
            : each(s.files, file.id, { status: "withdrawn", wasPublished: file.status === "published" || file.wasPublished, path: null, thumb: null, size: 0, answeredAt: now(), seenAt: null }),
      }))
    },
    async freeFile(file) {
      await idbDel(`modele:${file.path}`)
      writeDemo((s) => ({ ...s, files: each(s.files, file.id, { path: null, size: 0 }) }))
    },
    async deleteFile(file) {
      await erase(file)
      writeDemo((s) => ({ ...s, files: s.files.filter((f) => f.id !== file.id) }))
    },
    async addFile(target, file, onProgress, signal) {
      if (target.purpose === "content" && !readDemo().models.find((m) => m.id === target.modelId)?.adultCheckedAt) throw new Error("Majorité pas encore vérifiée")
      for (let i = 1; i <= 8; i++) {
        await new Promise((r) => window.setTimeout(r, 70))
        if (signal.aborted) throw new DOMException("Annulé", "AbortError")
        onProgress(i / 8)
      }
      const id = uid()
      const path = `${target.modelId}/${id}`
      const thumb = file.thumb ? `${path}/apercu.jpg` : null
      await idbSet(`modele:${path}`, new Blob([file.blob], { type: file.mime }))
      if (thumb) await idbSet(`modele:${thumb}`, file.thumb)
      const mine = me() === "model"
      const row: ModelFile = {
        id,
        modelId: target.modelId,
        taskId: target.taskId ?? null,
        purpose: target.purpose,
        docType: target.docType ?? null,
        kind: file.kind,
        name: file.name,
        mime: file.mime,
        size: file.blob.size,
        parts: 1,
        path,
        thumb,
        width: file.width,
        height: file.height,
        seconds: file.seconds,
        note: target.note?.trim() || null,
        status: target.purpose === "content" && !mine ? "ask" : "new",
        feedback: null,
        wasPublished: false,
        answeredAt: null,
        seenAt: null,
        addedBy: me(),
        createdAt: now(),
      }
      writeDemo((s) => ({ ...s, files: [row, ...s.files] }))
    },
    async setLimit(modelId, key, value, note) {
      writeDemo((s) => {
        const old = s.limits.find((l) => l.modelId === modelId && l.key === key)
        const next = { modelId, key, value, previous: old ? (old.value === value ? old.previous : old.value) : null, note: note === undefined ? (old?.note ?? null) : note?.trim() || null, updatedAt: now() }
        return { ...s, limits: [...s.limits.filter((l) => l !== old), next] }
      })
    },
    async send(modelId, body) {
      writeDemo((s) => ({ ...s, messages: [...s.messages, { id: uid(), modelId, author: me(), body: body.trim(), readAt: null, createdAt: now() }] }))
    },
    async readMessages(modelId) {
      const mine = me() === "model"
      writeDemo((s) => ({ ...s, messages: s.messages.map((m) => (m.modelId === modelId && !m.readAt && (m.author === "model") !== mine ? { ...m, readAt: now() } : m)) }))
    },
    async seen() {
      const id = only?.()
      writeDemo((s) => ({ ...s, access: s.access.map((a) => (a.modelId === id ? { ...a, lastSeenAt: now() } : a)) }))
    },
    async urls(paths) {
      const out: Record<string, string> = {}
      for (const p of paths) {
        const blob = await blobAt(p)
        if (blob) out[p] = URL.createObjectURL(blob)
      }
      return out
    },
    async downloadUrl(path) {
      const blob = await blobAt(path)
      if (!blob) throw new Error("Fichier introuvable")
      return URL.createObjectURL(blob)
    },
    async room() {
      return { used: 12_300_000 + readDemo().files.reduce((n, f) => n + f.size, 0), limit: 1_048_576_000 }
    },
  }
  return store
}
