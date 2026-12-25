import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react"
import { PhotoCrop } from "../features/PhotoCrop"
import { pickImage, type Photo } from "../lib/photo"

interface PhotoValue {
  /** Cadrer une image (collée, déposée, déjà enregistrée) ; `null` si on ferme sans valider. */
  crop: (image: Blob) => Promise<Photo | null>
  /** Choisir une image sur l'appareil, puis la cadrer. */
  choose: () => Promise<Photo | null>
}

const PhotoContext = createContext<PhotoValue | null>(null)

/** La fenêtre de cadrage, appelée de partout comme une question : on attend la photo prête. */
export function PhotoProvider({ children }: { children: ReactNode }) {
  const [image, setImage] = useState<Blob | null>(null)
  const answer = useRef<((p: Photo | null) => void) | null>(null)

  const finish = useCallback((photo: Photo | null) => {
    answer.current?.(photo)
    answer.current = null
    setImage(null)
  }, [])

  const crop = useCallback<PhotoValue["crop"]>((blob) => {
    // Une autre image arrive pendant le cadrage : elle remplace la première
    answer.current?.(null)
    // Le clavier du téléphone cacherait la photo
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setImage(blob)
    return new Promise((resolve) => (answer.current = resolve))
  }, [])

  const choose = useCallback<PhotoValue["choose"]>(async () => {
    const file = await pickImage()
    return file ? crop(file) : null
  }, [crop])

  const value = useMemo(() => ({ crop, choose }), [crop, choose])
  return (
    <PhotoContext.Provider value={value}>
      {children}
      <PhotoCrop image={image} onDone={finish} onClose={() => finish(null)} />
    </PhotoContext.Provider>
  )
}

export function usePhotoPicker() {
  const value = useContext(PhotoContext)
  if (!value) throw new Error("usePhotoPicker doit être utilisé dans PhotoProvider")
  return value
}
