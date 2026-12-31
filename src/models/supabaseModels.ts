// L'espace modèle sur la vraie base. Le même code sert à l'équipe et à la modèle : c'est la base qui trie ce que
// chacun voit et peut faire (supabase/modeles.sql).
import type { SupabaseClient } from "@supabase/supabase-js"
import type { Model, ModelAccess, ModelFile, ModelLimit, ModelMessage, ModelPayment, ModelsStore, ModelTask } from "./types"

type Row = Record<string, unknown>

const BUCKET = "models"
const PAGE = 1000
/** L'offre gratuite de Supabase refuse un envoi de plus de 50 Mo : au-delà, le fichier part en plusieurs morceaux. */
export const PART = 45 * 1024 * 1024

const camel = <T>(r: Row): T => Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()), v])) as T
const snake = (o: object): Row => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v ?? null]))

function must<T>(res: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (res.error) throw new Error(res.error.message)
  return res.data as NonNullable<T>
}

export const partPaths = (f: Pick<ModelFile, "path" | "parts">) => (f.path ? Array.from({ length: f.parts }, (_, i) => `${f.path}/${i}`) : [])
const objectsOf = (f: ModelFile) => [...partPaths(f), ...(f.thumb ? [f.thumb] : [])]

export class RefusedUpload extends Error {}

/** Envoi avec avancement (la bibliothèque Supabase n'en donne pas). */
function put(url: string, headers: Record<string, string>, body: Blob, onProgress: (sent: number) => void, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const stop = () => xhr.abort()
    const end = (fn: () => void) => () => {
      signal.removeEventListener("abort", stop)
      fn()
    }
    if (signal.aborted) return reject(new DOMException("Annulé", "AbortError"))
    signal.addEventListener("abort", stop)
    xhr.open("POST", url)
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => onProgress(Math.min(body.size, e.loaded))
    xhr.onload = end(() => {
      // Un nouvel essai après une coupure peut retrouver le morceau déjà arrivé en entier
      if (xhr.status < 300 || /already exists|Duplicate/i.test(xhr.responseText)) resolve()
      else if (xhr.status >= 500 || xhr.status === 429) reject(new Error(`Envoi interrompu (${xhr.status})`))
      else reject(new RefusedUpload(xhr.responseText))
    })
    xhr.onerror = end(() => reject(new Error("Réseau coupé")))
    xhr.onabort = end(() => reject(new DOMException("Annulé", "AbortError")))
    const form = new FormData()
    form.append("cacheControl", "3600")
    form.append("", body)
    xhr.send(form)
  })
}

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms))

export function createSupabaseModels(sb: SupabaseClient, url: string, key: string, me: () => string): ModelsStore {
  const box = () => sb.storage.from(BUCKET)
  const call = async (fn: string, args?: Row) => must(await sb.rpc(fn, args)) as unknown

  const upload = async (path: string, blob: Blob, onProgress: (sent: number) => void, signal: AbortSignal) => {
    for (let attempt = 0; ; attempt++) {
      const { data } = await sb.auth.getSession()
      const token = data.session?.access_token
      if (!token) throw new Error("Session expirée")
      try {
        return await put(`${url}/storage/v1/object/${BUCKET}/${path}`, { apikey: key, authorization: `Bearer ${token}`, "x-upsert": "false" }, blob, onProgress, signal)
      } catch (e) {
        // Réseau instable : trois nouvelles tentatives avant d'abandonner ; un refus de la base est définitif
        if (e instanceof RefusedUpload || (e as Error).name === "AbortError" || attempt >= 3) throw e
        await wait(1200 * 2 ** attempt)
      }
    }
  }

  const erase = async (paths: string[]) => {
    for (let i = 0; i < paths.length; i += 100) must(await box().remove(paths.slice(i, i + 100)))
  }

  const everythingUnder = async (folder: string): Promise<string[]> => {
    const out: string[] = []
    for (const entry of must(await box().list(folder, { limit: PAGE }))) {
      const path = `${folder}/${entry.name}`
      if (entry.id) out.push(path)
      else out.push(...(await everythingUnder(path)))
    }
    return out
  }

  const store: ModelsStore = {
    mode: "supabase",

    async load() {
      const all = (table: string, order: string) => sb.from(table).select("*").order(order, { ascending: false }).limit(PAGE)
      const [models, access, limits, tasks, files, messages, payments] = await Promise.all([
        all("models", "created_at"),
        sb.from("model_private").select("*"),
        sb.from("model_limits").select("*").limit(PAGE),
        all("model_tasks", "created_at"),
        all("model_files", "created_at"),
        all("model_messages", "created_at"),
        all("model_payments", "month"),
      ])
      return {
        models: must(models).map(camel<Model>),
        access: must(access).map(camel<ModelAccess>),
        limits: must(limits).map(camel<ModelLimit>),
        tasks: must(tasks).map(camel<ModelTask>),
        files: must(files).map(camel<ModelFile>),
        messages: must(messages).map(camel<ModelMessage>).reverse(),
        payments: must(payments).map(camel<ModelPayment>),
      }
    },

    subscribe(onChange) {
      let channel = sb.channel(`modeles-${crypto.randomUUID()}`)
      for (const table of ["models", "model_private", "model_limits", "model_tasks", "model_files", "model_messages", "model_payments"])
        channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, onChange)
      channel.subscribe()
      return () => void sb.removeChannel(channel)
    },

    async create(name, leadId) {
      return (await call("model_create", { p_name: name, p_lead: leadId ?? null })) as string
    },
    async updateModel(id, patch) {
      must(await sb.from("models").update(snake(patch)).eq("id", id).select("id").single())
    },
    async updateAccess(id, patch) {
      must(await sb.from("model_private").update(snake(patch)).eq("model_id", id).select("model_id").single())
    },
    async newCode(id) {
      return (await call("model_new_code", { p_model: id })) as string
    },
    async block(id, blocked) {
      await call("model_block", { p_model: id, p_blocked: blocked })
    },
    async remove(id) {
      await erase(await everythingUnder(id))
      await call("model_delete", { p_model: id })
    },

    async addPayment(modelId, input) {
      must(await sb.from("model_payments").insert({ ...snake(input), model_id: modelId, created_by: me() }).select("id").single())
    },
    async updatePayment(id, patch) {
      must(await sb.from("model_payments").update(snake(patch)).eq("id", id).select("id").single())
    },
    async deletePayment(id) {
      must(await sb.from("model_payments").delete().eq("id", id))
    },

    async addTask(modelId, input) {
      must(await sb.from("model_tasks").insert({ ...snake(input), model_id: modelId, created_by: me() }).select("id").single())
    },
    async updateTask(id, patch) {
      must(await sb.from("model_tasks").update(snake(patch)).eq("id", id).select("id").single())
    },
    async deleteTask(id) {
      must(await sb.from("model_tasks").delete().eq("id", id))
    },
    async answerTask(id, status, answer) {
      await call("model_answer_task", { p_task: id, p_status: status, p_answer: answer ?? null })
    },

    async updateFile(id, patch) {
      must(await sb.from("model_files").update(snake(patch)).eq("id", id).select("id").single())
    },
    async answerFile(id, ok, comment) {
      await call("model_answer_file", { p_file: id, p_ok: ok, p_comment: comment ?? null })
    },
    async withdraw(file) {
      // Le fichier d'abord : même si la suite échoue, il n'est plus chez nous
      await erase(objectsOf(file))
      await call("model_withdraw", { p_file: file.id })
    },
    async freeFile(file) {
      await erase(partPaths(file))
      must(await sb.from("model_files").update({ path: null, size: 0 }).eq("id", file.id).select("id").single())
    },
    async deleteFile(file) {
      await erase(objectsOf(file))
      must(await sb.from("model_files").delete().eq("id", file.id))
    },

    async addFile(target, file, onProgress, signal) {
      const id = crypto.randomUUID()
      const folder = target.purpose === "content" ? "contenus" : me() === "model" ? "documents" : "agence"
      const path = `${target.modelId}/${folder}/${id}`
      const parts = Math.max(1, Math.ceil(file.blob.size / PART))
      const sent: string[] = []
      try {
        for (let i = 0; i < parts; i++) {
          const part = parts === 1 ? file.blob : file.blob.slice(i * PART, (i + 1) * PART)
          await upload(`${path}/${i}`, part.type === file.mime ? part : new Blob([part], { type: file.mime }), (n) => onProgress(Math.min(1, (i * PART + n) / Math.max(1, file.blob.size))), signal)
          sent.push(`${path}/${i}`)
        }
        const thumb = file.thumb ? `${path}/apercu.jpg` : null
        if (file.thumb && thumb) {
          await upload(thumb, file.thumb, () => {}, signal)
          sent.push(thumb)
        }
        must(
          await sb
            .from("model_files")
            .insert({
              id,
              model_id: target.modelId,
              task_id: target.taskId ?? null,
              purpose: target.purpose,
              doc_type: target.docType ?? null,
              kind: file.kind,
              name: file.name.slice(0, 200),
              mime: file.mime,
              size: file.blob.size,
              parts,
              path,
              thumb,
              width: file.width,
              height: file.height,
              seconds: file.seconds,
              note: target.note?.trim() || null,
              added_by: me(),
            })
            .select("id")
            .single(),
        )
      } catch (e) {
        // Rien ne reste à moitié envoyé
        if (sent.length) await box().remove(sent).catch(() => {})
        throw e
      }
    },

    async setLimit(modelId, limitKey, value, note) {
      must(await sb.from("model_limits").upsert({ model_id: modelId, key: limitKey, value, ...(note === undefined ? {} : { note: note?.trim() || null }) }).select("key").single())
    },

    async send(modelId, body) {
      must(await sb.from("model_messages").insert({ model_id: modelId, author: me(), body: body.trim() }).select("id").single())
    },
    async readMessages(modelId) {
      if (me() === "model") await call("model_read_messages")
      else must(await sb.from("model_messages").update({ read_at: new Date().toISOString() }).eq("model_id", modelId).eq("author", "model").is("read_at", null).select("id"))
    },
    async seen() {
      await call("model_seen")
    },

    async urls(paths) {
      const out: Record<string, string> = {}
      for (const r of must(await box().createSignedUrls(paths, 3600))) if (r.path && r.signedUrl) out[r.path] = r.signedUrl
      return out
    },
    async downloadUrl(path, name) {
      return must(await box().createSignedUrl(path, 600, { download: name })).signedUrl
    },
    async room() {
      return (await call("storage_use")) as { used: number; limit: number }
    },
  }
  return store
}
