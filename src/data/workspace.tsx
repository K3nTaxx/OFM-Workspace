import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useAuth } from "../auth/AuthProvider"
import { supabase } from "../lib/supabase"
import { createDemoStore } from "./demoStore"
import { createSupabaseStore } from "./supabaseStore"
import { photoPath, type Photo } from "../lib/photo"
import { forgetPhotos, rememberPhoto } from "../lib/photoCache"
import type { Call, Category, DataStore, DocumentItem, Expense, Lead, LeadInput, Note, NoteInput } from "./types"

interface WorkspaceValue {
  store: DataStore
  /** Modifie un appel à partir de sa toute dernière version (affiché aussitôt, puis enregistré). */
  patchCall: (id: string, change: (call: Call) => Partial<Call>) => Promise<void>
  calls: Call[]
  categories: Category[]
  documents: DocumentItem[]
  /** Notes personnelles du compte connecté, les plus récentes d'abord. */
  notes: Note[]
  /** Modifie une note : affichée tout de suite, enregistrée ensuite. */
  patchNote: (id: string, patch: NoteInput) => Promise<void>
  /** Dépenses et remboursements de l'équipe, les plus récents d'abord. */
  expenses: Expense[]
  /** Vrai dès que les dépenses ont pu être lues : avant, on n'affiche aucun solde (« quittes » serait faux). */
  expensesReady: boolean
  /** Profils (pistes Tinder) de l'équipe ; `leadsReady` : vrai dès qu'ils ont pu être lus. */
  leads: Lead[]
  leadsReady: boolean
  /** Modifie un profil à partir de sa dernière version (affiché aussitôt, puis enregistré). */
  patchLead: (id: string, change: LeadInput | ((lead: Lead) => LeadInput)) => Promise<void>
  /** Met, change ou retire (`null`) la photo d'un profil ; visible tout de suite, l'ancienne est effacée. */
  setLeadPhoto: (id: string, photo: Photo | null) => Promise<void>
  loaded: boolean
  refresh: () => Promise<void>
}

const WorkspaceContext = createContext<WorkspaceValue | null>(null)

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const memberRef = useRef<string | null>(session?.memberId ?? null)
  memberRef.current = session?.memberId ?? null

  const store = useMemo(
    () => (supabase ? createSupabaseStore(supabase, () => memberRef.current) : createDemoStore(() => memberRef.current)),
    [],
  )

  const [calls, setCalls] = useState<Call[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [documents, setDocuments] = useState<DocumentItem[]>([])
  const [notes, setNotes] = useState<Note[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [expensesReady, setExpensesReady] = useState(false)
  const [leads, setLeads] = useState<Lead[]>([])
  const [leadsReady, setLeadsReady] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const latestCalls = useRef<Call[]>([])
  const latestLeads = useRef<Lead[]>([])
  // Photos en cours d'envoi : un rafraîchissement ne doit pas remettre l'ancienne entre-temps
  const sending = useRef(new Map<string, string>())
  const lastRefresh = useRef(0)

  const refresh = useCallback(async () => {
    // Si plusieurs rafraîchissements se croisent (sauvegarde, temps réel, autre onglet), seul le dernier lancé compte
    const id = ++lastRefresh.current
    try {
      const [c, cat, d, n, e, l] = await Promise.all([
        store.listCalls(),
        store.listCategories(),
        store.listDocuments(),
        // Sans la table des notes (base pas encore mise à jour), le reste du logiciel fonctionne quand même
        store.listNotes().catch(() => [] as Note[]),
        store.listExpenses().catch(() => null),
        store.listLeads().catch(() => null),
      ])
      if (id !== lastRefresh.current) return
      if (e) {
        setExpenses(e.sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date))))
        setExpensesReady(true)
      }
      if (l) {
        latestLeads.current = l.map((x) => (sending.current.has(x.id) ? { ...x, photo: sending.current.get(x.id) } : x))
        setLeads(latestLeads.current)
        setLeadsReady(true)
      }
      setNotes(n.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
      latestCalls.current = c.sort((a, b) => (a.date === b.date ? b.number - a.number : b.date.localeCompare(a.date)))
      setCalls(latestCalls.current)
      setCategories(cat)
      setDocuments(d.sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
    } catch (e) {
      // Base injoignable (réseau, session expirée) : on garde ce qui est affiché plutôt que de bloquer le logiciel
      console.error("Chargement des données impossible", e)
    } finally {
      if (id === lastRefresh.current) setLoaded(true)
    }
  }, [store])

  const patchCall = useCallback<WorkspaceValue["patchCall"]>(
    async (id, change) => {
      const current = latestCalls.current.find((c) => c.id === id)
      if (!current) return
      const patch = change(current)
      // Deux cases cochées très vite : la seconde part de la version où la première est déjà cochée
      latestCalls.current = latestCalls.current.map((c) => (c.id === id ? { ...c, ...patch } : c))
      setCalls(latestCalls.current)
      try {
        await store.updateCall(id, patch)
      } finally {
        await refresh()
      }
    },
    [store, refresh],
  )

  const patchLead = useCallback<WorkspaceValue["patchLead"]>(
    async (id, change) => {
      const current = latestLeads.current.find((l) => l.id === id)
      if (!current) return
      const patch = typeof change === "function" ? change(current) : change
      latestLeads.current = latestLeads.current.map((l) => (l.id === id ? { ...l, ...patch, updatedAt: new Date().toISOString() } : l))
      setLeads(latestLeads.current)
      try {
        await store.updateLead(id, patch)
      } finally {
        await refresh()
      }
    },
    [store, refresh],
  )

  const setLeadPhoto = useCallback<WorkspaceValue["setLeadPhoto"]>(
    async (id, photo) => {
      const before = latestLeads.current.find((l) => l.id === id)?.photo
      const show = (path?: string | null) => {
        latestLeads.current = latestLeads.current.map((l) => (l.id === id ? { ...l, photo: path } : l))
        setLeads(latestLeads.current)
      }
      const path = photo && photoPath(id)
      if (path) {
        rememberPhoto(path, photo)
        sending.current.set(id, path)
      }
      show(path)
      try {
        if (path) await store.savePhoto(path, photo)
        await store.updateLead(id, { photo: path })
        // L'ancienne ne sert plus à rien ; si l'effacement échoue, la nouvelle est quand même en place
        if (before) await store.deletePhoto(before).catch((e) => console.warn("Ancienne photo non effacée :", e))
      } catch (e) {
        if (!path || sending.current.get(id) === path) show(before)
        if (path) store.deletePhoto(path).catch(() => {})
        throw e
      } finally {
        if (sending.current.get(id) === path) sending.current.delete(id)
        await refresh()
      }
    },
    [store, refresh],
  )

  useEffect(() => {
    refresh()
    let timer: number | undefined
    const unsubscribe = store.subscribe(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(refresh, 60)
    })
    return () => {
      window.clearTimeout(timer)
      unsubscribe()
      forgetPhotos()
    }
  }, [store, refresh])

  const patchNote = useCallback<WorkspaceValue["patchNote"]>(
    async (id, patch) => {
      setNotes((all) => all.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: new Date().toISOString() } : n)))
      await store.updateNote(id, patch)
    },
    [store],
  )

  const value = useMemo(
    () => ({ store, patchCall, calls, categories, documents, notes, patchNote, expenses, expensesReady, leads, leadsReady, patchLead, setLeadPhoto, loaded, refresh }),
    [store, patchCall, calls, categories, documents, notes, patchNote, expenses, expensesReady, leads, leadsReady, patchLead, setLeadPhoto, loaded, refresh],
  )
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext)
  if (!ctx) throw new Error("useWorkspace hors WorkspaceProvider")
  return ctx
}
