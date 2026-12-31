// Mode démo : tout est stocké dans le navigateur (localStorage + IndexedDB).
// Deux onglets ouverts (Quentin et Logan) se synchronisent entre eux.
import { get as idbGet, set as idbSet, del as idbDel } from "idb-keyval"
import { makeDemoPdf } from "../lib/demoPdf"
import { facePath } from "../lib/photo"
import { normalizeSummary } from "../lib/summaryMarkdown"
import { SEED_CATEGORIES, buildSeedCalls, buildSeedDocuments, buildSeedExpenses, buildSeedLeads, buildSeedNotes, DEMO_TRANSCRIPT } from "./seed"
import type { Call, CallInput, Category, DataStore, DocumentInput, DocumentItem, Expense, Lead, Note, TranscriptFile } from "./types"

const KEY = "ofm.demo.v1"

interface DemoState {
  calls: Call[]
  categories: Category[]
  documents: DocumentItem[]
  /** Notes de chaque compte (« owner » = quentin ou logan) ; absent des anciennes sauvegardes. */
  notes?: (Note & { owner: string })[]
  /** Dépenses partagées ; absent des anciennes sauvegardes (rempli avec les exemples). */
  expenses?: Expense[]
  /** Profils suivis par l'équipe ; absent des anciennes sauvegardes (rempli avec les exemples). */
  leads?: Lead[]
}

const uid = () => crypto.randomUUID()
const now = () => new Date().toISOString()

export function createDemoStore(currentMember: () => string | null): DataStore {
  const listeners = new Set<() => void>()

  const load = (): DemoState => {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      try {
        const state = JSON.parse(raw) as DemoState
        state.calls = state.calls.map((c) => ({ ...c, summary: normalizeSummary(c.summary) }))
        return state
      } catch {
        /* état corrompu : on repart des données de démo */
      }
    }
    const seeded: DemoState = { calls: buildSeedCalls(), categories: SEED_CATEGORIES, documents: buildSeedDocuments() }
    localStorage.setItem(KEY, JSON.stringify(seeded))
    return seeded
  }

  let state = load()

  const save = () => {
    localStorage.setItem(KEY, JSON.stringify(state))
    listeners.forEach((l) => l())
  }

  window.addEventListener("storage", (e) => {
    if (e.key === KEY) {
      state = load()
      listeners.forEach((l) => l())
    }
  })

  const fileUrl = async (path: string, fallback: () => Blob): Promise<string> => {
    const stored = await idbGet<Blob>(`file:${path}`)
    return URL.createObjectURL(stored ?? fallback())
  }

  // Notes du compte connecté ; une première visite reçoit les notes d'exemple
  const myNotes = () => {
    const me = currentMember() ?? "quentin"
    state.notes ??= []
    if (!state.notes.some((n) => n.owner === me)) {
      state.notes.push(...buildSeedNotes(me).map((n) => ({ ...n, owner: me })))
      localStorage.setItem(KEY, JSON.stringify(state))
    }
    return { me, notes: state.notes }
  }
  const strip = ({ owner: _owner, ...note }: Note & { owner: string }): Note => note

  const store: DataStore = {
    mode: "demo",

    async listNotes() {
      const { me, notes } = myNotes()
      return notes.filter((n) => n.owner === me).map(strip)
    },

    async createNote(input) {
      const { me } = myNotes()
      const at = now()
      const note = { id: uid(), title: "", blocks: [], pinned: false, ...input, createdAt: at, updatedAt: at, owner: me }
      state = { ...state, notes: [...(state.notes ?? []), note] }
      save()
      return strip(note)
    },

    async updateNote(id, patch) {
      let updated: Note | null = null
      state = {
        ...state,
        notes: (state.notes ?? []).map((n) => {
          if (n.id !== id) return n
          const next = { ...n, ...patch, updatedAt: now() }
          updated = strip(next)
          return next
        }),
      }
      save()
      if (!updated) throw new Error("Note introuvable")
      return updated
    },

    async deleteNote(id) {
      state = { ...state, notes: (state.notes ?? []).filter((n) => n.id !== id) }
      save()
    },

    async listExpenses() {
      if (!state.expenses) {
        state.expenses = buildSeedExpenses()
        localStorage.setItem(KEY, JSON.stringify(state))
      }
      return [...state.expenses]
    },

    async createExpense(input) {
      const at = now()
      const expense: Expense = {
        id: uid(),
        kind: input.kind ?? "expense",
        amountCents: input.amountCents ?? 0,
        label: input.label ?? null,
        paidBy: input.paidBy ?? currentMember() ?? "quentin",
        forWhom: input.forWhom ?? [],
        date: input.date ?? at.slice(0, 10),
        createdBy: currentMember(),
        createdAt: at,
        updatedAt: at,
      }
      state = { ...state, expenses: [...(state.expenses ?? []), expense] }
      save()
      return expense
    },

    async updateExpense(id, patch) {
      let updated: Expense | undefined
      state = {
        ...state,
        expenses: (state.expenses ?? []).map((e) => (e.id === id ? (updated = { ...e, ...patch, updatedAt: now() }) : e)),
      }
      save()
      if (!updated) throw new Error("Dépense introuvable")
      return updated
    },

    async deleteExpense(id) {
      state = { ...state, expenses: (state.expenses ?? []).filter((e) => e.id !== id) }
      save()
    },

    async listLeads() {
      if (!state.leads) {
        state.leads = buildSeedLeads()
        localStorage.setItem(KEY, JSON.stringify(state))
      }
      return [...state.leads]
    },

    async createLead(input) {
      const at = now()
      const lead: Lead = {
        id: uid(),
        name: "",
        starred: false,
        notes: "",
        stage: "discussion",
        stageAt: at,
        history: [],
        ...input,
        createdBy: currentMember(),
        createdAt: at,
        updatedAt: at,
      }
      state = { ...state, leads: [...(state.leads ?? []), lead] }
      save()
      return lead
    },

    async updateLead(id, patch) {
      let updated: Lead | undefined
      // Mettre une photo n'est pas relancer : la date de dernière nouvelle ne bouge pas (comme dans la vraie base)
      state = { ...state, leads: (state.leads ?? []).map((l) => (l.id === id ? (updated = { ...l, ...patch, updatedAt: "photo" in patch ? l.updatedAt : now() }) : l)) }
      save()
      if (!updated) throw new Error("Profil introuvable")
      return updated
    },

    async deleteLead(id) {
      const photo = state.leads?.find((l) => l.id === id)?.photo
      if (photo) await store.deletePhoto(photo)
      state = { ...state, leads: (state.leads ?? []).filter((l) => l.id !== id) }
      save()
    },

    async savePhoto(path, photo) {
      await Promise.all([idbSet(`file:${path}`, photo.full), idbSet(`file:${facePath(path)}`, photo.face)])
    },

    async readPhoto(path) {
      const blob = await idbGet<Blob>(`file:${path}`)
      if (!blob) throw new Error("Photo introuvable")
      return blob
    },

    async deletePhoto(path) {
      await Promise.all([idbDel(`file:${path}`), idbDel(`file:${facePath(path)}`)])
    },

    async listCalls() {
      return [...state.calls]
    },

    async createCall(input: CallInput) {
      const call: Call = {
        id: uid(),
        number: input.number ?? Math.max(0, ...state.calls.map((c) => c.number)) + 1,
        title: input.title ?? "",
        date: input.date ?? new Date().toISOString().slice(0, 10),
        time: input.time ?? null,
        durationMin: input.durationMin ?? null,
        type: input.type ?? "mentorat",
        participants: input.participants ?? [],
        themes: input.themes ?? [],
        videoUrl: input.videoUrl ?? null,
        summary: input.summary ?? null,
        actions: input.actions ?? [],
        transcript: input.transcript ?? null,
        status: input.status ?? "ready",
        hue: input.hue ?? 222,
        createdBy: currentMember(),
        createdAt: now(),
        updatedAt: now(),
      }
      state = { ...state, calls: [...state.calls, call] }
      save()
      return call
    },

    async updateCall(id, patch) {
      let updated: Call | undefined
      state = {
        ...state,
        calls: state.calls.map((c) => (c.id === id ? (updated = { ...c, ...patch, updatedAt: now() }) : c)),
      }
      save()
      if (!updated) throw new Error("Appel introuvable")
      return updated
    },

    async deleteCall(id) {
      const call = state.calls.find((c) => c.id === id)
      if (call?.transcript?.path) await idbDel(`file:${call.transcript.path}`)
      state = {
        ...state,
        calls: state.calls.filter((c) => c.id !== id),
        documents: state.documents.map((d) => (d.callId === id ? { ...d, callId: null } : d)),
      }
      save()
    },

    async uploadTranscript(callId, file, name) {
      const path = `transcripts/${callId}/${name}`
      await idbSet(`file:${path}`, file)
      return { name, size: file.size, path } satisfies TranscriptFile
    },

    async readTranscript(call) {
      if (!call.transcript) return ""
      const stored = await idbGet<Blob>(`file:${call.transcript.path}`)
      return stored ? stored.text() : DEMO_TRANSCRIPT(call.title)
    },

    async listCategories() {
      return [...state.categories].sort((a, b) => a.position - b.position)
    },

    async createCategory(input) {
      const cat: Category = { ...input, id: uid() }
      state = { ...state, categories: [...state.categories, cat] }
      save()
      return cat
    },

    async updateCategory(id, patch) {
      let updated: Category | undefined
      state = { ...state, categories: state.categories.map((c) => (c.id === id ? (updated = { ...c, ...patch }) : c)) }
      save()
      if (!updated) throw new Error("Catégorie introuvable")
      return updated
    },

    async deleteCategory(id) {
      state = {
        ...state,
        categories: state.categories.filter((c) => c.id !== id),
        documents: state.documents.map((d) => (d.categoryId === id ? { ...d, categoryId: null } : d)),
      }
      save()
    },

    async listDocuments() {
      return [...state.documents]
    },

    async createDocument(input: DocumentInput, file) {
      const id = uid()
      let path: string | null = null
      if (file) {
        path = `documents/${id}/${input.fileName ?? "fichier"}`
        await idbSet(`file:${path}`, file)
      }
      const doc: DocumentItem = {
        id,
        title: input.title ?? "Sans titre",
        categoryId: input.categoryId ?? null,
        kind: input.kind ?? "other",
        fileName: input.fileName ?? null,
        size: file?.size ?? input.size ?? null,
        path,
        url: input.url ?? null,
        source: input.source ?? null,
        callId: input.callId ?? null,
        createdBy: currentMember(),
        createdAt: now(),
      }
      state = { ...state, documents: [...state.documents, doc] }
      save()
      return doc
    },

    async updateDocument(id, patch) {
      let updated: DocumentItem | undefined
      state = {
        ...state,
        documents: state.documents.map((d) => (d.id === id ? (updated = { ...d, ...patch }) : d)),
      }
      save()
      if (!updated) throw new Error("Document introuvable")
      return updated
    },

    async deleteDocument(doc) {
      if (doc.path) await idbDel(`file:${doc.path}`)
      state = { ...state, documents: state.documents.filter((d) => d.id !== doc.id) }
      save()
    },

    async getFileUrl(doc) {
      if (doc.kind === "link") return doc.url ?? null
      if (!doc.path) return null
      const category = state.categories.find((c) => c.id === doc.categoryId)
      return fileUrl(doc.path, () =>
        makeDemoPdf(doc.title, `${category?.name ?? "Bibliothèque"} - source : ${doc.source ?? "Nous"}`, [
          "Ce document est un exemple généré pour la démonstration d'OFM Workspace.",
          "Glisse tes vrais fichiers dans la bibliothèque : ils remplaceront ces exemples et seront rangés dans la bonne catégorie.",
          "Chaque document peut être relié à l'appel dont il provient, pour tout retrouver au même endroit.",
        ]),
      )
    },

    subscribe(onChange) {
      listeners.add(onChange)
      return () => listeners.delete(onChange)
    },
  }

  return store
}

export function resetDemo() {
  localStorage.removeItem(KEY)
  localStorage.removeItem("ofm.demo.modeles.v1")
}
