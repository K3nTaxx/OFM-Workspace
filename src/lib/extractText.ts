/**
 * Texte d'un document ajouté depuis le site (PDF page par page, Word, texte), enregistré pour que l'assistant puisse
 * y chercher. Même lecture que scripts/textes.mjs (côté ordinateur). Chargé seulement à l'ajout d'un document.
 */
import type { SupabaseClient } from "@supabase/supabase-js"
import JSZip from "jszip"
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist"
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url"

GlobalWorkerOptions.workerSrc = workerUrl

const clean = (s: string) =>
  s
    // Caractères de contrôle (le caractère nul est refusé par la base) et espaces insécables
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
    .replace(/[ \t ]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()

/** Long texte sans pages (Word, .txt) découpé en « pages » d'environ 3 000 caractères, sur les paragraphes. */
function paginate(text: string) {
  const pages: string[] = []
  let cur = ""
  for (const para of clean(text).split(/\n+/)) {
    if (cur && cur.length + para.length > 3000) {
      pages.push(cur)
      cur = ""
    }
    cur += (cur ? "\n" : "") + para
  }
  if (cur.trim()) pages.push(cur)
  return pages
}

interface TextItem {
  str: string
  hasEOL: boolean
  transform: number[]
  width: number
}

async function pdfPages(data: ArrayBuffer) {
  const task = getDocument({ data: new Uint8Array(data) })
  const doc = await task.promise
  const pages: string[] = []
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const content = await page.getTextContent()
      let out = ""
      let prev: TextItem | null = null
      for (const raw of content.items) {
        if (!("str" in raw)) continue
        const item = raw as TextItem
        // Changement de ligne sans fin de ligne marquée : retour à la ligne. Deux morceaux éloignés : une espace.
        if (prev && !prev.hasEOL && item.str && !out.endsWith("\n") && Math.abs(item.transform[5] - prev.transform[5]) > 2) out += "\n"
        else if (prev && !prev.hasEOL && item.str && !/\s$/.test(out) && !/^\s/.test(item.str)) {
          if (item.transform[4] - (prev.transform[4] + prev.width) > 1) out += " "
        }
        out += item.str + (item.hasEOL ? "\n" : "")
        prev = item
      }
      pages.push(clean(out))
      page.cleanup()
    }
  } finally {
    await task.destroy()
  }
  return pages
}

async function docxText(data: ArrayBuffer) {
  const zip = await JSZip.loadAsync(data)
  const xml = (await zip.file("word/document.xml")?.async("string")) ?? ""
  return xml
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br[^>]*\/>/g, "\n")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
}

/** Lit le fichier et enregistre son texte (rien pour une image, une vidéo…). Un échec n'empêche pas l'ajout du document. */
export async function saveDocumentText(sb: SupabaseClient, documentId: string, file: Blob, fileName: string) {
  const ext = fileName.toLowerCase().split(".").pop() ?? ""
  const data = await file.arrayBuffer()
  const pages =
    ext === "pdf" ? await pdfPages(data) : ext === "docx" ? paginate(await docxText(data)) : ["txt", "md", "csv"].includes(ext) ? paginate(await file.text()) : null
  if (!pages?.some((p) => p.trim())) return
  await sb.from("document_texts").upsert({ document_id: documentId, pages, extracted_at: new Date().toISOString() })
}
