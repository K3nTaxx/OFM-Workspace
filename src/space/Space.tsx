import { ChatCircleIcon, HouseIcon, ImagesIcon, PlusIcon, UserCircleIcon } from "@phosphor-icons/react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom"
import { ConfirmDialog, ContextMenu, Toasts } from "../components/Overlays"
import { dossier } from "../models/catalog"
import { ModelsProvider, useModels } from "../models/ModelsProvider"
import type { ModelsStore } from "../models/types"
import { UploadsProvider } from "../models/Uploads"
import { playEntrance } from "../ui/entrance"
import { UIProvider } from "../ui/UIProvider"
import { auth, previewStore, type Me } from "./auth"
import { SendProvider, useSend } from "./SendSheet"
import { SpaceContents } from "./SpaceContents"
import { SpaceHome } from "./SpaceHome"
import { ChoosePassword, Closed, enter, Login } from "./SpaceLogin"
import { SpaceAccount, SpaceDocuments, SpaceLimits, SpaceMoney } from "./SpaceMe"
import { SpaceMessages } from "./SpaceMessages"

/** Le lien d'accès : /espace#identifiant.CODE. Lu une fois, puis retiré de la barre d'adresse et de l'historique. */
function readLink() {
  const m = window.location.hash.match(/^#([a-z0-9]+-\d{4})\.([A-Z0-9]{5}-[A-Z0-9]{5})$/)
  if (m) window.history.replaceState(null, "", window.location.pathname)
  return m && { login: m[1], code: m[2] }
}
const link = readLink()
const previewId = new URLSearchParams(window.location.search).get("apercu")

type View = { at: "loading" } | { at: "offline" } | { at: "login"; login?: string; notice?: string } | { at: "me"; me: Me } | { at: "preview"; store: ModelsStore }

export function Space() {
  const [view, setView] = useState<View>({ at: "loading" })
  const started = useRef(false)

  const look = useCallback(async () => {
    try {
      const me = await auth.me()
      setView(me ? { at: "me", me } : { at: "login" })
    } catch {
      setView({ at: "offline" })
    }
  }, [])

  useEffect(() => {
    if (started.current) return
    started.current = true
    ;(async () => {
      if (previewId) return setView({ at: "preview", store: await previewStore(previewId) })
      if (!link) return look()
      const me = await auth.me().catch(() => null)
      if (me?.login === link.login && me.state === "ready") return setView({ at: "me", me })
      if (me) await auth.signOut()
      const result = await enter(link.login, link.code).catch(() => "offline" as const)
      if (result === "ok") return look()
      setView({ at: "login", login: link.login, notice: result === "wrong" ? "Ce lien a déjà servi : entre ton mot de passe" : result === "blocked" ? "Ton accès est fermé" : "Pas de connexion internet" })
    })()
  }, [look])

  const out = async () => {
    await auth.signOut()
    setView({ at: "login" })
  }

  if (view.at === "loading") return null
  if (view.at === "offline")
    return (
      <div className="gate">
        <div className="gate-box">
          <h1>Pas de connexion internet</h1>
          <button type="button" className="btn btn--primary" onClick={look}>
            Réessayer
          </button>
        </div>
      </div>
    )
  if (view.at === "login") return <Login key={view.login} login={view.login} notice={view.notice} onIn={look} />
  if (view.at === "me") {
    if (view.me.state === "setup") return <ChoosePassword me={view.me} onDone={look} />
    if (view.me.state !== "ready") return <Closed state={view.me.state} onOut={out} />
  }
  const me = view.at === "me" ? view.me : null
  return (
    <BrowserRouter basename="/espace">
      <UIProvider>
        <ModelsProvider store={view.at === "preview" ? view.store : auth.store}>
          <UploadsProvider>
            <SendProvider>
              <Shell login={me?.login ?? null} onLost={look} onOut={out} />
            </SendProvider>
          </UploadsProvider>
        </ModelsProvider>
        <ContextMenu />
        <ConfirmDialog />
        <Toasts />
      </UIProvider>
    </BrowserRouter>
  )
}

/** Sa fiche et tout ce qui va avec. À n'utiliser que dans une page (la fiche est toujours là). */
export function useMine() {
  const { data } = useModels()
  const model = data.models[0]
  return useMemo(() => ({ model, ...dossier(data, model?.id ?? "") }), [data, model])
}

function Shell({ login, onLost, onOut }: { login: string | null; onLost: () => void; onOut: () => void }) {
  const { ready, store, data } = useModels()
  const app = useRef<HTMLDivElement>(null)
  const here = !!data.models[0]

  // Accès coupé ou renouvelé pendant qu'elle est là : la base ne montre plus rien, on relit où elle en est
  useEffect(() => {
    if (ready && !here && login) onLost()
  }, [ready, here, login, onLost])

  useEffect(() => {
    const seen = () => document.visibilityState === "visible" && store.seen().catch(() => {})
    seen()
    document.addEventListener("visibilitychange", seen)
    return () => document.removeEventListener("visibilitychange", seen)
  }, [store])

  // Un accès coupé n'envoie rien en direct (la base ne lui parle plus) : on demande régulièrement si elle est toujours là
  useEffect(() => {
    if (!login) return
    const check = async () => {
      if (document.visibilityState !== "visible") return
      const me = await auth.me().catch(() => undefined)
      if (me !== undefined && me?.state !== "ready") onLost()
    }
    const timer = window.setInterval(check, 20_000)
    document.addEventListener("visibilitychange", check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", check)
    }
  }, [login, onLost])

  useLayoutEffect(() => {
    if (here && app.current) playEntrance(app.current, "startup")
  }, [here])

  if (!here) return null
  return (
    <div
      ref={app}
      className="app sp-app"
      data-preview={!!previewId}
      onContextMenu={(e) => {
        if (!(e.target as HTMLElement).closest("input, textarea, .selectable")) e.preventDefault()
      }}
    >
      <Nav login={login} />
      <main className="main">
        <Pages login={login} onOut={onOut} />
      </main>
      <Tabs />
      {previewId && (
        <button type="button" className="btn sp-exit" onClick={closePreview}>
          Fermer l'aperçu
        </button>
      )}
    </div>
  )
}

/** Ouvert dans un onglet à part sur ordinateur, à la place du logiciel sur téléphone. */
function closePreview() {
  window.close()
  window.setTimeout(() => window.location.assign(`/modeles?m=${previewId}`), 80)
}

function Pages({ login, onOut }: { login: string | null; onOut: () => void }) {
  const { pathname } = useLocation()
  return (
    <div className="page-stack">
      <div key={pathname} className="page">
        <Routes>
          <Route path="/" element={<SpaceHome />} />
          <Route path="/contenus" element={<SpaceContents />} />
          <Route path="/messages" element={<SpaceMessages />} />
          <Route path="/moi" element={<SpaceAccount login={login} onOut={onOut} />} />
          <Route path="/moi/limites" element={<SpaceLimits />} />
          <Route path="/moi/revenus" element={<SpaceMoney />} />
          <Route path="/moi/documents" element={<SpaceDocuments />} />
          <Route path="*" element={<SpaceHome />} />
        </Routes>
      </div>
    </div>
  )
}

const TABS = [
  { to: "/", label: "Accueil", Icon: HouseIcon },
  { to: "/contenus", label: "Contenus", Icon: ImagesIcon },
  { to: "/messages", label: "Messages", Icon: ChatCircleIcon },
  { to: "/moi", label: "Moi", Icon: UserCircleIcon },
] as const

function useTabs() {
  const { pathname } = useLocation()
  const { messages, contents } = useMine()
  const unread = messages.filter((m) => m.author !== "model" && !m.readAt).length
  const asked = contents.filter((f) => f.status === "ask").length
  return TABS.map((t) => ({ ...t, active: t.to === "/" ? pathname === "/" : pathname.startsWith(t.to), badge: t.to === "/messages" ? unread : t.to === "/contenus" ? asked : 0 }))
}

/** Barre du bas (téléphone), avec le bouton d'envoi au milieu. */
function Tabs() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const tabs = useTabs()
  const send = useSend()
  const item = ({ to, label, Icon, active, badge }: (typeof tabs)[number]) => (
    <button
      key={to}
      type="button"
      className="tabbar-item"
      data-active={active}
      aria-label={badge ? `${label}, ${badge} à voir` : label}
      onClick={() => (active && pathname === to ? document.querySelector(".page-scroll")?.scrollTo({ top: 0, behavior: "smooth" }) : navigate(to))}
    >
      <span className="sp-tab-icon">
        <Icon size={25} weight={active ? "fill" : "regular"} />
        {badge > 0 && <b className="sp-badge tnum">{badge}</b>}
      </span>
      <span>{label}</span>
    </button>
  )
  return (
    <nav className="tabbar" aria-label="Navigation">
      {tabs.slice(0, 2).map(item)}
      <button type="button" className="tabbar-item tabbar-item--ai" onClick={() => send()}>
        <span className="tabbar-ai">
          <PlusIcon size={20} weight="bold" />
        </span>
        <span>Envoyer</span>
      </button>
      {tabs.slice(2).map(item)}
    </nav>
  )
}

/** Barre latérale (ordinateur). */
function Nav({ login }: { login: string | null }) {
  const navigate = useNavigate()
  const tabs = useTabs()
  const send = useSend()
  const { model } = useMine()
  return (
    <aside className="sidebar">
      <div className="sidebar-top sp-brand">
        <img src="/espace-64.png" alt="" draggable={false} />
        Mon espace
      </div>
      <div className="sidebar-scroll">
        <button type="button" className="btn btn--primary sp-send" onClick={() => send()}>
          <PlusIcon size={14} weight="bold" /> Envoyer
        </button>
        {tabs.map(({ to, label, Icon, active, badge }) => (
          <button key={to} type="button" className="nav-item" data-active={active} onClick={() => navigate(to)}>
            <Icon size={17} />
            <span className="nav-item-label">{label}</span>
            {badge > 0 && <span className="nav-badge tnum">{badge}</span>}
          </button>
        ))}
      </div>
      <div className="sidebar-foot">
        <span className="sidebar-user-name">
          {model.name}
          <small>{login ?? "Aperçu"}</small>
        </span>
      </div>
    </aside>
  )
}
