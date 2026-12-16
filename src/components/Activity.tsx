import { useEffect, useRef, useState } from "react"

/** Indicateur d'activité façon iOS : huit traits qui s'estompent en tournant. */
export function ActivitySpinner({ size = 16, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`ios-spinner ${className}`} style={{ "--s": `${size}px` } as React.CSSProperties} aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <i key={i} style={{ "--i": i } as React.CSSProperties} />
      ))}
    </span>
  )
}

/** Trois points qui ondulent, comme quand quelqu'un écrit dans Messages. */
export function TypingDots({ className = "" }: { className?: string }) {
  return (
    <span className={`typing-dots ${className}`} aria-hidden>
      <i />
      <i />
      <i />
    </span>
  )
}

/** Texte qui s'écrit lettre par lettre quand il change (pas à la première apparition). */
export function TypeText({ text }: { text: string }) {
  const [shown, setShown] = useState(text)
  const previous = useRef(text)
  useEffect(() => {
    if (previous.current === text) return
    previous.current = text
    let i = 0
    const id = window.setInterval(() => {
      i += 1
      setShown(text.slice(0, i))
      if (i >= text.length) window.clearInterval(id)
    }, 24)
    return () => {
      window.clearInterval(id)
      setShown(text)
    }
  }, [text])
  return <>{shown}</>
}
