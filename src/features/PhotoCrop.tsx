import { MinusIcon, PlusIcon } from "@phosphor-icons/react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Sheet } from "../components/Overlays"
import { clampCrop, firstCrop, loadImage, makePhoto, sizeAt, zoomOf, type Crop, type Photo } from "../lib/photo"
import { useUI } from "../ui/UIProvider"

/** « Cadrer la photo » : on glisse pour placer le visage dans le rond, on pince (ou molette, ou curseur) pour zoomer. */
export function PhotoCrop({ image, onDone, onClose }: { image: Blob | null; onDone: (p: Photo) => void; onClose: () => void }) {
  // Pendant que la fenêtre se referme, la photo reste affichée
  const [seen, setSeen] = useState(image)
  if (image && image !== seen) setSeen(image)
  const shown = image ?? seen
  return (
    <Sheet open={!!image} onClose={onClose} title="Cadrer la photo" width={404} className="sheet--photo">
      {shown && <Cropper key={shown.size + (shown instanceof File ? shown.name + shown.lastModified : "")} image={shown} onDone={onDone} onClose={onClose} />}
    </Sheet>
  )
}

function Cropper({ image, onDone, onClose }: { image: Blob; onDone: (p: Photo) => void; onClose: () => void }) {
  const { toast } = useUI()
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [crop, setCrop] = useState<Crop | null>(null)
  const [side, setSide] = useState(0)
  const [busy, setBusy] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())

  useEffect(() => {
    const url = URL.createObjectURL(image)
    let on = true
    loadImage(url).then(
      (loaded) => {
        if (!on) return
        setImg(loaded)
        setCrop(firstCrop(loaded))
      },
      () => {
        if (!on) return
        toast("Photo illisible. Essaie avec un JPG, un PNG ou une capture d'écran.", "error")
        onClose()
      },
    )
    return () => {
      on = false
      URL.revokeObjectURL(url)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image])

  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const measure = () => setSide(el.clientWidth)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  /** Déplace de (dx, dy) et zoome autour du point (ax, ay), en pixels de l'écran depuis le centre du cadre. */
  const adjust = (dx: number, dy: number, factor = 1, ax = 0, ay = 0) =>
    setCrop((c) => {
      if (!c || !img || !side) return c
      const scale = side / c.size
      const { size } = clampCrop(img, { ...c, size: c.size / factor })
      const next = side / size
      return clampCrop(img, { size, cx: c.cx + ax / scale - (ax + dx) / next, cy: c.cy + ay / scale - (ay + dy) / next })
    })

  // La molette zoome sans faire défiler la page (il faut un écouteur « non passif »)
  const wheel = useRef(adjust)
  wheel.current = adjust
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      wheel.current(0, 0, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2)
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])

  const onPointerMove = (e: React.PointerEvent) => {
    const all = pointers.current
    const before = all.get(e.pointerId)
    if (!before) return
    const now = { x: e.clientX, y: e.clientY }
    const other = [...all].find(([id]) => id !== e.pointerId)?.[1]
    all.set(e.pointerId, now)
    if (!other) return adjust(now.x - before.x, now.y - before.y)
    const r = stage.current!.getBoundingClientRect()
    const gap = (p: { x: number; y: number }) => Math.max(20, Math.hypot(p.x - other.x, p.y - other.y))
    adjust((now.x - before.x) / 2, (now.y - before.y) / 2, gap(now) / gap(before), (before.x + other.x) / 2 - r.left - r.width / 2, (before.y + other.y) / 2 - r.top - r.height / 2)
  }
  const release = (e: React.PointerEvent) => void pointers.current.delete(e.pointerId)

  const save = async () => {
    if (!img || !crop || busy) return
    setBusy(true)
    try {
      onDone(await makePhoto(img, crop))
    } catch (e) {
      console.error(e)
      toast("Photo non traitée. Essaie avec une autre image.", "error")
      setBusy(false)
    }
  }

  const scale = crop && side ? side / crop.size : 0
  return (
    <form
      className="crop"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <div
        ref={stage}
        className="crop-stage"
        tabIndex={0}
        role="img"
        aria-label="Photo à cadrer : glisser pour la placer, flèches et + ou - au clavier"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        }}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        onKeyDown={(e) => {
          const step = { ArrowLeft: [12, 0], ArrowRight: [-12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[e.key]
          if (step) adjust(step[0], step[1])
          else if (e.key === "+" || e.key === "=") adjust(0, 0, 1.12)
          else if (e.key === "-") adjust(0, 0, 1 / 1.12)
          else if (e.key === "Enter") save()
          else return
          e.preventDefault()
        }}
      >
        {img && crop && (
          <img
            className="crop-img"
            src={img.src}
            alt=""
            draggable={false}
            style={{ width: img.naturalWidth, height: img.naturalHeight, transform: `translate(${side / 2 - crop.cx * scale}px, ${side / 2 - crop.cy * scale}px) scale(${scale})` }}
          />
        )}
        <span className="crop-ring" />
      </div>
      <div className="crop-zoom">
        <MinusIcon size={14} />
        <input
          type="range"
          min={0}
          max={1}
          step={0.001}
          aria-label="Zoom"
          disabled={!img}
          value={img && crop ? zoomOf(img, crop.size) : 0}
          style={{ "--at": img && crop ? zoomOf(img, crop.size) : 0 } as React.CSSProperties}
          onChange={(e) => img && setCrop((c) => c && clampCrop(img, { ...c, size: sizeAt(img, Number(e.target.value)) }))}
        />
        <PlusIcon size={14} />
      </div>
      <button type="submit" className="btn btn--primary crop-save" disabled={!img || busy}>
        Enregistrer
      </button>
    </form>
  )
}
