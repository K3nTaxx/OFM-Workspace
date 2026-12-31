import { CaretLeftIcon, CaretRightIcon, DownloadSimpleIcon, FileIcon, FilePdfIcon, FileVideoIcon, ImageIcon, PlayIcon, XIcon } from "@phosphor-icons/react"
import { AnimatePresence, motion, type PanInfo } from "framer-motion"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { fileSize } from "../lib/format"
import { useLayer } from "../ui/layers"
import { useUI } from "../ui/UIProvider"
import { useIsMobile } from "../ui/useIsMobile"
import { statusOf } from "./catalog"
import { downloadFile, readFile } from "./files"
import { useModels } from "./ModelsProvider"
import type { ModelFile } from "./types"
import { useFileUrl } from "./urls"

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`

const GLYPH = { photo: ImageIcon, video: FileVideoIcon, file: FileIcon }
export const FileMark = ({ file, size = 24 }: { file: ModelFile; size?: number }) => {
  const Icon = file.mime === "application/pdf" ? FilePdfIcon : GLYPH[file.kind]
  return <Icon size={size} weight="light" />
}

export function Thumb({ file }: { file: ModelFile }) {
  const url = useFileUrl(file.thumb)
  const instant = useRef(!!url).current
  return (
    <span className="md-thumb">
      {file.thumb ? url && <img src={url} alt="" draggable={false} data-soft={!instant} /> : <FileMark file={file} />}
      {file.kind === "video" && (
        <span className="md-time tnum">
          <PlayIcon size={9} weight="fill" />
          {file.seconds ? clock(file.seconds) : ""}
        </span>
      )}
    </span>
  )
}

/** La grille des contenus : l'image, et son état dessous (dit à l'équipe ou à la modèle). */
export function MediaGrid({ files, side, onOpen }: { files: ModelFile[]; side: "team" | "her"; onOpen: (f: ModelFile, i: number) => void }) {
  return (
    <div className="md-grid">
      {files.map((f, i) => (
        <button key={f.id} type="button" className="md-cell" data-status={f.status} aria-label={`${f.name}, ${statusOf(f)[side]}`} onClick={() => onOpen(f, i)}>
          <Thumb file={f} />
          <span className="md-state">
            <span className="dot" data-color={statusOf(f).color} />
            <span>{statusOf(f)[side]}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

/** Un fichier en grand. Une vidéo envoyée en morceaux est recollée à la demande. */
function Full({ file }: { file: ModelFile }) {
  const { store } = useModels()
  const whole = file.path && file.parts === 1 && file.kind !== "file" ? `${file.path}/0` : null
  const url = useFileUrl(whole)
  const thumb = useFileUrl(file.thumb)
  const [loaded, setLoaded] = useState(false)
  const [broken, setBroken] = useState(false)
  const [joined, setJoined] = useState<{ ratio: number; url?: string } | null>(null)
  const made = useRef<string | undefined>(undefined)
  useEffect(() => () => void (made.current && URL.revokeObjectURL(made.current)), [])

  const join = async () => {
    setJoined({ ratio: 0 })
    try {
      made.current = URL.createObjectURL(await readFile(store, file, (ratio) => setJoined({ ratio })))
      setJoined({ ratio: 1, url: made.current })
    } catch {
      setJoined(null)
      setBroken(true)
    }
  }

  const src = joined?.url ?? url
  if (!file.path || file.kind === "file" || broken)
    return (
      <div className="mv-none">
        {file.thumb && thumb ? <img src={thumb} alt="" draggable={false} /> : <FileMark file={file} size={54} />}
        <strong>{file.name}</strong>
        <span>{!file.path ? (file.status === "withdrawn" ? "Fichier effacé" : "Original effacé du site") : broken ? "Ce format ne s'affiche pas ici : télécharge-le" : fileSize(file.size)}</span>
      </div>
    )
  if (file.kind === "video")
    return src ? (
      <video key={src} src={src} poster={thumb ?? undefined} controls playsInline preload="metadata" onError={() => setBroken(true)} onPointerDown={(e) => e.stopPropagation()} />
    ) : file.parts > 1 ? (
      <div className="mv-none">
        {thumb && <img src={thumb} alt="" draggable={false} />}
        <button type="button" className="btn btn--primary" disabled={!!joined} onClick={join}>
          {joined ? `Chargement ${Math.round(joined.ratio * 100)} %` : `Lire la vidéo (${fileSize(file.size)})`}
        </button>
      </div>
    ) : (
      <span className="spinner" />
    )
  return (
    <>
      {!loaded && thumb && <img src={thumb} alt="" draggable={false} className="mv-low" />}
      {src && <img src={src} alt={file.name} draggable={false} data-loaded={loaded} onLoad={() => setLoaded(true)} onError={() => setBroken(true)} />}
    </>
  )
}

/** Visionneuse plein écran : flèches ou glisser pour changer de fichier, tirer vers le bas pour fermer. */
export function MediaViewer({ files, index, onIndex, onClose, title, panel }: { files: ModelFile[]; index: number | null; onIndex: (i: number) => void; onClose: () => void; title: (f: ModelFile) => string; panel: (f: ModelFile) => ReactNode }) {
  const { store } = useModels()
  const { toast } = useUI()
  const mobile = useIsMobile()
  const file = index === null ? null : (files[index] ?? null)
  const open = !!file
  const [busy, setBusy] = useState(false)
  useLayer(open, onClose)

  // Le fichier affiché a disparu (supprimé, sorti du filtre) : on passe au suivant, ou on ferme
  useEffect(() => {
    if (index === null || files[index]) return
    if (files.length) onIndex(files.length - 1)
    else onClose()
  }, [index, files, onIndex, onClose])

  const go = (step: number) => index !== null && files[index + step] && onIndex(index + step)
  const move = useRef(go)
  move.current = go
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.("input, textarea, video")) return
      if (e.key === "ArrowLeft") move.current(-1)
      if (e.key === "ArrowRight") move.current(1)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open])

  const save = async () => {
    if (!file) return
    setBusy(true)
    await downloadFile(store, file).catch(() => toast("Téléchargement impossible. Réessaie.", "error"))
    setBusy(false)
  }

  return createPortal(
    <AnimatePresence>
      {file && (
        <motion.div className="mv" role="dialog" aria-modal aria-label={file.name} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
          <header className="mv-head">
            <button type="button" className="btn btn--ghost btn--icon" aria-label="Fermer" onClick={onClose}>
              <XIcon size={18} />
            </button>
            <span className="mv-title">
              {title(file)}
              {files.length > 1 && (
                <small className="tnum">
                  {index! + 1} sur {files.length}
                </small>
              )}
            </span>
            {file.path ? (
              <button type="button" className="btn btn--ghost btn--icon" aria-label="Télécharger" title="Télécharger" disabled={busy} onClick={save}>
                {busy ? <span className="spinner" /> : <DownloadSimpleIcon size={19} />}
              </button>
            ) : (
              <span className="mv-gap" />
            )}
          </header>
          <div className="mv-stage">
            <motion.div
              key={file.id}
              className="mv-media"
              initial={{ opacity: 0, scale: 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.16 }}
              drag={mobile}
              dragDirectionLock
              dragSnapToOrigin
              dragElastic={0.7}
              dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
              onDragEnd={(_: unknown, i: PanInfo) => {
                if (i.offset.y > 110 && Math.abs(i.offset.y) > Math.abs(i.offset.x)) onClose()
                else if (i.offset.x < -70) go(1)
                else if (i.offset.x > 70) go(-1)
              }}
            >
              <Full file={file} />
            </motion.div>
            {index! > 0 && (
              <button type="button" className="mv-arrow desktop-only" data-side="left" aria-label="Précédent" onClick={() => go(-1)}>
                <CaretLeftIcon size={20} />
              </button>
            )}
            {index! < files.length - 1 && (
              <button type="button" className="mv-arrow desktop-only" data-side="right" aria-label="Suivant" onClick={() => go(1)}>
                <CaretRightIcon size={20} />
              </button>
            )}
          </div>
          <aside key={`p-${file.id}`} className="mv-panel">
            {panel(file)}
          </aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
