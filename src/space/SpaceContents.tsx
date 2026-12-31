import { CheckIcon, ImagesIcon, PlusIcon, TrashIcon, XIcon } from "@phosphor-icons/react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useSearchParams } from "react-router-dom"
import { Segmented, Tag } from "../components/Controls"
import { Toolbar } from "../components/Toolbar"
import { fmt } from "../lib/format"
import { authorName, isRefused, statusOf } from "../models/catalog"
import { MediaGrid, MediaViewer } from "../models/Gallery"
import { useModels } from "../models/ModelsProvider"
import type { ModelFile } from "../models/types"
import { UploadList } from "../models/Uploads"
import { useUI } from "../ui/UIProvider"
import { useSend } from "./SendSheet"
import { useMine } from "./Space"

type Filter = "all" | "ask" | "redo" | "ok" | "published"
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Tout" },
  { value: "ask", label: "Ton accord" },
  { value: "redo", label: "À refaire" },
  { value: "published", label: "Publiés" },
]

export function SpaceContents() {
  const send = useSend()
  const { contents } = useMine()
  const [params, setParams] = useSearchParams()
  const filter = (params.get("filtre") as Filter) ?? "all"
  const shown = useMemo(() => contents.filter((f) => filter === "all" || (f.status === filter && !isRefused(f))), [contents, filter])
  const [index, setIndex] = useState<number | null>(null)
  const close = useCallback(() => setIndex(null), [])

  // Depuis l'accueil : /contenus?voir=… ouvre directement ce contenu
  const wanted = params.get("voir")
  useEffect(() => {
    if (!wanted) return
    const i = contents.findIndex((f) => f.id === wanted)
    if (i >= 0) setIndex(i)
    setParams({}, { replace: true })
  }, [wanted, contents, setParams])

  return (
    <>
      <Toolbar>
        <div className="toolbar-title">
          Contenus
          {contents.length > 0 && <small className="tnum">{contents.length}</small>}
        </div>
      </Toolbar>
      <div className="page-scroll">
        <div className="sp-col">
          <UploadList of={(t) => t.purpose === "content"} />
          {contents.length > 0 && <Segmented className="sp-filter" value={filter} options={FILTERS} onChange={(v) => setParams(v === "all" ? {} : { filtre: v }, { replace: true })} />}
          {shown.length ? (
            <MediaGrid files={shown} side="her" onOpen={(_, i) => setIndex(i)} />
          ) : (
            <div className="empty">
              <ImagesIcon className="empty-icon" size={44} weight="thin" />
              {contents.length ? (
                "Rien ici pour le moment"
              ) : (
                <>
                  <strong>Aucun contenu</strong>
                  Tes photos et vidéos arrivent directement à l'équipe.
                  <button type="button" className="btn btn--primary" onClick={() => send()}>
                    <PlusIcon size={16} weight="bold" /> Envoyer
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <MediaViewer
        files={shown}
        index={index}
        onIndex={setIndex}
        onClose={close}
        title={(f) => fmt(new Date(f.createdAt), "d MMMM, HH:mm")}
        panel={(f) => <Panel file={f} />}
      />
    </>
  )
}

function Panel({ file }: { file: ModelFile }) {
  const { store, act } = useModels()
  const { confirm, toast } = useUI()
  const { tasks } = useMine()
  const [why, setWhy] = useState<string | null>(null)
  const task = tasks.find((t) => t.id === file.taskId)
  const status = statusOf(file)
  const used = file.status === "ok" || file.status === "published"

  const answer = (ok: boolean) =>
    act(
      () => store.answerFile(file.id, ok, why ?? undefined),
      (d) => ({ ...d, files: d.files.map((f) => (f.id === file.id ? { ...f, status: ok ? "ok" : "redo", feedback: ok ? null : why } : f)) }),
    ).then((done) => done && toast(ok ? "C'est noté : tu es d'accord" : "C'est noté : ce ne sera pas publié"))

  const withdraw = async () => {
    const ok = await confirm({
      title: "Retirer ce contenu ?",
      message: file.status === "published" ? "Le fichier est effacé tout de suite et l'équipe est prévenue de le retirer partout où il est publié." : "Le fichier est effacé tout de suite, pour toi et pour l'équipe.",
      confirmLabel: "Retirer",
      danger: true,
    })
    if (ok && (await act(() => store.withdraw(file)))) toast("Contenu retiré")
  }

  return (
    <div className="mp">
      <div className="mp-top">
        <Tag color={status.color}>{status.her}</Tag>
        {task && <span>{task.title}</span>}
        {file.addedBy !== "model" && <span>Ajouté par {authorName(file.addedBy)}</span>}
      </div>
      {file.note && <p className="selectable">{file.note}</p>}
      {file.feedback && (
        <p className="mp-said selectable" data-tone={file.status === "redo" && !isRefused(file) ? "redo" : undefined}>
          {file.feedback}
        </p>
      )}
      {file.status === "ask" &&
        (why === null ? (
          <div className="mp-acts">
            <button type="button" className="btn" onClick={() => setWhy("")}>
              <XIcon size={16} weight="bold" /> Pas d'accord
            </button>
            <button type="button" className="btn btn--primary" onClick={() => answer(true)}>
              <CheckIcon size={16} weight="bold" /> D'accord
            </button>
          </div>
        ) : (
          <>
            <textarea autoFocus className="textarea" rows={2} maxLength={1000} placeholder="Dire pourquoi (si tu veux)" value={why} onChange={(e) => setWhy(e.target.value)} />
            <div className="mp-acts">
              <button type="button" className="btn btn--ghost" onClick={() => setWhy(null)}>
                Retour
              </button>
              <button type="button" className="btn btn--primary" onClick={() => answer(false)}>
                Répondre non
              </button>
            </div>
          </>
        ))}
      {file.status !== "withdrawn" && file.status !== "ask" && (
        <button type="button" className="btn btn--ghost btn--danger mp-out" onClick={withdraw}>
          <TrashIcon size={16} /> {used ? "Retirer mon accord et ce contenu" : "Retirer"}
        </button>
      )}
    </div>
  )
}

