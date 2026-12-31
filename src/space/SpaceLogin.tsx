import { ArrowRightIcon, CheckIcon, EyeIcon, EyeSlashIcon } from "@phosphor-icons/react"
import { motion, useAnimationControls } from "framer-motion"
import { useState, type ReactNode } from "react"
import { auth, type Me } from "./auth"

const LAST = "mon-espace.identifiant"
const MIN = 8

const rise = (i: number) => ({ initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { type: "spring", stiffness: 340, damping: 34, delay: 0.05 + i * 0.05 } }) as const

function Frame({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="gate">
      <div className="gate-box">
        <motion.img src="/espace-192.png" alt="" className="gate-mark" draggable={false} {...rise(0)} />
        <motion.h1 {...rise(1)}>{title}</motion.h1>
        {sub && (
          <motion.p className="gate-sub" {...rise(2)}>
            {sub}
          </motion.p>
        )}
        {children}
      </div>
    </div>
  )
}

/** Un mot de passe qu'on peut relire avant de valider. */
function Secret({ value, onChange, ...props }: { value: string; onChange: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [shown, setShown] = useState(false)
  return (
    <span className="gate-secret">
      <input {...props} className="input" type={shown ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button type="button" aria-label={shown ? "Cacher" : "Montrer"} aria-pressed={shown} onClick={() => setShown(!shown)}>
        {shown ? <EyeSlashIcon size={18} /> : <EyeIcon size={18} />}
      </button>
    </span>
  )
}

const shakeX = { x: [0, -10, 9, -7, 5, -2, 0], transition: { duration: 0.42 } }

/** Un code tapé à la main (sans tiret, en minuscules) est accepté aussi. */
const asCode = (s: string) => {
  const c = s.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")
  return c.length === 10 ? `${c.slice(0, 5)}-${c.slice(5)}` : null
}

export async function enter(login: string, password: string) {
  const first = await auth.signIn(login, password)
  const code = asCode(password)
  return first === "wrong" && code && code !== password ? auth.signIn(login, code) : first
}

export function Login({ login: given, notice, onIn }: { login?: string; notice?: string; onIn: () => Promise<void> }) {
  const [login, setLogin] = useState(given ?? localStorage.getItem(LAST) ?? "")
  const [password, setPassword] = useState("")
  const [error, setError] = useState(notice ?? "")
  const [busy, setBusy] = useState(false)
  const shake = useAnimationControls()

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const id = login.trim().toLowerCase()
    if (!id || !password || busy) return
    setBusy(true)
    const result = await enter(id, password).catch(() => "offline" as const)
    if (result === "ok") {
      localStorage.setItem(LAST, id)
      await onIn()
      return
    }
    setBusy(false)
    setError(result === "wrong" ? "Identifiant ou mot de passe incorrect" : result === "blocked" ? "Ton accès est fermé" : "Pas de connexion internet")
    if (result === "wrong") setPassword("")
    shake.start(shakeX)
  }

  return (
    <Frame title="Mon espace">
      <motion.div {...rise(2)}>
        <motion.form className="gate-form" animate={shake} onSubmit={submit}>
          <input
            className="input"
            aria-label="Identifiant"
            placeholder="Identifiant"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={login}
            onChange={(e) => {
              setLogin(e.target.value)
              setError("")
            }}
          />
          <Secret
            aria-label="Mot de passe ou code"
            placeholder="Mot de passe ou code"
            autoComplete="current-password"
            value={password}
            onChange={(v) => {
              setPassword(v)
              setError("")
            }}
          />
          <p className="gate-error" role="alert">
            {error}
          </p>
          <button type="submit" className="btn btn--primary" disabled={!login.trim() || !password || busy}>
            {busy ? <span className="spinner" /> : "Entrer"}
          </button>
        </motion.form>
      </motion.div>
      <motion.p className="gate-foot" {...rise(4)}>
        Mot de passe oublié ? Demande un nouveau code.
      </motion.p>
    </Frame>
  )
}

/** Première visite (ou nouveau code) : elle choisit son mot de passe, que personne d'autre ne connaît. */
export function ChoosePassword({ me, onDone }: { me: Me; onDone: () => Promise<void> }) {
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const shake = useAnimationControls()
  const long = password.length >= MIN

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!long || busy) return
    setBusy(true)
    try {
      await auth.setPassword(password)
      localStorage.setItem(LAST, me.login)
      await onDone()
    } catch (err) {
      const m = (err as Error).message
      setBusy(false)
      setError(/expir/i.test(m) ? "Ce code a expiré : demande-en un nouveau" : /weak|short|characters|propre mot de passe/i.test(m) ? "Choisis-en un autre, plus difficile à deviner" : "Ça n'a pas marché. Réessaie.")
      shake.start(shakeX)
    }
  }

  return (
    <Frame title={`Bienvenue ${me.name.split(" ")[0]}`} sub="Choisis ton mot de passe. Toi seule le connais.">
      <motion.div {...rise(3)}>
        <motion.form className="gate-form" animate={shake} onSubmit={submit}>
          <label className="gate-id">
            <span>Ton identifiant</span>
            {/* Lu par le gestionnaire de mots de passe du téléphone, qui propose d'enregistrer les deux */}
            <input value={me.login} readOnly tabIndex={-1} autoComplete="username" />
          </label>
          <Secret
            aria-label="Nouveau mot de passe"
            placeholder="Nouveau mot de passe"
            autoComplete="new-password"
            minLength={MIN}
            value={password}
            onChange={(v) => {
              setPassword(v)
              setError("")
            }}
          />
          <p className={error ? "gate-error" : "gate-rule"} data-ok={long} role={error ? "alert" : undefined}>
            {!error && long && <CheckIcon size={13} weight="bold" />}
            {error || `${MIN} caractères au moins`}
          </p>
          <button type="submit" className="btn btn--primary" disabled={!long || busy}>
            {busy ? (
              <span className="spinner" />
            ) : (
              <>
                Ouvrir mon espace <ArrowRightIcon size={15} weight="bold" />
              </>
            )}
          </button>
        </motion.form>
      </motion.div>
    </Frame>
  )
}

export function Closed({ state, onOut }: { state: "expired" | "blocked"; onOut: () => void }) {
  return (
    <Frame title={state === "expired" ? "Ce code a expiré" : "Ton accès est fermé"} sub={state === "expired" ? "Demande un nouveau code à ton agence." : "Écris à ton agence pour en savoir plus."}>
      <motion.button type="button" className="btn" onClick={onOut} {...rise(3)}>
        Retour
      </motion.button>
    </Frame>
  )
}

export { Secret, MIN as PASSWORD_MIN }
