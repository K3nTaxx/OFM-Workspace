import { BackspaceIcon, CaretUpDownIcon, CircleNotchIcon, TrashIcon } from "@phosphor-icons/react"
import { AnimatePresence, motion, useAnimate } from "framer-motion"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { debtSentence } from "../components/Balance"
import { Avatar } from "../components/Controls"
import { euros, MEMBERS, memberName, pressKey } from "../lib/expenses"
import { fmt } from "../lib/format"
import { isTyping } from "../ui/layers"
import { useExpenseForm, type ExpenseFormProps } from "./useExpenseForm"

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0", "back"]
const POP = { type: "spring", stiffness: 620, damping: 30 } as const

/** Hauteur prise par le clavier du téléphone (0 s'il est fermé) : la feuille se pose juste au-dessus. */
function useKeyboardInset(active: boolean) {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!active || !vv) {
      setInset(0)
      return
    }
    const update = () => setInset(Math.max(0, Math.round(document.documentElement.clientHeight - vv.height - vv.offsetTop)))
    update()
    vv.addEventListener("resize", update)
    vv.addEventListener("scroll", update)
    return () => {
      vv.removeEventListener("resize", update)
      vv.removeEventListener("scroll", update)
    }
  }, [active])
  return inset
}

/** « 12500,5 » → « 12 500,5 » */
const grouped = (amount: string) => {
  const [whole, decimals] = amount.split(",")
  const spaced = whole.replace(/\B(?=(\d{3})+$)/g, " ")
  return decimals === undefined ? spaced : `${spaced},${decimals}`
}

const dayLabel = (d: string) => {
  const now = new Date()
  if (d === fmt(now, "yyyy-MM-dd")) return "Aujourd'hui"
  if (d === fmt(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1), "yyyy-MM-dd")) return "Hier"
  return fmt(d, d.startsWith(String(now.getFullYear())) ? "d MMM" : "d MMM yyyy").replace(".", "")
}

/** Une case « Payé par / Pour / Date » : la valeur glisse quand elle change. */
function CellValue({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span className="pad-cell-clip">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={id}
          className="pad-cell-value"
          initial={{ y: 14, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -14, opacity: 0 }}
          transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

const One = ({ id, me }: { id: string; me: string }) => (
  <>
    <Avatar name={memberName(id)} size={22} />
    {id === me ? "Moi" : memberName(id)}
  </>
)

/**
 * Ajout d'une dépense sur téléphone : le montant en grand et son propre clavier (celui de l'iPhone ne s'ouvre que pour
 * le motif, rien ne saute ni ne zoome), trois cases à toucher pour changer qui a payé, pour qui et quand.
 */
export function ExpensePad(props: ExpenseFormProps) {
  const { kind } = props
  const f = useExpenseForm(props)
  const [typing, setTyping] = useState(false)
  const keyboard = useKeyboardInset(typing)
  const [amountEl, animateAmount] = useAnimate<HTMLDivElement>()

  // Un montant déjà rempli (modification, remboursement) : le premier chiffre tapé le remplace
  const replace = useRef(!!f.amount)
  const amount = useRef(f.amount)
  amount.current = f.amount
  const press = (key: string) => {
    const base = replace.current && key !== "back" ? "" : amount.current
    replace.current = false
    amount.current = pressKey(base, key)
    f.setAmount(amount.current)
  }

  // Effacer : appui long = tout effacer
  const hold = useRef<number | undefined>(undefined)
  const release = () => window.clearTimeout(hold.current)
  useEffect(() => release, [])

  const submit = async () => {
    if (await f.save()) return
    animateAmount(amountEl.current, { x: [0, -10, 9, -7, 5, 0] }, { duration: 0.4 })
  }

  // Clavier d'ordinateur (fenêtre étroite) : mêmes touches
  const keys = useRef({ press, submit })
  keys.current = { press, submit }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (/^\d$/.test(e.key)) keys.current.press(e.key)
      else if (e.key === "," || e.key === ".") keys.current.press(",")
      else if (e.key === "Backspace") keys.current.press("back")
      else if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) keys.current.submit()
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const text = grouped(f.amount)
  const size = text.length > 8 ? "s" : text.length > 5 ? "m" : "l"
  const settlement = kind === "settlement"
  const swap = () => f.setPaidBy(f.other)

  return (
    <div className="pad" style={{ paddingBottom: keyboard || undefined }}>
      <div className="pad-amount tnum" data-size={size} data-empty={!f.amount} ref={amountEl} role="status" aria-label={`Montant : ${text || 0} euros`}>
        <span className="pad-digits" aria-hidden>
          <AnimatePresence mode="popLayout" initial={false}>
            {(text || "0").split("").map((c, i) => (
              <motion.span
                key={f.amount ? i : "zero"}
                initial={{ y: 18, opacity: 0, scale: 0.6 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 12, opacity: 0, scale: 0.6, transition: { duration: 0.1 } }}
                transition={POP}
              >
                {c}
              </motion.span>
            ))}
          </AnimatePresence>
        </span>
        <span className="pad-unit" aria-hidden>
          €
        </span>
      </div>

      <p className="pad-preview tnum">
        {f.cents ? f.preview ? <>Après ça, {debtSentence(f.preview.from, f.preview.to, euros(f.preview.cents), f.me, true)}</> : <b>Après ça, vous êtes quittes</b> : " "}
      </p>

      {!settlement && (
        <input
          className="input pad-motif"
          placeholder="Motif (facultatif)"
          value={f.label}
          enterKeyHint="done"
          maxLength={120}
          onChange={(e) => f.setLabel(e.target.value)}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      )}

      <div className="pad-cells">
        <button type="button" className="pad-cell" onClick={swap} aria-label={`Payé par ${memberName(f.paidBy)}, toucher pour changer`}>
          <small>
            {settlement ? "De" : "Payé par"}
            <CaretUpDownIcon size={11} weight="bold" />
          </small>
          <CellValue id={f.paidBy}>
            <One id={f.paidBy} me={f.me} />
          </CellValue>
        </button>

        {settlement ? (
          <button type="button" className="pad-cell" onClick={swap} aria-label={`À ${memberName(f.other)}, toucher pour changer`}>
            <small>
              À
              <CaretUpDownIcon size={11} weight="bold" />
            </small>
            <CellValue id={f.other}>
              <One id={f.other} me={f.me} />
            </CellValue>
          </button>
        ) : (
          <button
            type="button"
            className="pad-cell"
            onClick={() => f.setSplit(f.split === "shared" ? "other" : "shared")}
            aria-label={`Pour ${f.split === "shared" ? "les deux" : memberName(f.other)}, toucher pour changer`}
          >
            <small>
              Pour
              <CaretUpDownIcon size={11} weight="bold" />
            </small>
            <CellValue id={f.split === "shared" ? "deux" : f.other}>
              {f.split === "shared" ? (
                <>
                  <span className="pad-pair">
                    {MEMBERS.map((m) => (
                      <Avatar key={m.id} name={m.name} size={20} />
                    ))}
                  </span>
                  Nous 2
                </>
              ) : (
                <One id={f.other} me={f.me} />
              )}
            </CellValue>
          </button>
        )}

        <label className="pad-cell">
          <small>Date</small>
          <CellValue id={f.date}>{dayLabel(f.date)}</CellValue>
          <input
            type="date"
            aria-label="Date"
            value={f.date}
            onChange={(e) => e.target.value && f.setDate(e.target.value)}
            onClick={(e) => {
              try {
                e.currentTarget.showPicker()
              } catch {
                /* le navigateur ouvre déjà son calendrier tout seul */
              }
            }}
          />
        </label>
      </div>

      <AnimatePresence initial={false}>
        {!typing && (
          <motion.div
            className="pad-keys-wrap"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="pad-keys">
              {KEYS.map((k) => (
                <button
                  key={k}
                  type="button"
                  className="pad-key"
                  data-soft={k === "," || k === "back"}
                  aria-label={k === "back" ? "Effacer" : k === "," ? "Virgule" : k}
                  // Au contact du doigt (pas au relâcher) : taper vite ne perd aucun chiffre
                  onPointerDown={(e) => {
                    if (e.button) return
                    press(k)
                    if (k === "back") hold.current = window.setTimeout(() => f.setAmount(""), 450)
                  }}
                  onPointerUp={release}
                  onPointerCancel={release}
                  onPointerLeave={release}
                  onClick={(e) => e.detail === 0 && press(k)}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  {k === "back" ? <BackspaceIcon size={25} /> : k}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="pad-foot">
        {f.editing && (
          <button type="button" className="btn pad-trash" onClick={f.remove} aria-label="Supprimer">
            <TrashIcon size={21} />
          </button>
        )}
        <button type="button" className="btn btn--primary pad-go tnum" data-ready={!!f.cents} disabled={f.busy} onClick={submit}>
          {f.busy ? (
            <CircleNotchIcon size={22} className="pad-spin" />
          ) : f.editing ? (
            "Enregistrer"
          ) : (
            `${settlement ? "Rembourser" : "Ajouter"}${f.cents ? ` ${euros(f.cents)}` : ""}`
          )}
        </button>
      </div>
    </div>
  )
}
