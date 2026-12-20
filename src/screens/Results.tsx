import { useMemo, useState } from 'preact/hooks'
import type { Athlete, Session } from '../core/model'
import { ranking } from '../core/results'
import { fmtDay, fmtDuration, fmtGap, fmtHM } from '../core/format'
import type { Store } from '../store/useSession'
import { exportXlsx, shareWhatsApp } from '../device/share'
import { Icon } from '../components/Icon'
import { TapLog } from '../components/TapLog'
import { SessionInfo } from '../components/SessionInfo'
import { PenaltySheet } from '../components/PenaltySheet'

/** Résultats d'une séance. Sans `store` : séance passée, consultée depuis l'historique (lecture seule). */
export function Results({ store, session, onBack, onEditMeta, highlight, author = 'Coach' }: {
  store?: Store
  /** Auteur des pénalités ajoutées ici. */
  author?: string
  session: Session
  onBack?: () => void
  /** Séance passée : enregistre le nouveau nom / commentaire. */
  onEditMeta?: (v: { title?: string; comment?: string }) => Promise<void>
  /** Espace athlète : met en avant ses propres lignes. */
  highlight?: (a: Athlete) => boolean
}) {
  // Plusieurs manches : classement général, ou celui d'une manche.
  const manches = session.manches ?? 0
  const [view, setView] = useState(0) // 0 = général, n = manche n
  const rows = useMemo(() => ranking(session, view ? { manche: view } : {}), [session, view])
  const [open, setOpen] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [log, setLog] = useState(false)
  const [info, setInfo] = useState(false)
  const [pen, setPen] = useState<{ id: string; manche: number } | null>(null)
  const slalom = session.slalom

  const excel = async () => {
    try {
      const r = await exportXlsx(session)
      if (r === 'downloaded') {
        setMsg('Fichier Excel téléchargé')
        setTimeout(() => setMsg(''), 2500)
      }
    } catch {
      setMsg('Export impossible sur cet appareil')
      setTimeout(() => setMsg(''), 2500)
    }
  }

  return (
    <div class="screen results">
      <header class="px" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          {onBack && (
            <button class="back" onClick={onBack}><Icon name="left" size={18} stroke={2.6} />Retour</button>
          )}
          <span class="label">{session.endedAt ? 'Séance terminée' : 'Séance en cours'}</span>
          <h1>{session.title || 'Résultats'}</h1>
          {session.coachName && !store && !onEditMeta && <span class="res-coach">Chronométrée par {session.coachName}</span>}
          {(store || onEditMeta) && <button class="edit-meta" onClick={() => setInfo(true)}><Icon name="edit" size={13} stroke={2.4} />{session.comment ? 'Modifier' : 'Nom, commentaire'}</button>}
          <span class="res-sub">{fmtDay(session.createdAt)} · {fmtHM(session.createdAt)}{session.endedAt ? ` – ${fmtHM(session.endedAt)}` : ''}</span>
        </div>
        {store && (
          <div class="res-actions">
            <button class="link" onClick={() => setLog(true)}>Corriger</button>
            <button class="link" onClick={store.resume}>Reprendre</button>
          </div>
        )}
      </header>

      {session.mode === 'pursuit' && (
        <p class="px res-mode">Poursuite · classement à l'arrivée{session.pursuit?.fromTitle ? ` · réf. ${session.pursuit.fromTitle}` : ''}</p>
      )}
      {session.mode === 'mass' && <p class="px res-mode">Mass start · départ commun</p>}
      {slalom && <p class="px res-mode">Slalom · {slalom.gates} portes · touche 2 s, porte manquée 50 s</p>}
      {session.comment && <p class="px res-comment">« {session.comment} »</p>}

      {manches > 1 && (
        <div class="px res-manches">
          <div class="seg-sm" role="group" aria-label="Classement" style={{ gridTemplateColumns: `repeat(${manches + 1}, minmax(0, 1fr))` }}>
            <button class={view === 0 ? 'on' : ''} aria-pressed={view === 0} onClick={() => setView(0)}>Général</button>
            {Array.from({ length: manches }, (_, i) => (
              <button key={i} class={view === i + 1 ? 'on' : ''} aria-pressed={view === i + 1} onClick={() => setView(i + 1)}>M{i + 1}</button>
            ))}
          </div>
          {view === 0 && <small>{session.rankMode === 'sum' ? `Addition des ${manches} manches` : 'Meilleure manche'}</small>}
        </div>
      )}

      <div class="cols label" style={{ fontSize: 12 }}>
        <span>{session.mode === 'pursuit' ? 'Arrivée' : 'Rang'}</span><span>Athlète</span>
        <span>{session.mode === 'pursuit' ? 'Course' : view ? `Manche ${view}` : manches > 1 && session.rankMode === 'sum' ? 'Total' : 'Meilleur'}</span>
      </div>

      <ol class={`scroll ranking ${rows.length > 8 ? 'dense' : ''}`}>
        {rows.map((r) => {
          const expanded = open === r.athlete.id
          const multi = r.runs.length > 1 || r.runs.some((x) => x.splits.length > 0 || x.pen > 0) || (!!slalom && r.runs.length > 0) || (!!store && r.runs.length > 0)
          const bestRun = r.runs.find((x) => x.time === r.best)
          return (
            <li key={r.athlete.id} class={`${r.rank === 1 ? 'first' : ''} ${highlight?.(r.athlete) ? 'me-row' : ''}`}>
              <button
                class={`rank-row ${r.best === undefined ? 'nt' : ''}`}
                aria-expanded={multi ? expanded : undefined}
                onClick={() => multi && setOpen(expanded ? null : r.athlete.id)}
              >
                <span class="rk">{r.rank ?? '–'}</span>
                <span style={{ minWidth: 0 }}>
                  <span class="nm">{r.athlete.bib !== undefined && <span class="bibn mono">{r.athlete.bib}</span>}{r.athlete.name}</span>
                  <span class="sub">{r.runs.length ? `${r.runs.length} passage${r.runs.length > 1 ? 's' : ''}` : 'Pas de temps'}{bestRun?.pen ? ` · +${bestRun.pen} s pén.` : slalom && bestRun ? ' · 0 pén.' : ''}</span>
                </span>
                <span>
                  <span class="tm">{r.best !== undefined ? fmtDuration(r.best) : '—'}</span>
                  {r.gap !== undefined && <span class="gp">{r.gap === 0 ? 'EN TÊTE' : fmtGap(r.gap)}</span>}
                </span>
                <span class="chev">{multi && <Icon name={expanded ? 'up' : 'down'} size={20} />}</span>
              </button>
              {expanded && (
                <ul class="runs">
                  {r.runs.map((run, i) => (
                    <li key={i} class={run.time === r.best ? 'best' : ''}>
                      <div class="run-main">
                        <span>{manches > 1 ? `Manche ${i + 1}` : `Passage ${i + 1}`}{manches && i >= manches ? ' · hors classement' : ''}</span>
                        {run.time === r.best && r.runs.length > 1 && <span class="badge">MEILLEUR</span>}
                        <span class="mono">{fmtDuration(run.time)}</span>
                      </div>
                      {(slalom || run.pen > 0 || store) && (
                        <div class="run-pen mono">
                          <span>{fmtDuration(run.raw)} + {run.pen} s</span>
                          {(() => {
                            const p = slalom?.penalties?.[run.finishId] ?? []
                            const list = p.map((v, g) => (v ? `porte ${g + 1} +${v} s` : '')).filter(Boolean)
                            return list.length ? <span class="pen-gates">{list.join(' · ')}</span> : run.pen ? null : <span class="pen-gates">sans pénalité</span>
                          })()}
                          {(session.penalties ?? []).filter((p) => !p.deleted && p.athleteId === r.athlete.id && p.manche === i + 1).map((p) => (
                            <span key={p.id} class="pen-gates">+{p.seconds} s{p.reason ? ` ${p.reason}` : ''} · {p.author}</span>
                          ))}
                          {store && <button class="link-sm" onClick={() => setPen({ id: r.athlete.id, manche: i + 1 })}>Pénalités</button>}
                        </div>
                      )}
                      {run.splits.length > 0 && (
                        <div class="run-splits mono">
                          {run.splits.map((sp, j) => <span key={j}>INT{j + 1} {fmtDuration(sp)}</span>)}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ol>

      {info && (
        <SessionInfo
          title={session.title}
          comment={session.comment}
          onClose={() => setInfo(false)}
          onSave={async (v) => {
            const patch = { title: v.title || undefined, comment: v.comment || undefined }
            if (store) store.setMeta(patch)
            else await onEditMeta?.(patch)
            setInfo(false)
          }}
        />
      )}

      {pen && store && (
        <PenaltySheet
          session={session}
          athleteId={pen.id}
          manche={pen.manche}
          author={author}
          onUpsert={store.upsertPenalty}
          onGate={slalom ? store.setPenalty : undefined}
          onClose={() => setPen(null)}
        />
      )}

      {log && store && <TapLog store={store} session={session} onClose={() => setLog(false)} />}

      <footer class="bottom bar">
        {msg && <p class="toast-msg" style={{ margin: 0 }}>{msg}</p>}
        <div class="export">
          <button class="btn primary" onClick={() => shareWhatsApp(session)}><Icon name="chat" size={22} />WhatsApp</button>
          <button class="btn primary" onClick={excel}><Icon name="sheet" size={22} />Excel</button>
        </div>
        {store && <button class="btn outline" onClick={store.reset}>Nouvelle séance</button>}
      </footer>
    </div>
  )
}
