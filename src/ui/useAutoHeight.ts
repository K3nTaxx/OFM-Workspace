import { useLayoutEffect, type RefObject } from "react"

/** Zone de texte qui grandit avec ce qu'on y écrit, jusqu'à `max` pixels (ensuite elle défile). */
export function useAutoHeight(ref: RefObject<HTMLTextAreaElement | null>, value: string, max: number) {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = "auto"
    const height = el.scrollHeight + el.offsetHeight - el.clientHeight
    el.style.height = `${Math.min(max, height)}px`
    el.style.overflowY = height > max ? "auto" : "hidden"
  }, [ref, value, max])
}
