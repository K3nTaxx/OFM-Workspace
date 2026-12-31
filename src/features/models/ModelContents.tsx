import { ArrowCounterClockwiseIcon, CheckIcon, DownloadSimpleIcon, ImagesIcon, PlusIcon, ShieldCheckIcon, TrashIcon, UploadSimpleIcon } from "@phosphor-icons/react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Segmented, Tag } from "../../components/Controls"
import { fileSize, fmt } from "../../lib/format"
import { authorName, statusOf } from "../../models/catalog"
import { downloadZip, MEDIA, pickFiles } from "../../models/files"
import { MediaGrid, MediaViewer } from "../../models/Gallery"
import { useModels } from "../../models/ModelsProvider"
import type { ModelFile, Room } from "../../models/types"
import { UploadList, useUploads } from "../../models/Uploads"
import { useUI } from "../../ui/UIProvider"
import type { SectionProps } from "./ModelOverview"

type Filter = "all" | "new" | "ok" | "published"

export function ModelContents({ model, d, go }: SectionProps) {
  const { store } = useModels()
  const { toast } = useUI()
  const { add } = useUploads()
  const [filter, setFilter] = useState<Filter>("all")
  const [index, setIndex] = useState<number | null>(null)
  const [zip, setZip] = useState<number | null>(null)
  const close = useCallback(() => setIndex(null), [])
  const count = (s: Filter) => d.contents.filter((f) => f.status === s).length
  // Dans « Tout », ce qu'elle a retiré d'une plateforme passe devant tant que ce n'est pas traité
  const shown = useMemo(
    () => d.contents.filter((f) => filter === "all" || f.status === filter).sort((a, b) => Number(toTakeDown(b)) - Number(toTakeDown(a))),
    [d.contents, filter],
  )
  const heavy = shown.filter((f) => f.path)

  const propose = async () => {
    const files = await pickFiles(MEDIA)
    if (files.length) add(files, { modelId: model.id, purpose: "content" })
  }
  const all = async () => {
    setZip(0)
    await downloadZip(store, heavy, `${model.name} ${fmt(new Date(), "yyyy-MM-dd")}`, setZip).catch((e) => {
      console.error(e)
      toast("Téléchargement impossible. Réessaie.", "error")
    })
    setZip(null)
  }

  if (!model.adultCheckedAt)
    return (
      <div className="empty">
        <ShieldCheckIcon className="empty-icon" size={44} weight="thin" />
        <strong>Majorité à vérifier d'abord</strong>
        {model.name} pourra envoyer ses contenus juste après.
        <button type="button" className="btn btn--primary" onClick={() => go("dossier")}>
          Ouvrir son dossier
        </button>
      </div>
    )

  return (
    <div className="mo-sec">
      <div className="mo-tools">
        <Segmented
          className="mo-filter"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Tout" },
            { value: "new", label: count("new") ? `À voir ${count("new")}` : "À voir" },
            { value: "ok", label: "Validés" },
            { value: "published", label: "Publiés" },
          ]}
        />
        <span className="mo-tools-gap" />
        {heavy.length > 0 && (
          <button type="button" className="btn" disabled={zip !== null} onClick={all}>
            <DownloadSimpleIcon size={15} />
            {zip === null ? "Tout télécharger" : `${zip} sur ${heavy.length}`}
          </button>
        )}
        <button type="button" className="btn" title="Elle doit donner son accord avant qu'il soit publié" onClick={propose}>
          <UploadSimpleIcon size={15} />
          Lui soumettre
        </button>
      </div>
      <UploadList of={(t) => t.modelId === model.id && t.purpose === "content"} gap={16} />
      {shown.length ? (
        <MediaGrid files={shown} side="team" onOpen={(_, i) => setIndex(i)} />
      ) : (
        <div className="empty">
          <ImagesIcon className="empty-icon" size={44} weight="thin" />
          {filter === "all" ? (
            <>
              <strong>Aucun contenu</strong>
              Ce que {model.name} envoie arrive ici.
              <button type="button" className="btn btn--primary" onClick={() => go("taches")}>
                <PlusIcon size={14} weight="bold" /> Lui demander un contenu
              </button>
            </>
          ) : filter === "new" ? (
            "Tout est regardé"
          ) : (
            "Rien ici pour le moment"
          )}
        </div>
      )}
      <RoomLine />
      <MediaViewer files={shown} index={index} onIndex={setIndex} onClose={close} title={(f) => f.name} panel={(f) => <Panel file={f} d={d} name={model.name} />} />
    </div>
  )
}

const toTakeDown = (f: ModelFile) => f.status === "withdrawn" && f.wasPublished && !f.seenAt

/** Place prise par tous les fichiers du site : au-delà de la limite, plus rien ne s'envoie. */
export function RoomLine() {
  const { store, data } = useModels()
  const [room, setRoom] = useState<Room | null>(null)
  useEffect(() => {
    store.room().then(setRoom, () => {})
  }, [store, data.files.length])
  if (!room) return null
  const ratio = Math.min(1, room.used / room.limit)
  return (
    <div className="room" data-full={ratio > 0.8}>
      <span className="tnum">
        {Math.round(room.used / 1048576).toLocaleString("fr-FR")} Mo utilisés sur {Math.round(room.limit / 1048576).toLocaleString("fr-FR")}
      </span>
      <i>
        <span style={{ transform: `scaleX(${Math.max(0.01, ratio)})` }} />
      </i>
    </div>
  )
}

function Panel({ file, d, name }: { file: ModelFile; d: SectionProps["d"]; name: string }) {
  const { store, act } = useModels()
  const { confirm, toast } = useUI()
  const [redo, setRedo] = useState<string | null>(null)
  const task = d.tasks.find((t) => t.id === file.taskId)
  const status = statusOf(file)
  const hers = file.addedBy === "model"

  const set = (patch: Partial<Pick<ModelFile, "status" | "feedback" | "seenAt">>) =>
    act(
      () => store.updateFile(file.id, patch),
      (all) => ({ ...all, files: all.files.map((f) => (f.id === file.id ? { ...f, ...patch } : f)) }),
    )

  return (
    <div className="mp">
      <div className="mp-top">
        <Tag color={status.color}>{status.team}</Tag>
        {task && <span>{task.title}</span>}
      </div>
      <p className="mp-info tnum">
        {hers ? name : authorName(file.addedBy)}, {fmt(new Date(file.createdAt), "d MMMM, HH:mm")}
        {file.size > 0 && ` · ${fileSize(file.size)}`}
        {file.width && file.height ? ` · ${file.width} × ${file.height}` : ""}
      </p>
      {file.note && (
        <p className="mp-said selectable">
          <small>{hers ? name : authorName(file.addedBy)}</small>
          {file.note}
        </p>
      )}
      {file.feedback && (
        <p className="mp-said selectable">
          <small>{hers ? "Ce qu'on lui a dit" : name}</small>
          {file.feedback}
        </p>
      )}

      {file.status === "ask" && <p>{name} doit donner son accord avant la publication.</p>}

      {redo !== null ? (
        <>
          <textarea autoFocus className="textarea" rows={3} maxLength={1000} placeholder="Ce qu'il faut changer" value={redo} onChange={(e) => setRedo(e.target.value)} />
          <div className="mp-acts">
            <button type="button" className="btn btn--ghost" onClick={() => setRedo(null)}>
              Retour
            </button>
            <button type="button" className="btn btn--primary" onClick={() => set({ status: "redo", feedback: redo.trim() || null }).then(() => setRedo(null))}>
              Lui dire
            </button>
          </div>
        </>
      ) : file.status === "new" ? (
        <div className="mp-acts">
          <button type="button" className="btn" onClick={() => setRedo("")}>
            <ArrowCounterClockwiseIcon size={15} /> À refaire
          </button>
          <button type="button" className="btn btn--primary" onClick={() => set({ status: "ok", feedback: null })}>
            <CheckIcon size={15} weight="bold" /> Valider
          </button>
        </div>
      ) : file.status === "ok" ? (
        <div className="mp-acts">
          {hers && (
            <button type="button" className="btn" onClick={() => setRedo("")}>
              <ArrowCounterClockwiseIcon size={15} /> À refaire
            </button>
          )}
          <button type="button" className="btn btn--primary" onClick={() => set({ status: "published" })}>
            <CheckIcon size={15} weight="bold" /> Marquer publié
          </button>
        </div>
      ) : file.status === "published" ? (
        <button type="button" className="btn" onClick={() => set({ status: "ok" })}>
          Pas encore publié
        </button>
      ) : file.status === "redo" && hers ? (
        <button type="button" className="btn" onClick={() => set({ status: "ok", feedback: null })}>
          <CheckIcon size={15} weight="bold" /> Valider quand même
        </button>
      ) : toTakeDown(file) ? (
        <>
          <p>{name} ne veut plus de ce contenu. Retirez-le de toutes les plateformes où il est en ligne.</p>
          <button type="button" className="btn btn--primary" onClick={() => set({ seenAt: new Date().toISOString() })}>
            <CheckIcon size={15} weight="bold" /> C'est retiré partout
          </button>
        </>
      ) : null}

      {file.path && (file.status === "ok" || file.status === "published") && (
        <button
          type="button"
          className="btn btn--ghost mp-out"
          onClick={async () => {
            const ok = await confirm({
              title: "Effacer l'original ?",
              message: `Télécharge-le d'abord : il ne restera ici que son aperçu et sa fiche. Ça libère ${fileSize(file.size)}.`,
              confirmLabel: "Effacer l'original",
              danger: true,
            })
            if (ok && (await act(() => store.freeFile(file)))) toast("Original effacé, aperçu gardé")
          }}
        >
          Effacer l'original
        </button>
      )}
      {(!hers || file.status === "redo" || (file.status === "withdrawn" && !toTakeDown(file))) && (
        <button
          type="button"
          className="btn btn--ghost btn--danger mp-out"
          onClick={async () => (await confirm({ title: "Supprimer ce contenu ?", message: "Il disparaît pour vous et pour elle.", confirmLabel: "Supprimer", danger: true })) && act(() => store.deleteFile(file))}
        >
          <TrashIcon size={15} /> Supprimer
        </button>
      )}
    </div>
  )
}
