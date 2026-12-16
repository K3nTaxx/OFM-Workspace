/**
 * Sources de la réponse : le modèle écrit le numéro du passage qu'il utilise entre crochets, juste après la phrase
 * (« … deux téléphones [2]. »). On retire ces numéros du texte au fil de l'eau et on les remplace par des renvois :
 * chaque morceau de réponse se termine là où un numéro apparaissait, avec les passages qui l'appuient.
 */
import { terms, type Chunk } from "./recherche.ts"

export interface CiteEvents {
  /** Nouveau morceau de réponse (après un renvoi). */
  block: () => void
  text: (text: string) => void
  cite: (source: string, title: string, text: string) => void
}

/** La ligne ou le paragraphe du passage qui correspond le mieux à la phrase écrite (pour surligner le bon endroit). */
export function bestBlock(chunk: Chunk, sentence: string) {
  const want = new Set(terms(sentence))
  let best = chunk.blocks[0] ?? ""
  let bestScore = -1
  for (const block of chunk.blocks) {
    const words = new Set(terms(block))
    if (!words.size) continue
    let hits = 0
    for (const w of words) if (want.has(w)) hits++
    const score = hits / Math.sqrt(words.size)
    if (score > bestScore) {
      best = block
      bestScore = score
    }
  }
  return best.length > 700 ? `${best.slice(0, 700)}…` : best
}

// Renvoi complet : « [2] », « [1][3] » est lu en deux fois, « [1, 3] » d'un coup
const MARK = /^[ \t]*\[(\d{1,2}(?:\s*[,;]\s*\d{1,2})*)\]/
// Début possible d'un renvoi pas encore fini (on attend la suite du flux)
const PARTIAL = /^[ \t]*\[[\d,; ]{0,12}$/

export function createCiteParser(passages: Chunk[], on: CiteEvents) {
  let buffer = ""
  let blockText = ""
  let needBlock = false

  const emit = (text: string) => {
    if (!text) return
    if (needBlock) {
      on.block()
      blockText = ""
      needBlock = false
    }
    blockText = (blockText + text).slice(-600)
    on.text(text)
  }

  const cite = (numbers: string) => {
    let any = false
    const seen = new Set<number>()
    for (const n of numbers.split(/[,;]/).map((x) => Number(x.trim()))) {
      const chunk = passages[n - 1]
      if (!chunk || seen.has(n)) continue
      seen.add(n)
      any = true
      on.cite(chunk.source, chunk.title, bestBlock(chunk, blockText))
    }
    if (any) needBlock = true
  }

  const run = (final: boolean) => {
    for (;;) {
      const start = buffer.search(/[ \t]*\[/)
      if (start < 0) {
        // Les espaces de fin peuvent précéder un renvoi : gardés jusqu'à la suite
        const keep = final ? "" : (buffer.match(/[ \t]*$/)?.[0] ?? "")
        emit(buffer.slice(0, buffer.length - keep.length))
        buffer = keep
        return
      }
      emit(buffer.slice(0, start))
      buffer = buffer.slice(start)
      const mark = buffer.match(MARK)
      if (mark) {
        cite(mark[1])
        buffer = buffer.slice(mark[0].length)
        continue
      }
      if (!final && PARTIAL.test(buffer)) return
      // Un crochet ordinaire (lien Markdown, case à cocher…) : laissé tel quel
      const bracket = buffer.indexOf("[")
      emit(buffer.slice(0, bracket + 1))
      buffer = buffer.slice(bracket + 1)
    }
  }

  return {
    push(text: string) {
      buffer += text
      run(false)
    },
    end() {
      run(true)
      emit(buffer)
      buffer = ""
    },
  }
}
