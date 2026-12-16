/**
 * Texte des documents de la bibliothèque, pour que l'assistant puisse y chercher.
 *
 *   npm run textes            → lit tous les PDF / Word / textes qui n'ont pas encore leur texte
 *   npm run textes -- --tout  → relit tout (après un changement de méthode de lecture)
 *
 * Utilisé aussi par npm run documents juste après chaque envoi. Les images et vidéos ne sont cherchées que par
 * leur titre.
 */
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import JSZip from "jszip"
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs"
import { adminClient } from "./appels.mjs"

const clean = (s) =>
  s
    // Caractères de contrôle (le caractère nul est refusé par la base) et espaces insécables
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()

/** Découpe un long texte sans pages (Word, .txt) en « pages » d'environ 3 000 caractères, sur les paragraphes. */
function paginate(text) {
  const pages = []
  let cur = ""
  for (const para of clean(text).split(/\n{2,}|\n/)) {
    if (cur && cur.length + para.length > 3000) {
      pages.push(cur)
      cur = ""
    }
    cur += (cur ? "\n" : "") + para
  }
  if (cur.trim()) pages.push(cur)
  return pages
}

async function pdfPages(data) {
  const task = getDocument({ data: new Uint8Array(data), isEvalSupported: false, useSystemFonts: true, verbosity: 0 })
  const doc = await task.promise
  const pages = []
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const content = await page.getTextContent()
    let out = ""
    let prev = null
    for (const item of content.items) {
      if (!("str" in item)) continue
      // Changement de ligne sans fin de ligne marquée (titres, colonnes) : on revient à la ligne.
      // Deux morceaux éloignés sur la même ligne, sans espace entre eux : on en remet un.
      if (prev && !prev.hasEOL && item.str && !out.endsWith("\n") && Math.abs(item.transform[5] - prev.transform[5]) > 2) out += "\n"
      else if (prev && !prev.hasEOL && item.str && !/\s$/.test(out) && !/^\s/.test(item.str)) {
        const gap = item.transform[4] - (prev.transform[4] + prev.width)
        if (gap > 1) out += " "
      }
      out += item.str + (item.hasEOL ? "\n" : "")
      prev = item
    }
    pages.push(clean(out))
    page.cleanup()
  }
  await task.destroy()
  return pages
}

async function docxText(data) {
  const zip = await JSZip.loadAsync(data)
  const xml = await zip.file("word/document.xml")?.async("string")
  if (!xml) return ""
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

/** Pages de texte d'un fichier, ou null si ce type ne se lit pas (image, vidéo…). */
export async function extractPages(data, fileName) {
  const ext = (fileName ?? "").toLowerCase().split(".").pop()
  if (ext === "pdf") return pdfPages(data)
  if (ext === "docx") return paginate(await docxText(data))
  if (["txt", "md", "csv"].includes(ext)) return paginate(new TextDecoder().decode(data))
  return null
}

/** Lit le fichier et enregistre son texte. Renvoie le nombre de pages lues (0 si rien à lire). */
export async function saveText(admin, docId, fileName, data) {
  const pages = await extractPages(data, fileName)
  if (!pages || !pages.some((p) => p.trim())) return 0
  const res = await admin.from("document_texts").upsert({ document_id: docId, pages, extracted_at: new Date().toISOString() })
  if (res.error) throw new Error(res.error.message)
  return pages.length
}

async function backfill(all) {
  const admin = adminClient()
  const { data: docs, error } = await admin.from("documents").select("id,title,file_name,path").not("path", "is", null)
  if (error) throw new Error(error.message)
  const { data: done } = await admin.from("document_texts").select("document_id")
  const have = new Set((done ?? []).map((d) => d.document_id))
  let read = 0
  for (const d of docs) {
    if (!all && have.has(d.id)) continue
    const ext = (d.file_name ?? "").toLowerCase().split(".").pop()
    if (!["pdf", "docx", "txt", "md", "csv"].includes(ext)) continue
    try {
      const file = await admin.storage.from("files").download(d.path)
      if (file.error) throw new Error(file.error.message)
      const n = await saveText(admin, d.id, d.file_name, await file.data.arrayBuffer())
      read++
      console.log(n ? `✓ ${d.title} (${n} page${n > 1 ? "s" : ""})` : `• ${d.title} : aucun texte trouvé (document scanné ?)`)
    } catch (e) {
      console.log(`✗ ${d.title} : ${e.message}`)
    }
  }
  console.log(read ? `\n${read} document${read > 1 ? "s" : ""} lu${read > 1 ? "s" : ""}.` : "Tous les documents ont déjà leur texte.")
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await backfill(process.argv.includes("--tout"))
}
