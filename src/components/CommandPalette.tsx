import { AnimatePresence, motion } from "framer-motion"
import {
  BooksIcon,
  CalendarBlankIcon,
  ChatsCircleIcon,
  FilePdfIcon,
  HouseIcon,
  LinkSimpleIcon,
  MagnifyingGlassIcon,
  NotePencilIcon,
  PlayCircleIcon,
  PlusIcon,
  UploadSimpleIcon,
  UserCircleCheckIcon,
  UsersIcon,
  WalletIcon,
} from "@phosphor-icons/react"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { useNavigate } from "react-router-dom"
import { useWorkspace } from "../data/workspace"
import { relativeDay } from "../lib/format"
import { stageInfo } from "../lib/leads"
import { accessState } from "../models/catalog"
import { useModels } from "../models/ModelsProvider"
import { useUI } from "../ui/UIProvider"
import { useLayer } from "../ui/layers"

interface Item {
  id: string
  group: string
  label: string
  hint?: string
  icon: ReactNode
  keywords: string
  run: () => void
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, openNewCall, openNewDoc, setPreviewDocId } = useUI()
  const { calls, documents, categories, notes, leads, store, refresh } = useWorkspace()
  const { data: space } = useModels()
  const navigate = useNavigate()
  const [q, setQ] = useState("")
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setPaletteOpen(!paletteOpen)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [paletteOpen, setPaletteOpen])

  useLayer(paletteOpen, () => setPaletteOpen(false))

  useEffect(() => {
    if (paletteOpen) {
      setQ("")
      setActive(0)
    }
  }, [paletteOpen])

  const close = () => setPaletteOpen(false)

  const items = useMemo<Item[]>(() => {
    const go = (path: string) => () => navigate(path)
    const base: Item[] = [
      { id: "new-call", group: "Actions", label: "Nouvel appel", hint: "N", icon: <PlusIcon size={16} />, keywords: "ajouter creer appel", run: () => openNewCall() },
      { id: "new-doc", group: "Actions", label: "Ajouter un document", hint: "D", icon: <UploadSimpleIcon size={16} />, keywords: "pdf image video lien fichier importer bibliotheque", run: () => openNewDoc() },
      { id: "go-home", group: "Aller à", label: "Accueil", icon: <HouseIcon size={16} />, keywords: "accueil home", run: go("/") },
      { id: "go-assistant", group: "Aller à", label: "Assistant", icon: <ChatsCircleIcon size={16} />, keywords: "assistant question demander ia", run: go("/assistant") },
      { id: "go-calls", group: "Aller à", label: "Appels", icon: <PlayCircleIcon size={16} />, keywords: "appels galerie", run: go("/appels") },
      { id: "go-cal", group: "Aller à", label: "Calendrier", icon: <CalendarBlankIcon size={16} />, keywords: "calendrier mois", run: go("/appels?vue=calendrier") },
      { id: "go-lib", group: "Aller à", label: "Bibliothèque", icon: <BooksIcon size={16} />, keywords: "bibliotheque pdf documents", run: go("/bibliotheque") },
      { id: "go-notes", group: "Aller à", label: "Notes", icon: <NotePencilIcon size={16} />, keywords: "notes bloc-notes", run: go("/notes") },
      { id: "go-leads", group: "Aller à", label: "Profils outreach", icon: <UsersIcon size={16} />, keywords: "profils outreach filles tinder pistes modeles enzo insta closing", run: go("/profils") },
      { id: "go-models", group: "Aller à", label: "Modèles", icon: <UserCircleCheckIcon size={16} />, keywords: "modeles espace contenus closees messages revenus limites", run: go("/modeles") },
      { id: "go-money", group: "Aller à", label: "Dépenses", icon: <WalletIcon size={16} />, keywords: "depenses argent solde rembourser doit", run: go("/depenses") },
    ]
    base.splice(2, 0, {
      id: "new-lead",
      group: "Actions",
      label: "Nouveau profil",
      icon: <UsersIcon size={16} />,
      keywords: "profil fille tinder piste ajouter modele capture screen conversation",
      run: go("/profils?nouveau=1"),
    })
    base.splice(2, 0, {
      id: "new-expense",
      group: "Actions",
      label: "Nouvelle dépense",
      icon: <WalletIcon size={16} />,
      keywords: "depense argent payer euros achat",
      run: go("/depenses?nouvelle=1"),
    })
    base.splice(2, 0, {
      id: "new-note",
      group: "Actions",
      label: "Nouvelle note",
      icon: <NotePencilIcon size={16} />,
      keywords: "note ecrire bloc-notes liste",
      run: async () => {
        const n = await store.createNote({ title: "", blocks: [{ id: crypto.randomUUID(), type: "text", text: "" }] })
        await refresh()
        navigate(`/notes?note=${n.id}`)
      },
    })
    const noteItems: Item[] = notes.map((n) => ({
      id: `note-${n.id}`,
      group: "Notes",
      label: n.title.trim() || n.blocks.find((b) => b.text.trim())?.text.trim() || "Nouvelle note",
      hint: relativeDay(n.updatedAt.slice(0, 10)),
      icon: <NotePencilIcon size={16} />,
      keywords: n.blocks.map((b) => b.text).join(" "),
      run: go(`/notes?note=${n.id}`),
    }))
    const leadItems: Item[] = leads.map((l) => ({
      id: `lead-${l.id}`,
      group: "Profils outreach",
      label: [l.name, l.age && `${l.age} ans`, l.city].filter(Boolean).join(", "),
      hint: stageInfo(l.stage).label,
      icon: <UsersIcon size={16} />,
      keywords: `${l.job ?? ""} ${l.insta ?? ""} ${l.notes}`,
      run: go(`/profils?profil=${l.id}`),
    }))
    const modelItems: Item[] = space.models.map((m) => ({
      id: `model-${m.id}`,
      group: "Modèles",
      label: m.name,
      hint: accessState(space.access.find((a) => a.modelId === m.id) ?? null).label,
      icon: <UserCircleCheckIcon size={16} />,
      keywords: "modele espace contenus messages",
      run: go(`/modeles?m=${m.id}`),
    }))
    const callItems: Item[] = calls.map((c) => ({
      id: `call-${c.id}`,
      group: "Appels",
      label: `Appel #${c.number} — ${c.title || "Sans titre"}`,
      hint: relativeDay(c.date),
      icon: <PlayCircleIcon size={16} />,
      keywords: `${c.title} ${c.themes.join(" ")} ${c.participants.join(" ")} ${c.summary?.markdown ?? ""}`,
      run: go(`/appels/${c.id}`),
    }))
    const docItems: Item[] = documents.map((d) => ({
      id: `doc-${d.id}`,
      group: "Documents",
      label: d.title,
      hint: categories.find((c) => c.id === d.categoryId)?.name,
      icon: d.kind === "link" ? <LinkSimpleIcon size={16} /> : <FilePdfIcon size={16} />,
      keywords: `${d.title} ${d.fileName ?? ""} ${d.source ?? ""}`,
      run: () => {
        navigate(d.categoryId ? `/bibliotheque?categorie=${d.categoryId}` : "/bibliotheque")
        setPreviewDocId(d.id)
      },
    }))
    return [...base, ...modelItems, ...leadItems, ...callItems, ...noteItems, ...docItems]
  }, [calls, documents, categories, notes, leads, space, store, refresh, navigate, openNewCall, openNewDoc, setPreviewDocId])

  const filtered = useMemo(() => {
    const text = q.trim()
    const nq = norm(text)
    if (!nq) return items.filter((i) => i.group !== "Documents" && i.group !== "Profils outreach").slice(0, 12)
    const found = items.filter((i) => norm(`${i.label} ${i.keywords}`).includes(nq)).slice(0, 30)
    if (text.length < 3) return found
    // Poser la question à l'assistant : en premier si ça ressemble à une question, sinon après les résultats
    const askItem: Item = {
      id: "ask",
      group: "Assistant",
      label: `Demander à l'assistant : « ${text} »`,
      icon: <ChatsCircleIcon size={16} />,
      keywords: "",
      run: () => navigate(`/assistant?q=${encodeURIComponent(text)}`),
    }
    const question = text.endsWith("?") || text.split(/\s+/).length >= 4 || !found.length
    return question ? [askItem, ...found] : [...found, askItem]
  }, [items, q, navigate])

  useEffect(() => setActive(0), [q])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" })
  }, [active])

  const run = (i: Item | undefined) => {
    if (!i) return
    close()
    i.run()
  }

  let lastGroup = ""
  return createPortal(
    <AnimatePresence>
      {paletteOpen && (
        <motion.div
          className="sheet-backdrop"
          style={{ paddingTop: "14vh" }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
          onPointerDown={(e) => e.target === e.currentTarget && close()}
        >
          <motion.div
            className="palette"
            initial={{ opacity: 0, scale: 0.98, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.99, transition: { duration: 0.1 } }}
            transition={{ type: "spring", stiffness: 520, damping: 38 }}
          >
            <div className="palette-input">
              <MagnifyingGlassIcon size={18} />
              <input
                autoFocus
                value={q}
                placeholder="Rechercher un appel, un profil, un document…"
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault()
                    setActive((a) => Math.min(a + 1, filtered.length - 1))
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault()
                    setActive((a) => Math.max(a - 1, 0))
                  } else if (e.key === "Enter") {
                    e.preventDefault()
                    run(filtered[active])
                  } else if (e.key === "Escape") close()
                }}
              />
              <button type="button" className="palette-cancel mobile-only" onClick={close}>
                Annuler
              </button>
            </div>
            <div className="palette-list" ref={listRef}>
              {filtered.length === 0 && <div className="empty">Aucun résultat pour « {q} »</div>}
              {filtered.map((item, index) => {
                const header = item.group !== lastGroup ? item.group : null
                lastGroup = item.group
                return (
                  <div key={item.id}>
                    {header && <div className="palette-group">{header}</div>}
                    <button
                      type="button"
                      className="palette-item"
                      data-index={index}
                      data-active={index === active}
                      onMouseMove={() => setActive(index)}
                      onClick={() => run(item)}
                    >
                      {item.icon}
                      <span>{item.label}</span>
                      {item.hint && <span className="palette-hint">{item.hint}</span>}
                    </button>
                  </div>
                )
              })}
            </div>
            <div className="palette-foot">
              <span>
                <span className="kbd">↑</span>
                <span className="kbd">↓</span> naviguer
              </span>
              <span>
                <span className="kbd">Entrée</span> ouvrir
              </span>
              <span>
                <span className="kbd">Échap</span> fermer
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
