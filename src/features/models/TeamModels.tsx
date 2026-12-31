import { CheckIcon, CopyIcon, EyeIcon, KeyIcon } from "@phosphor-icons/react"
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useLocation } from "react-router-dom"
import { useAuth } from "../../auth/AuthProvider"
import { Sheet } from "../../components/Overlays"
import { fmt, plural } from "../../lib/format"
import { ofName } from "../../lib/leads"
import { supabase } from "../../lib/supabase"
import { accessMessage, dossier } from "../../models/catalog"
import { createDemoModels } from "../../models/demoModels"
import { ModelsProvider, useModels } from "../../models/ModelsProvider"
import { createSupabaseModels } from "../../models/supabaseModels"
import type { Model, ModelsData } from "../../models/types"
import { UploadsProvider } from "../../models/Uploads"
import { useUI } from "../../ui/UIProvider"
import { useIsMobile } from "../../ui/useIsMobile"

const AccessContext = createContext<((id: string) => void) | null>(null)

/** Les modèles, côté équipe : données, envois en cours, fenêtre d'accès et annonces, dans tout le logiciel. */
export function TeamModels({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const me = useRef("")
  me.current = session?.memberId ?? me.current
  const store = useMemo(() => {
    const who = () => me.current
    return import.meta.env.VITE_SUPABASE_URL ? createSupabaseModels(supabase!, import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, who) : createDemoModels(who)
  }, [])
  const [shown, setShown] = useState<string | null>(null)
  return (
    <ModelsProvider store={store}>
      <UploadsProvider>
        <AccessContext.Provider value={setShown}>
          {children}
          <AccessSheet id={shown} onClose={() => setShown(null)} />
        </AccessContext.Provider>
        <Announcer />
      </UploadsProvider>
    </ModelsProvider>
  )
}

/** Ce qu'elle fait est annoncé en direct, où qu'on soit dans le logiciel. */
function Announcer() {
  const { data, ready } = useModels()
  const { toast } = useUI()
  const { pathname, search } = useLocation()
  const known = useRef<Set<string> | null>(null)
  const place = useRef("")
  place.current = pathname === "/modeles" ? search : ""

  useEffect(() => {
    if (!ready) return
    const marks = (d: ModelsData) => [
      ...d.messages.filter((m) => m.author === "model").map((m) => [`m-${m.id}`, m.modelId, "message"] as const),
      ...d.files.filter((f) => f.addedBy === "model" && f.status !== "withdrawn").map((f) => [`f-${f.id}`, f.modelId, f.purpose] as const),
      ...d.files.filter((f) => f.status === "withdrawn").map((f) => [`w-${f.id}`, f.modelId, "withdrawn"] as const),
      ...d.tasks.filter((t) => t.answeredAt).map((t) => [`t-${t.id}-${t.answeredAt}`, t.modelId, "answer"] as const),
      ...d.tasks.filter((t) => t.createdBy === "model").map((t) => [`p-${t.id}`, t.modelId, "slot"] as const),
      ...d.access.filter((a) => a.activatedAt).map((a) => [`a-${a.modelId}`, a.modelId, "open"] as const),
    ]
    const now = marks(data)
    const before = known.current
    known.current = new Set(now.map((x) => x[0]))
    if (!before) return
    const news = new Map<string, number>()
    for (const [id, model, what] of now) if (!before.has(id)) news.set(`${model}|${what}`, (news.get(`${model}|${what}`) ?? 0) + 1)
    for (const [k, n] of news) {
      const [model, what] = k.split("|")
      const name = data.models.find((m) => m.id === model)?.name
      const q = new URLSearchParams(place.current)
      if (!name || (what === "message" && q.get("m") === model && q.get("s") === "messages")) continue
      toast(
        {
          message: `${name} t'a écrit`,
          content: `${name} a envoyé ${plural(n, "contenu", "contenus")}`,
          document: `${name} a ajouté un document`,
          withdrawn: `${name} a retiré ${plural(n, "contenu", "contenus")}`,
          answer: `${name} a répondu à une demande`,
          slot: `${name} propose une date`,
          open: `${name} a ouvert son espace`,
        }[what]!,
        "info",
      )
    }
  }, [data, ready, toast])
  return null
}

const copyText = (text: string) =>
  navigator.clipboard.writeText(text).then(
    () => true,
    () => false,
  )

export function useModelActions() {
  const { store, data, act, refresh } = useModels()
  const { toast, confirm } = useUI()
  const showAccess = useContext(AccessContext)
  const mobile = useIsMobile()
  if (!showAccess) throw new Error("useModelActions hors TeamModels")

  const copy = async (text: string, done: string) => {
    if (await copyText(text)) toast(done)
    else toast("Copie refusée par le navigateur", "error")
  }

  /** Crée sa fiche et ses identifiants (ou retrouve ceux déjà créés pour ce profil), puis montre le message à lui envoyer. */
  const create = async (name: string, leadId?: string | null) => {
    try {
      const id = await store.create(name, leadId)
      await refresh()
      showAccess(id)
      return id
    } catch (e) {
      console.error(e)
      toast(`L'espace ${ofName(name)} n'a pas pu être créé. Réessaie.`, "error")
      return null
    }
  }

  /** Profil sorti de « Nos modèles » : un espace jamais ouvert et encore vide disparaît avec, sinon on n'y touche pas. */
  const undo = async (leadId: string) => {
    const now = await store.load().catch(() => data)
    const access = now.access.find((a) => a.leadId === leadId)
    if (!access) return
    const d = dossier(now, access.modelId)
    const used = access.activatedAt || access.notes || Object.keys(access.steps).length || d.tasks.length || d.contents.length || d.documents.length || d.messages.length || d.payments.length
    if (used) toast("Son espace reste ouvert dans Modèles", "info")
    else await act(() => store.remove(access.modelId))
  }

  const newCode = async (m: Model) => {
    const active = data.access.find((a) => a.modelId === m.id)?.activatedAt
    if (active) {
      const ok = await confirm({ title: `Nouveau code pour ${m.name} ?`, message: "Son mot de passe actuel ne marchera plus : elle en choisira un autre avec ce code.", confirmLabel: "Créer un code" })
      if (!ok) return
    }
    if (await act(() => store.newCode(m.id))) showAccess(m.id)
  }

  const block = async (m: Model, blocked: boolean) => {
    if (blocked) {
      const ok = await confirm({ title: `Couper l'accès ${ofName(m.name)} ?`, message: "Elle n'a plus accès à rien et ne peut plus revenir. Rien n'est effacé.", confirmLabel: "Couper", danger: true })
      if (!ok) return
    }
    if (await act(() => store.block(m.id, blocked))) toast(blocked ? "Accès coupé" : "Accès rétabli")
  }

  const remove = async (m: Model) => {
    const files = data.files.filter((f) => f.modelId === m.id).length
    const ok = await confirm({
      title: `Supprimer ${m.name} ?`,
      message: `Son accès, ses messages, ses limites, ses relevés${files ? ` et ses ${plural(files, "fichier", "fichiers")}` : ""} sont effacés pour tout le monde, sans retour possible. Sa fiche dans Profils outreach reste.`,
      confirmLabel: "Supprimer",
      danger: true,
    })
    return ok && (await act(() => store.remove(m.id)))
  }

  /** Ce qu'elle voit, sans rien pouvoir écrire. Sur téléphone, dans la même fenêtre (l'app installée n'a pas d'onglets). */
  const preview = (id: string) => {
    if (mobile) window.location.assign(`/espace?apercu=${id}`)
    else window.open(`/espace?apercu=${id}`, "_blank")
  }

  return { copy, create, undo, newCode, block, remove, preview, showAccess: useCallback(showAccess, [showAccess]) }
}

/** Ce qu'on lui envoie : le lien qui ouvre son espace, à coller sur WhatsApp ou Insta. */
function AccessSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  return (
    <Sheet open={!!id} onClose={onClose} title="Son accès" width={460}>
      {id && <AccessBody id={id} />}
    </Sheet>
  )
}

function AccessBody({ id }: { id: string }) {
  const { data } = useModels()
  const { copy, preview, newCode } = useModelActions()
  const model = data.models.find((m) => m.id === id)
  const access = data.access.find((a) => a.modelId === id)
  if (!model || !access?.login) return null
  const valid = access.code && Date.parse(access.codeExpiresAt ?? "") > Date.now()
  return (
    <div className="acc">
      <h3>L'espace {ofName(model.name)} est prêt</h3>
      {valid ? (
        <>
          <p className="acc-msg selectable">{accessMessage(model.name, access)}</p>
          <button type="button" className="btn btn--primary acc-go" onClick={() => copy(accessMessage(model.name, access), "Message copié : colle-le à " + model.name)}>
            <CopyIcon size={16} /> Copier le message
          </button>
          <Credentials id={id} />
          <p className="acc-hint">Le code marche une fois, jusqu'au {fmt(new Date(access.codeExpiresAt!), "d MMMM")}. Elle choisit ensuite son mot de passe, que vous ne voyez pas.</p>
        </>
      ) : (
        <button type="button" className="btn btn--primary acc-go" onClick={() => newCode(model)}>
          <KeyIcon size={16} /> Créer un nouveau code
        </button>
      )}
      <button type="button" className="btn acc-go" onClick={() => preview(id)}>
        <EyeIcon size={16} /> Voir comme elle
      </button>
    </div>
  )
}

/** Identifiant et code (ou mot de passe choisi), copiables d'un clic. */
export function Credentials({ id }: { id: string }) {
  const { data } = useModels()
  const { copy } = useModelActions()
  const a = data.access.find((x) => x.modelId === id)
  if (!a?.login) return null
  const expired = Date.parse(a.codeExpiresAt ?? "") < Date.now()
  return (
    <dl className="cred">
      <div>
        <dt>Identifiant</dt>
        <dd className="selectable">{a.login}</dd>
        <button type="button" className="btn btn--ghost btn--icon" aria-label="Copier l'identifiant" title="Copier" onClick={() => copy(a.login!, "Identifiant copié")}>
          <CopyIcon size={15} />
        </button>
      </div>
      {a.code ? (
        <div>
          <dt>Code provisoire</dt>
          <dd className="selectable" data-off={expired}>
            {expired ? "Expiré" : a.code}
          </dd>
          {!expired && (
            <button type="button" className="btn btn--ghost btn--icon" aria-label="Copier le code" title="Copier" onClick={() => copy(a.code!, "Code copié")}>
              <CopyIcon size={15} />
            </button>
          )}
        </div>
      ) : (
        <div>
          <dt>Mot de passe</dt>
          <dd>
            <CheckIcon size={13} weight="bold" /> Choisi par elle
          </dd>
        </div>
      )}
    </dl>
  )
}
