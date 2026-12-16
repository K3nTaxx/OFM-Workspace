import { useEffect, type RefObject } from "react"

/** Lettres et chiffres seulement, sans accents : un passage se retrouve quelle que soit sa mise en forme. */
const alnum = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "")

const SELECTOR = "p, li, td, th, h1, h2, h3, h4, blockquote, .transcript-line, [data-text]"

/** Fait défiler jusqu'au passage cité par l'assistant et le surligne un instant. Renvoie false s'il est introuvable. */
export function focusPassage(root: HTMLElement, passage: string) {
  const full = alnum(passage)
  if (full.length < 8) return false
  // Le début d'une réplique (heure, « Speaker 2 : ») n'est pas toujours affiché tel quel : on cherche plutôt un morceau du milieu
  const probes = [full.slice(12, 72), full.slice(0, 48), full.slice(-48)].filter((p) => p.length >= 12)
  let best: HTMLElement | null = null
  let bestLen = Infinity
  for (const el of root.querySelectorAll<HTMLElement>(SELECTOR)) {
    const text = alnum(el.dataset.text ?? el.textContent ?? "")
    if (text.length < bestLen && probes.some((p) => text.includes(p))) {
      best = el
      bestLen = text.length
    }
  }
  if (!best) return false
  const el = best
  el.scrollIntoView({ block: "center", behavior: "smooth" })
  // Le surlignage part une fois le défilement terminé, pour qu'on le voie en entier
  const scroller = el.closest<HTMLElement>(".page-scroll")
  const first = scroller?.scrollTop ?? 0
  let last = first
  let still = 0
  const started = performance.now()
  const wait = () => {
    const top = scroller?.scrollTop ?? 0
    const elapsed = performance.now() - started
    still = top === last ? still + 1 : 0
    last = top
    // Fini : la page a bougé puis s'est arrêtée, ou elle n'a pas eu besoin de bouger (passage déjà visible)
    const settled = top !== first ? still >= 4 : elapsed > 350
    if (!settled && elapsed < 1600) return void requestAnimationFrame(wait)
    el.dataset.focus = ""
    window.setTimeout(() => delete el.dataset.focus, 2600)
  }
  requestAnimationFrame(wait)
  return true
}

/** Au chargement d'une page ouverte depuis une source (?passage=…), va au passage dès que le contenu est là. */
export function usePassageFocus(ref: RefObject<HTMLElement | null>, passage: string | null, ready: boolean) {
  useEffect(() => {
    if (!passage || !ready) return
    const t = window.setTimeout(() => ref.current && focusPassage(ref.current, passage), 90)
    return () => window.clearTimeout(t)
  }, [ref, passage, ready])
}
