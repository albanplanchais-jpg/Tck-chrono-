import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Athlete, Session } from '../core/model'
import { computeAll, ranking } from '../core/results'
import { fmtDuration, fmtGap, fmtHM } from '../core/format'
import { supabase } from '../cloud/supabase'
import { useRacePing } from '../cloud/realtime'
import { publicSession, type PublicRow } from '../cloud/publicSession'
import { useNow } from '../device/useNow'

const who = (a: Athlete) => (a.bib !== undefined ? `${a.bib} ${a.name}` : a.name)
/** Catégorie affichée / filtrée : catégorie d'âge, sinon type de bateau. */
const groupOf = (a: Athlete) => a.categorie || a.embarcation || ''

/**
 * Mode spectateur (lien /v/CODE ou code de course) : lecture seule, rien n'est modifiable.
 * Concurrents sur l'eau avec leur chrono qui tourne, arrivées au fil de l'eau, classement provisoire
 * avec pénalités ; filtre par catégorie / bateau ; général ou par manche. Téléphone et grand écran.
 */
export function SpectatorView({ code }: { code: string }) {
  const [session, setSession] = useState<Session | null>(null)
  const [status, setStatus] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading')
  const [cat, setCat] = useState('')
  const [view, setView] = useState(0) // 0 = général, n = manche n
  const reload = useRef<() => void>(() => {})

  useEffect(() => {
    if (!supabase) return setStatus('error')
    let stop = false
    let t: number
    const load = async () => {
      clearTimeout(t)
      const { data, error } = await supabase!.rpc('public_session', { p_code: code })
      if (stop) return
      if (error) setStatus((s) => (s === 'ok' ? 'ok' : 'error'))
      else if (!data?.length) setStatus('missing')
      else {
        setSession(publicSession(data[0] as PublicRow))
        setStatus('ok')
        if ((data[0] as PublicRow).ended_at) return
      }
      t = window.setTimeout(load, 2000)
    }
    reload.current = load
    load()
    return () => { stop = true; clearTimeout(t) }
  }, [code])
  useRacePing(session && !session.endedAt ? code : undefined, () => reload.current())

  const live = !!session && !session.endedAt
  const now = useNow(live)
  const results = useMemo(() => (session ? computeAll(session) : []), [session])
  const rank = useMemo(() => (session ? ranking(session, view ? { manche: view } : {}) : []), [session, view])
  const cats = useMemo(() => [...new Set((session?.athletes ?? []).map(groupOf).filter(Boolean))].sort(), [session?.athletes])
  const keep = (a: Athlete) => !cat || groupOf(a) === cat

  const onWater = results.filter((r) => r.openStart !== undefined && keep(r.athlete)).sort((a, b) => a.openStart! - b.openStart!)
  const arrivals = results
    .flatMap((r) => r.runs.map((run) => ({ a: r.athlete, run })))
    .filter((x) => keep(x.a))
    .sort((a, b) => b.run.finish - a.run.finish)
    .slice(0, 8)
  const board = rank.filter((r) => keep(r.athlete))
  const manches = session?.manches ?? 0

  if (status === 'loading') return <div class="screen spectator"><p class="px muted center-msg">Chargement…</p></div>
  if (!session)
    return (
      <div class="screen spectator">
        <div class="px center-msg">
          <img src="/logo.png" alt="" width={120} height={120} />
          <h1>{status === 'missing' ? 'Course introuvable' : 'Connexion impossible'}</h1>
          <p class="muted">{status === 'missing' ? `Aucune course avec le code ${code}.` : 'Vérifie ta connexion internet, la page se recharge toute seule.'}</p>
        </div>
      </div>
    )

  return (
    <div class="screen spectator">
      <header class="px spec-head">
        <div>
          <span class="label">
            Spectateur · {code} · {live ? <b class="spec-live">● EN DIRECT</b> : 'Course terminée'}
          </span>
          <h1>{session.title || 'Course'}</h1>
          <small class="muted">
            {fmtHM(session.createdAt)}{manches > 1 ? ` · ${manches} manches · ${session.rankMode === 'sum' ? 'addition' : 'meilleure manche'}` : ''}
            {session.slalom ? ` · slalom ${session.slalom.gates} portes` : ''}
          </small>
        </div>
        <img src="/logo.png" alt="Torcy Canoë-Kayak" width={56} height={56} />
      </header>

      {(cats.length > 0 || manches > 1) && (
        <div class="px spec-filters">
          {cats.length > 0 && (
            <div class="chips spec-cats" role="group" aria-label="Catégorie ou bateau">
              <button class={`chip ${!cat ? 'on' : ''}`} aria-pressed={!cat} onClick={() => setCat('')}>Tous</button>
              {cats.map((c) => <button key={c} class={`chip ${cat === c ? 'on' : ''}`} aria-pressed={cat === c} onClick={() => setCat(c)}>{c}</button>)}
            </div>
          )}
          {manches > 1 && (
            <div class="seg-sm" role="group" aria-label="Classement" style={{ gridTemplateColumns: `repeat(${manches + 1}, minmax(0, 1fr))` }}>
              <button class={view === 0 ? 'on' : ''} aria-pressed={view === 0} onClick={() => setView(0)}>Général</button>
              {Array.from({ length: manches }, (_, i) => (
                <button key={i} class={view === i + 1 ? 'on' : ''} aria-pressed={view === i + 1} onClick={() => setView(i + 1)}>M{i + 1}</button>
              ))}
            </div>
          )}
        </div>
      )}

      <div class="scroll px spec-grid">
        <section class="spec-col">
          <h2 class="spec-h">Sur l'eau <span>{onWater.length}</span></h2>
          {!onWater.length && <p class="muted spec-empty">{live ? 'Personne sur l’eau pour le moment.' : 'Course terminée.'}</p>}
          <ul class="spec-water">
            {onWater.map((r) => {
              const waiting = r.openStart! > now
              return (
                <li key={r.athlete.id}>
                  <span class="sw-name"><b>{who(r.athlete)}</b><small>{[groupOf(r.athlete), manches > 1 ? `Manche ${r.runs.length + 1}` : ''].filter(Boolean).join(' · ')}</small></span>
                  <b class="mono sw-time">{waiting ? `dans ${Math.ceil((r.openStart! - now) / 1000)} s` : fmtDuration(now - r.openStart!)}</b>
                </li>
              )
            })}
          </ul>

          <h2 class="spec-h">Arrivées</h2>
          {!arrivals.length && <p class="muted spec-empty">Pas encore d'arrivée.</p>}
          <ul class="spec-arr">
            {arrivals.map((x) => (
              <li key={x.run.finishId}>
                <span class="mono sa-hm">{fmtHM(x.run.finish)}</span>
                <span class="sw-name"><b>{who(x.a)}</b><small>{manches > 1 ? `Manche ${x.run.manche}` : ''}{x.run.pen ? `${manches > 1 ? ' · ' : ''}+${x.run.pen} s` : ''}</small></span>
                <b class="mono">{fmtDuration(x.run.time)}</b>
              </li>
            ))}
          </ul>
        </section>

        <section class="spec-col">
          <h2 class="spec-h">Classement provisoire{view ? ` · manche ${view}` : ''}</h2>
          <ol class="spec-board">
            {board.map((r) => {
              const pen = view ? r.runs[view - 1]?.pen ?? 0 : r.runs.reduce((n, x) => n + x.pen, 0)
              return (
                <li key={r.athlete.id} class={r.rank === 1 ? 'first' : ''}>
                  <span class="sb-rk mono">{r.rank ?? '–'}</span>
                  <span class="sw-name"><b>{who(r.athlete)}</b><small>{[groupOf(r.athlete), pen ? `pén. +${pen} s` : '', r.openStart !== undefined ? 'sur l’eau' : ''].filter(Boolean).join(' · ')}</small></span>
                  <span class="sb-time">
                    <b class="mono">{r.best !== undefined ? fmtDuration(r.best) : '—'}</b>
                    {r.gap ? <small class="mono">{fmtGap(r.gap)}</small> : null}
                  </span>
                </li>
              )
            })}
          </ol>
          <p class="muted spec-note">Classement provisoire, pénalités comprises. Lecture seule.</p>
        </section>
      </div>
    </div>
  )
}
