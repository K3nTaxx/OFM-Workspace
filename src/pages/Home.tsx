import {
  ArrowRightIcon,
  CalendarBlankIcon,
  ClockIcon,
  FilePdfIcon,
  LinkSimpleIcon,
  PlusIcon,
  SquaresFourIcon,
  UploadSimpleIcon,
} from "@phosphor-icons/react"
import { format } from "date-fns"
import { useMemo, useState } from "react"
import { useNavigate } from "react-router-dom"
import { CallCard } from "../components/CallCard"
import { BalanceFlow, BalanceLine } from "../components/Balance"
import { CallThumbnail } from "../components/CallThumbnail"
import { MiniCalendar, MonthCalendar } from "../components/Calendar"
import { Logo, ProfileButton, Toolbar } from "../components/Chrome"
import { Avatar, Checkbox, Kbd, Segmented, TypeTag } from "../components/Controls"
import { Face } from "../components/Face"
import { LeadFlow } from "../components/LeadFlow"
import type { Call, Note } from "../data/types"
import { useWorkspace } from "../data/workspace"
import { duration, fmt, plural, relativeDay } from "../lib/format"
import { atStage, CLOSER } from "../lib/leads"
import { summaryExcerpt } from "../lib/summaryMarkdown"
import { useUI } from "../ui/UIProvider"
import { useIsMobile } from "../ui/useIsMobile"

const todayKey = () => fmt(new Date(), "yyyy-MM-dd")

/** Notes sur l'accueil du téléphone (plus d'onglet Notes) : titre, puis la date et le début du texte, façon Notes. */
const noteLines = (n: Note) => n.blocks.map((b) => b.text.trim()).filter(Boolean)
const noteName = (n: Note) => n.title.trim() || noteLines(n)[0] || "Nouvelle note"
const notePreview = (n: Note) => (n.title.trim() ? noteLines(n)[0] : noteLines(n)[1]) ?? ""
const noteWhen = (iso: string) => {
  const label = relativeDay(iso.slice(0, 10))
  return label === "Aujourd'hui" ? fmt(iso, "HH:mm") : label
}

export function Home() {
  const navigate = useNavigate()
  const { calls, categories, documents, expenses, expensesReady, leads, leadsReady, notes, patchCall } = useWorkspace()
  const mobile = useIsMobile()
  const { openNewCall, openNewDoc, setPreviewDocId } = useUI()
  const [callView, setCallView] = useState<"galerie" | "calendrier">("galerie")

  const past = calls.filter((c) => c.status !== "planned")
  const latest = past[0]
  const upcoming = useMemo(
    () => calls.filter((c) => c.status === "planned" && c.date >= todayKey()).sort((a, b) => a.date.localeCompare(b.date))[0],
    [calls],
  )
  const openActions = useMemo(
    () => calls.flatMap((c) => c.actions.filter((a) => !a.done).map((a) => ({ call: c, action: a }))),
    [calls],
  )

  const toSend = useMemo(() => atStage(leads, "ready"), [leads])
  const recentNotes = useMemo(() => [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 3), [notes])

  const toggleAction = (call: Call, actionId: string) =>
    patchCall(call.id, (c) => ({ actions: c.actions.map((a) => (a.id === actionId ? { ...a, done: !a.done } : a)) }))

  const today = fmt(new Date().toISOString(), "EEEE d MMMM")

  return (
    <>
      <Toolbar>
        <div className="toolbar-title desktop-only">Accueil</div>
        <span className="toolbar-brand mobile-only">
          <Logo />
        </span>
        <div className="toolbar-spacer" />
        <div className="toolbar-group">
          <button type="button" className="btn" onClick={() => openNewDoc()}>
            <UploadSimpleIcon size={15} />
            Ajouter un document
            <Kbd>D</Kbd>
          </button>
          <button type="button" className="btn btn--primary" onClick={() => openNewCall()}>
            <PlusIcon size={15} weight="bold" />
            Nouvel appel
            <Kbd>N</Kbd>
          </button>
          <ProfileButton className="mobile-only" />
        </div>
      </Toolbar>

      <div className="page-scroll">
        <div className="home">
          <header className="home-head">
            <span className="home-date">Aujourd'hui</span>
            <h1>{today.charAt(0).toUpperCase() + today.slice(1)}</h1>
            <p className="home-sub">
              {plural(openActions.length, "action à faire", "actions à faire")}
              {upcoming && (
                <>
                  {" · "}prochain appel {relativeDay(upcoming.date).toLowerCase()}
                  {upcoming.time && ` à ${upcoming.time.replace(":", " h ")}`}
                </>
              )}
            </p>
          </header>

          <div className="home-grid">
            <div className="home-main">
              {latest ? (
                <section
                  className="feature"
                  role="link"
                  tabIndex={0}
                  onClick={() => navigate(`/appels/${latest.id}`)}
                  onKeyDown={(e) => e.key === "Enter" && navigate(`/appels/${latest.id}`)}
                >
                  <div className="feature-thumb">
                    <CallThumbnail call={latest} shared="feature" />
                  </div>
                  <div className="feature-body">
                    <span className="section-title">Dernier appel</span>
                    <h2>{latest.title || `Appel #${latest.number}`}</h2>
                    <div className="feature-meta">
                      <TypeTag type={latest.type} />
                      <span className="tnum">{relativeDay(latest.date)}</span>
                      {latest.durationMin ? <span className="tnum">· {duration(latest.durationMin)}</span> : null}
                    </div>
                    {summaryExcerpt(latest.summary) && <p className="feature-text">{summaryExcerpt(latest.summary)}</p>}
                    <div className="feature-foot">
                      {latest.actions.length > 0 && (
                        <div className="feature-progress">
                          <div className="progress-bar">
                            <span
                              style={{
                                width: `${(latest.actions.filter((a) => a.done).length / latest.actions.length) * 100}%`,
                              }}
                            />
                          </div>
                          <span className="tnum">
                            {latest.actions.filter((a) => a.done).length}/{latest.actions.length} actions faites
                          </span>
                        </div>
                      )}
                      <span className="feature-open">
                        Ouvrir <ArrowRightIcon size={13} />
                      </span>
                    </div>
                  </div>
                </section>
              ) : (
                <section className="feature feature--empty">
                  <div className="empty">
                    <strong>Aucun appel pour l'instant</strong>
                    Colle le résumé et la transcription de ton premier appel.
                    <button type="button" className="btn btn--primary" onClick={() => openNewCall()}>
                      <PlusIcon size={15} weight="bold" /> Nouvel appel
                    </button>
                  </div>
                </section>
              )}

              <section className="home-section home-section--calls">
                <div className="home-section-head">
                  <h3>Appels</h3>
                  <Segmented
                    className="desktop-only"
                    value={callView}
                    onChange={setCallView}
                    options={[
                      { value: "galerie", label: "Galerie", icon: <SquaresFourIcon size={14} /> },
                      { value: "calendrier", label: "Calendrier", icon: <CalendarBlankIcon size={14} /> },
                    ]}
                  />
                  <span className="toolbar-spacer" />
                  <button type="button" className="link-btn" onClick={() => navigate("/appels")}>
                    Tout afficher
                  </button>
                </div>
                {callView === "galerie" ? (
                  <div className="gallery gallery--3">
                    {past.slice(0, 6).map((c) => (
                      <CallCard key={c.id} call={c} />
                    ))}
                  </div>
                ) : (
                  <div className="home-cal">
                    <MonthCalendar
                      calls={calls}
                      onOpen={(c) => navigate(`/appels/${c.id}`)}
                      onCreate={(date) => openNewCall({ date })}
                    />
                  </div>
                )}
              </section>

              {mobile && (
                <section className="home-section home-section--notes">
                  <div className="home-section-head">
                    <h3>Notes</h3>
                    <span className="toolbar-spacer" />
                    <button type="button" className="link-btn" onClick={() => navigate("/notes")}>
                      Tout afficher
                    </button>
                  </div>
                  <div className="home-notes">
                    {recentNotes.length > 0 ? (
                      recentNotes.map((n) => (
                        <button key={n.id} type="button" className="home-note" onClick={() => navigate(`/notes?note=${n.id}`)}>
                          <span className="home-note-title">{noteName(n)}</span>
                          <span className="home-note-meta">
                            <span className="tnum">{noteWhen(n.updatedAt)}</span>
                            {notePreview(n)}
                          </span>
                        </button>
                      ))
                    ) : (
                      <button type="button" className="home-note" onClick={() => navigate("/notes")}>
                        <span className="home-note-title">Aucune note pour l'instant</span>
                        <span className="home-note-meta">Touche pour écrire la première</span>
                      </button>
                    )}
                  </div>
                </section>
              )}

              <section className="home-section home-section--library">
                <div className="home-section-head">
                  <h3>Bibliothèque</h3>
                  <span className="toolbar-spacer" />
                  <button type="button" className="link-btn" onClick={() => navigate("/bibliotheque")}>
                    Tout afficher
                  </button>
                </div>
                <div className="folders">
                  {categories.map((cat) => {
                    const count = documents.filter((d) => d.categoryId === cat.id).length
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        className="folder"
                        data-color={cat.color}
                        onClick={() => navigate(`/bibliotheque?categorie=${cat.id}`)}
                      >
                        <span className="folder-glyph" data-color={cat.color}>
                          <svg viewBox="0 0 40 32" aria-hidden>
                            <path d="M2 6a3 3 0 0 1 3-3h10l3 3h17a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3z" />
                          </svg>
                        </span>
                        <span className="folder-name">{cat.name}</span>
                        <span className="folder-count tnum">{plural(count, "document", "documents")}</span>
                      </button>
                    )
                  })}
                </div>
              </section>
            </div>

            <aside className="home-aside">
              {upcoming && (
                <section className="panel upcoming" onClick={() => navigate(`/appels/${upcoming.id}`)}>
                  <span className="section-title">Prochain appel</span>
                  <div className="upcoming-row">
                    <div className="upcoming-date">
                      <span>{fmt(upcoming.date, "MMM").replace(".", "")}</span>
                      <b className="tnum">{format(new Date(`${upcoming.date}T12:00:00`), "d")}</b>
                    </div>
                    <div className="upcoming-info">
                      <strong>{upcoming.title || `Appel #${upcoming.number}`}</strong>
                      <span>
                        <ClockIcon size={12} /> {relativeDay(upcoming.date)}
                        {upcoming.time && ` · ${upcoming.time}`}
                      </span>
                      <span className="upcoming-people">
                        {upcoming.participants.map((p) => (
                          <Avatar key={p} name={p} size={18} />
                        ))}
                      </span>
                    </div>
                  </div>
                </section>
              )}

              <section className="panel panel--leads" onClick={() => navigate("/profils")}>
                <div className="panel-head">
                  <span className="section-title">Profils outreach</span>
                  <button
                    type="button"
                    className="btn btn--ghost btn--icon"
                    aria-label="Nouveau profil"
                    onClick={(e) => {
                      e.stopPropagation()
                      navigate("/profils?nouveau=1")
                    }}
                  >
                    <PlusIcon size={14} />
                  </button>
                </div>
                {leadsReady && <LeadFlow leads={leads} onSelect={() => navigate("/profils")} />}
                {toSend.length > 0 && (
                  <div className="leads-todo">
                    <span className="leads-faces">
                      {toSend.slice(0, 3).map((l) => (
                        <Face key={l.id} lead={l} />
                      ))}
                    </span>
                    <p>
                      À envoyer à {CLOSER} : <b>{toSend.map((l) => l.name).join(", ")}</b>
                    </p>
                  </div>
                )}
              </section>

              <section className="panel panel--todo">
                <div className="panel-head">
                  <span className="section-title">À faire</span>
                  <span className="panel-count tnum">{openActions.length}</span>
                </div>
                {openActions.length === 0 ? (
                  <p className="panel-empty">Tout est fait. Bien joué.</p>
                ) : (
                  <ul className="todo">
                    {openActions.slice(0, 7).map(({ call, action }) => (
                      <li key={`${call.id}-${action.id}`}>
                        <Checkbox label={action.text} checked={action.done} onChange={() => toggleAction(call, action.id)} />
                        <button type="button" className="todo-text" onClick={() => navigate(`/appels/${call.id}?onglet=actions`)}>
                          {action.text}
                          <small>
                            #{call.number}
                            {action.owner && ` · ${action.owner}`}
                          </small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="panel panel--money" onClick={() => navigate("/depenses")}>
                <div className="panel-head">
                  <span className="section-title">Dépenses</span>
                  <button
                    type="button"
                    className="btn btn--ghost btn--icon"
                    aria-label="Nouvelle dépense"
                    onClick={(e) => {
                      e.stopPropagation()
                      navigate("/depenses?nouvelle=1")
                    }}
                  >
                    <PlusIcon size={14} />
                  </button>
                </div>
                {expensesReady && (mobile ? <BalanceLine expenses={expenses} /> : <BalanceFlow expenses={expenses} compact />)}
              </section>

              <section className="panel panel--minical">
                <MiniCalendar calls={calls} onSelectDay={(day) => navigate(`/appels?vue=calendrier&mois=${fmt(day, "yyyy-MM")}`)} />
              </section>

              <section className="panel panel--recent">
                <div className="panel-head">
                  <span className="section-title">Ajoutés récemment</span>
                </div>
                <ul className="recent-docs">
                  {documents.slice(0, 4).map((d) => (
                    <li key={d.id}>
                      <button
                        type="button"
                        onClick={() => {
                          navigate(d.categoryId ? `/bibliotheque?categorie=${d.categoryId}` : "/bibliotheque")
                          setPreviewDocId(d.id)
                        }}
                      >
                        <span className="recent-doc-icon" data-kind={d.kind}>
                          {d.kind === "link" ? <LinkSimpleIcon size={14} /> : <FilePdfIcon size={14} />}
                        </span>
                        <span className="recent-doc-name">{d.title}</span>
                        <span className="recent-doc-cat">{categories.find((c) => c.id === d.categoryId)?.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </aside>
          </div>
        </div>
      </div>
    </>
  )
}
