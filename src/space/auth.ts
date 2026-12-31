// La connexion de la modèle : identifiant + code provisoire la première fois, puis son mot de passe à elle.
import { createDemoModels, hash, readDemo, writeDemo } from "../models/demoModels"
import { createSupabaseModels } from "../models/supabaseModels"
import type { ModelsStore } from "../models/types"
import { key, sb, url } from "./client"

export interface Me {
  modelId: string
  name: string
  login: string
  /** setup : doit choisir son mot de passe · expired : code trop vieux · blocked : accès coupé. */
  state: "setup" | "ready" | "expired" | "blocked"
}

export type SignIn = "ok" | "wrong" | "blocked" | "offline"

export interface SpaceAuth {
  store: ModelsStore
  me(): Promise<Me | null>
  signIn(login: string, password: string): Promise<SignIn>
  /** Enregistre son mot de passe ; la première fois, ça ouvre son espace et efface le code provisoire. */
  setPassword(password: string): Promise<void>
  signOut(): Promise<void>
}

/** Un compte se connecte avec une adresse : l'identifiant en tient lieu, sur un domaine qui n'existe pas. */
const emailOf = (login: string) => `${login}@espace.invalid`

function real(): SpaceAuth {
  const auth = sb!.auth
  return {
    store: createSupabaseModels(sb!, url, key, () => "model"),
    async me() {
      const { data: s } = await auth.getSession()
      if (!s.session) return null
      const { data, error } = await sb!.rpc("model_me")
      if (error) throw new Error(error.message)
      const d = data as { model_id: string; name: string; login: string; state: Me["state"] } | null
      return d && { modelId: d.model_id, name: d.name, login: d.login, state: d.state }
    },
    async signIn(login, password) {
      const { error } = await auth.signInWithPassword({ email: emailOf(login), password })
      if (!error) return "ok"
      if (error.code === "user_banned" || /banned/i.test(error.message)) return "blocked"
      return error.status === 400 ? "wrong" : "offline"
    },
    async setPassword(password) {
      const { error } = await auth.updateUser({ password })
      // Déjà enregistré par un essai coupé en route : il ne reste qu'à ouvrir l'espace
      if (error && error.code !== "same_password") throw new Error(error.message)
      const done = await sb!.rpc("model_activate")
      if (done.error) throw new Error(done.error.message)
    },
    async signOut() {
      await auth.signOut({ scope: "local" })
    },
  }
}

const DEMO_SESSION = "mon-espace.demo"

function demo(): SpaceAuth {
  const id = () => localStorage.getItem(DEMO_SESSION)
  const self: SpaceAuth = {
    store: createDemoModels(() => "model", id),
    async me() {
      const s = readDemo()
      const a = s.access.find((x) => x.modelId === id())
      const m = s.models.find((x) => x.id === id())
      if (!a?.login || !m) return null
      const state = a.blockedAt ? "blocked" : a.activatedAt ? "ready" : Date.parse(a.codeExpiresAt ?? "") < Date.now() ? "expired" : "setup"
      return { modelId: m.id, name: m.name, login: a.login, state }
    },
    async signIn(login, password) {
      const s = readDemo()
      const a = s.access.find((x) => x.login === login)
      if (!a) return "wrong"
      if (a.blockedAt) return "blocked"
      if (a.activatedAt ? s.secrets[a.modelId] !== (await hash(password)) : a.code !== password) return "wrong"
      localStorage.setItem(DEMO_SESSION, a.modelId)
      return "ok"
    },
    async setPassword(password) {
      const secret = await hash(password)
      const at = new Date().toISOString()
      writeDemo((s) => ({
        ...s,
        secrets: { ...s.secrets, [id()!]: secret },
        access: s.access.map((a) => (a.modelId === id() ? { ...a, activatedAt: a.activatedAt ?? at, lastSeenAt: at, code: null, codeExpiresAt: null } : a)),
      }))
    },
    async signOut() {
      localStorage.removeItem(DEMO_SESSION)
    },
  }
  return self
}

// Écrit ainsi, la version en ligne n'embarque pas la démo
export const auth: SpaceAuth = import.meta.env.VITE_SUPABASE_URL ? real() : demo()

/**
 * « Aperçu de son espace », ouvert par l'équipe avec sa propre connexion : on voit ce que la modèle voit, sans pouvoir
 * rien écrire à sa place (la base le refuserait de toute façon).
 */
export async function previewStore(modelId: string): Promise<ModelsStore> {
  const team = import.meta.env.VITE_SUPABASE_URL ? (await import("../lib/supabase")).supabase! : null
  const base = team ? createSupabaseModels(team, url, key, () => "model") : createDemoModels(() => "model", () => modelId)
  const mine = <T extends { modelId: string }>(rows: T[]) => rows.filter((r) => r.modelId === modelId)
  const allowed = new Set<PropertyKey>(["mode", "subscribe", "urls", "downloadUrl", "room"])
  return new Proxy(base, {
    get(target, name) {
      if (name === "load")
        return async () => {
          const d = await target.load()
          return { models: d.models.filter((m) => m.id === modelId), access: [], limits: mine(d.limits), tasks: mine(d.tasks), files: mine(d.files), messages: mine(d.messages), payments: mine(d.payments) }
        }
      if (name === "seen" || name === "readMessages") return async () => {}
      const own = Reflect.get(target, name)
      // Tout ce qui n'est pas une action passe tel quel (dont « then », que JavaScript cherche sur tout ce qu'on attend)
      if (allowed.has(name) || typeof own !== "function") return own
      return async () => {
        throw new Error("Aperçu")
      }
    },
  })
}
