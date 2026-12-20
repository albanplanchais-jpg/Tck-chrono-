import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { KIND_LABEL, uid, type Kind, type Penalty, type Session, type Tap } from '../core/model'
import { autoKind, computeAll, nextManche, ordinal, type AthleteResult } from '../core/results'
import { fmtClock, fmtDuration, fmtHM } from '../core/format'
import { frError, supabase } from '../cloud/supabase'
import { clockPrecision, holdClock, onClockChange, serverNow, syncClock, toServer } from '../cloud/clock'
import { useNow } from '../device/useNow'
import { useWakeLock } from '../device/wakeLock'
import { tapFeedback } from '../device/feedback'
import { Icon } from '../components/Icon'
import { waveOf, waves } from '../core/startOrder'
import { PenaltySheet } from '../components/PenaltySheet'
import { StartCountdown } from '../components/StartCountdown'
import { racePing, useRacePing } from '../cloud/realtime'
import { penaltyFrom } from '../cloud/sync'

interface Row {
  code: string; created_at: string; ended_at: string | null; splits: number
  athletes: Session['athletes']; taps: Session['taps']; roles: Kind[]; timer_id: string; timer_name: string | null
  manches?: number | null; rank_mode?: Session['rankMode'] | null; slalom?: Session['slalom'] | null; penalties?: any[] | null
}
interface Mine { tap: Tap; sent: boolean }
interface MinePen { pen: Penalty; sent: boolean }
interface MineVoid { tapId: string; sent: boolean; at: number }
interface Saved { name?: string; mine: Mine[]; pens?: MinePen[]; voids?: MineVoid[] }

const SHORT: Record<Kind, string> = { start: 'DÉP', split: 'INT', finish: 'ARR' }
const eventTime = (e: Event) => toServer(performance.timeOrigin + e.timeStamp)

const store = (token: string) => ({
  load: (): Saved => {
    try { return JSON.parse(localStorage.getItem(`tck-keeper-${token}`) ?? '{"mine":[]}') } catch { return { mine: [] } }
  },
  save: (v: Saved) => { try { localStorage.setItem(`tck-keeper-${token}`, JSON.stringify(v)) } catch {} }
})

/** Écran d'un chronométreur invité : seulement ses boutons (départ / inter / arrivée). */
export function KeeperView({ token }: { token: string }) {
  useWakeLock()
  const st = useMemo(() => store(token), [token])
  const [row, setRow] = useState<Row | null>(null)
  const [status, setStatus] = useState<'loading' | 'ok' | 'invalid' | 'error'>('loading')
  const [name, setName] = useState(() => st.load().name ?? '')
  const [nameInput, setNameInput] = useState('')
  const [mine, setMine] = useState<Mine[]>(() => st.load().mine ?? [])
  // Pénalités (tous rôles) et réinitialisations de départ (rôle départ) : file d'envoi, comme les taps.
  const [pens, setPens] = useState<MinePen[]>(() => st.load().pens ?? [])
  const [voids, setVoids] = useState<MineVoid[]>(() => st.load().voids ?? [])
  const [penId, setPenId] = useState<string | null>(null)
  const [resetId, setResetId] = useState<string | null>(null)
  const [over, setOver] = useState<{ r: AthleteResult; t?: number } | null>(null)
  const [cdActive, setCdActive] = useState(false)
  const [pending, setPending] = useState<number[]>([])
  const [toast, setToast] = useState<{ text: string; extra?: string; id: string } | null>(null)
  const [pressed, setPressed] = useState(false)
  const [online, setOnline] = useState(navigator.onLine)
  const [, force] = useState(0)
  const downAt = useRef(0)
  const toastTimer = useRef<number | undefined>(undefined)

  useEffect(() => st.save({ name, mine, pens, voids }), [name, mine, pens, voids])
  useEffect(() => { syncClock(); return onClockChange(() => force((x) => x + 1)) }, [])

  // Séance en direct (toutes les 2 s, et tout de suite sur signal temps réel).
  const reload = useRef<() => void>(() => {})
  useEffect(() => {
    if (!supabase) return setStatus('error')
    let stop = false
    let t: number
    const load = async () => {
      clearTimeout(t)
      const { data, error } = await supabase!.rpc('timer_session', { p_token: token })
      if (stop) return
      if (error) setStatus((s) => (s === 'ok' ? 'ok' : 'error'))
      else if (!data?.length) return setStatus('invalid')
      else {
        const r = data[0] as Row
        setRow(r)
        setStatus('ok')
        if (r.timer_name && !name) setName(r.timer_name)
        if (r.ended_at) return
      }
      t = window.setTimeout(load, 2000)
    }
    reload.current = load
    load()
    return () => { stop = true; clearTimeout(t) }
  }, [token])
  useRacePing(row?.code, () => reload.current())

  // File d'envoi : tout tap non confirmé est renvoyé (réseau coupé, appli fermée…).
  const sending = useRef(false)
  const flush = async () => {
    if (sending.current || !supabase || !navigator.onLine) return
    const todo = mine.filter((m) => !m.sent)
    const todoPens = pens.filter((m) => !m.sent)
    const todoVoids = voids.filter((m) => !m.sent)
    if (!todo.length && !todoPens.length && !todoVoids.length) return
    sending.current = true
    let any = false
    for (const m of todo) {
      const { error } = await supabase.rpc('timer_tap', { p_token: token, p_tap: m.tap })
      if (!error) { any = true; setMine((list) => list.map((x) => (x.tap.id === m.tap.id && x.tap === m.tap ? { ...x, sent: true } : x))) }
      else if (/droit|terminée|invalide/i.test(error.message)) {
        setMine((list) => list.map((x) => (x.tap.id === m.tap.id ? { ...x, sent: true } : x)))
        flash(frError(error), undefined, '')
      }
    }
    for (const m of todoPens) {
      const { error } = await supabase.rpc('timer_penalty', { p_token: token, p_pen: m.pen })
      if (!error || /invalide/i.test(error.message)) { any = true; setPens((l) => l.map((x) => (x.pen === m.pen ? { ...x, sent: true } : x))) }
      if (error && /invalide/i.test(error.message)) flash(frError(error), undefined, '')
    }
    for (const m of todoVoids) {
      const { error } = await supabase.rpc('timer_void', { p_token: token, p_tap_id: m.tapId, p_voided: true })
      if (!error || /droit|invalide/i.test(error.message)) { any = true; setVoids((l) => l.map((x) => (x.tapId === m.tapId ? { ...x, sent: true } : x))) }
    }
    sending.current = false
    if (any) { racePing(row?.code); reload.current() }
  }
  useEffect(() => { flush() }, [mine, pens, voids])
  useEffect(() => {
    const on = () => { setOnline(true); flush(); syncClock() }
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    const i = setInterval(flush, 3000)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); clearInterval(i) }
  }, [mine, pens, voids])

  const live = !!row && !row.ended_at
  const now = useNow(live)
  const roles = row?.roles ?? []
  const splits = row?.splits ?? 0
  const session: Session | null = useMemo(() => {
    if (!row) return null
    const byId = new Map(row.taps.map((t) => [t.id, t]))
    // Mes taps pas encore envoyés font foi ; une fois envoyés, la version du serveur (corrections du coach) l'emporte.
    for (const m of mine) if (!m.sent || !byId.has(m.tap.id)) byId.set(m.tap.id, m.tap)
    // Mes réinitialisations de départ, même pas encore envoyées.
    for (const v of voids) { const t = byId.get(v.tapId); if (t && !t.voided) byId.set(v.tapId, { ...t, voided: true, voidedBy: name, voidedAt: v.at }) }
    const penById = new Map((row.penalties ?? []).map((p) => { const x = penaltyFrom(p); return [x.id, x] as const }))
    for (const m of pens) { const cur = penById.get(m.pen.id); if (!m.sent || !cur || m.pen.updatedAt > cur.updatedAt) penById.set(m.pen.id, m.pen) }
    return {
      id: row.code, code: row.code, createdAt: Date.parse(row.created_at), splits, athletes: row.athletes, taps: [...byId.values()],
      penalties: [...penById.values()],
      ...(row.manches && row.manches > 1 ? { manches: row.manches, rankMode: row.rank_mode ?? 'best' } : {}),
      ...(row.slalom ? { slalom: row.slalom } : {})
    }
  }, [row, mine, pens, voids, name])
  const results = useMemo(() => (session ? computeAll(session) : []), [session])
  const idle = results.filter((r) => r.openStart === undefined)
  // Horloge commune figée tant que quelqu'un est sur l'eau.
  const onWater = results.some((r) => r.openStart !== undefined)
  useEffect(() => { holdClock(onWater) }, [onWater])
  const unsent = mine.filter((m) => !m.sent).length

  const flash = (text: string, extra: string | undefined, id: string) => {
    setToast({ text, extra, id })
    clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 3500)
  }

  const add = (taps: Tap[]) => setMine((list) => [...list, ...taps.map((tap) => ({ tap, sent: false }))])

  const impulse = (e: PointerEvent) => {
    e.preventDefault()
    setPressed(true)
    setPending((p) => [...p, eventTime(e)])
    tapFeedback()
  }

  const canDo = (r: AthleteResult, k: Kind) =>
    roles.includes(k) &&
    (k === 'start' ? r.openStart === undefined : r.openStart !== undefined && (k !== 'split' || r.openSplits.length < splits))

  const manches = session?.manches ?? 0
  const record = (r: AthleteResult, k: Kind, at?: number, force = false) => {
    if (!canDo(r, k)) return
    // Plusieurs manches : alerte si l'athlète les a déjà toutes courues.
    if (k === 'start' && manches && r.runs.length >= manches && !force) return setOver({ r, t: at })
    const t = at ?? pending[0] ?? (downAt.current || serverNow())
    if (at === undefined && pending.length) setPending((p) => p.slice(1))
    else if (at === undefined) tapFeedback()
    // Départ : toute la vague part ensemble.
    const mates =
      k === 'start' && session
        ? waveOf(session.athletes, r.athlete.id).map((a) => results.find((x) => x.athlete.id === a.id)!).filter((x) => x && canDo(x, 'start'))
        : [r]
    const taps: Tap[] = mates.map((x) => ({ id: uid(), t, athleteId: x.athlete.id, kind: k, by: name }))
    add(taps)
    const label = k === 'split' ? `INTER ${r.openSplits.length + 1}` : k === 'start' && manches > 1 ? `DÉPART · MANCHE ${r.runs.length + 1}` : KIND_LABEL[k]
    flash(`${mates.map((x) => (x.athlete.bib !== undefined ? `${x.athlete.bib} ${x.athlete.name}` : x.athlete.name)).join(' + ')} — ${label}`, k !== 'start' && r.openStart !== undefined ? fmtDuration(t - r.openStart) : fmtClock(t), taps.map((x) => x.id).join(','))
  }

  const massStart = () => {
    const t = pending[0]
    if (t === undefined || idle.length < 2) return
    setPending((p) => p.slice(1))
    const taps = idle.map((r) => ({ id: uid(), t, athleteId: r.athlete.id, kind: 'start' as Kind, by: name }))
    add(taps)
    flash(`${idle.length} athlètes — DÉPART`, fmtClock(t), taps.map((x) => x.id).join(','))
  }

  /** Réinitialiser le départ d'un athlète en course : départ et inters du passage en cours annulés (tracé sur le serveur). */
  const resetStart = (athleteId: string) => {
    if (!session) return
    const list = session.taps.filter((t) => !t.voided && t.athleteId === athleteId && t.kind).sort((a, b) => a.t - b.t)
    let open: Tap | undefined
    for (const t of list) if (t.kind === 'start') open = t; else if (t.kind === 'finish') open = undefined
    if (!open) return
    const ids = list.filter((t) => t.t >= open!.t).map((t) => t.id)
    const at = Date.now()
    setVoids((v) => [...v.filter((x) => !ids.includes(x.tapId)), ...ids.map((tapId) => ({ tapId, sent: false, at }))])
    const a = session.athletes.find((x) => x.id === athleteId)
    flash(`${a?.name ?? ''} — départ réinitialisé`, 'Peut être relancé', '')
  }

  const upsertPenalty = (p: Penalty) => setPens((l) => [...l.filter((x) => x.pen.id !== p.id), { pen: p, sent: false }])

  // Compte à rebours : prochain athlète pas parti dans l'ordre de départ (avec sa vague).
  const nextUp = useMemo(() => {
    if (!session) return []
    const touched = new Set(session.taps.filter((t) => !t.voided && t.athleteId && t.kind === 'start').map((t) => t.athleteId!))
    const idleIds = new Set(results.filter((x) => x.openStart === undefined).map((x) => x.athlete.id))
    // D'abord la première vague jamais partie ; sinon (manches suivantes) la première vague au repos.
    const w = waves(session.athletes).find((g) => g.every((a) => !touched.has(a.id))) ?? waves(session.athletes).find((g) => g.every((a) => idleIds.has(a.id)))
    return (w ?? []).map((a) => results.find((x) => x.athlete.id === a.id)!).filter(Boolean)
  }, [session, results])

  const undo = (ids: string) => {
    const set = new Set(ids.split(','))
    setMine((list) => list.map((m) => (set.has(m.tap.id) ? { tap: { ...m.tap, voided: true }, sent: false } : m)))
    setToast(null)
  }

  const claim = async (e: Event) => {
    e.preventDefault()
    const n = nameInput.trim()
    if (!n) return
    const { error } = await supabase!.rpc('claim_timer', { p_token: token, p_name: n })
    if (error && navigator.onLine) return flash(frError(error), undefined, '')
    setName(n)
  }

  if (status === 'loading') return <div class="screen ath-screen"><p class="px muted center-msg">Chargement…</p></div>
  if (status === 'invalid' || (status === 'error' && !row))
    return (
      <div class="screen ath-screen">
        <div class="px center-msg">
          <img src="/logo.png" alt="" width={120} height={120} />
          <h1>{status === 'invalid' ? 'Lien invalide' : 'Connexion impossible'}</h1>
          <p class="muted">{status === 'invalid' ? "Ce lien chronométreur n'existe pas ou a été retiré par le coach." : 'Vérifie ta connexion internet, puis recharge la page.'}</p>
        </div>
      </div>
    )

  const r = row!
  const rolesText = r.roles.map((k) => KIND_LABEL[k]).join(' + ')

  if (!name) {
    return (
      <div class="screen ath-screen">
        <header class="px ath-head">
          <div>
            <span class="label">Chronométreur · {r.code}</span>
            <h1>Droits : {rolesText}</h1>
          </div>
          <img src="/logo.png" alt="Torcy Canoë-Kayak" width={56} height={56} />
        </header>
        <form class="px join" onSubmit={claim}>
          <h2 class="ath-q" style={{ marginBottom: 0 }}>Ton nom ?</h2>
          <p class="muted" style={{ margin: 0 }}>Le coach verra qui a pris chaque temps.</p>
          <div class="field">
            <input value={nameInput} onInput={(e) => setNameInput((e.target as HTMLInputElement).value)} placeholder="Prénom du chronométreur" maxLength={40} autocapitalize="words" required />
            <button class="add" type="submit" aria-label="Valider">→</button>
          </div>
        </form>
      </div>
    )
  }

  const kinds = (['start', 'split', 'finish'] as Kind[]).filter((k) => r.roles.includes(k) && (k !== 'split' || splits > 0))
  const prec = clockPrecision()

  return (
    <div class="screen timer board keeper">
      <header class="timer-head px">
        <span class="label">
          {name} · {rolesText}
          <span class={`sync ${online && !unsent ? 'ok' : online ? 'pending' : 'offline'}`}>
            {' '}● {!live ? 'Séance terminée' : !online ? `Hors ligne${unsent ? ` · ${unsent} à envoyer` : ''}` : unsent ? `Envoi… (${unsent})` : `En ligne${prec ? ` · ±${prec} ms` : ''}`}
          </span>
        </span>
        <span class="pill solid">{r.code}</span>
      </header>

      <div class="status">
        {live && r.roles.includes('start') && nextUp.length > 0 && (
          <StartCountdown
            label={nextUp.map((x) => (x.athlete.bib !== undefined ? `Dossard ${x.athlete.bib} – ${x.athlete.name}` : x.athlete.name)).join(' + ')}
            sub={manches > 1 ? `${ordinal(nextUp[0].runs.length + 1)} départ / Manche ${nextUp[0].runs.length + 1}` : undefined}
            disabled={!!manches && nextUp.every((x) => x.runs.length >= manches)}
            hidden={pending.length > 0 || !!toast}
            onActive={setCdActive}
            onFire={(t) => record(nextUp[0], 'start', t, true)}
          />
        )}
        {cdActive ? null : !live ? (
          <div class="last">LA SÉANCE EST TERMINÉE · MERCI {name.toUpperCase()}</div>
        ) : pending.length > 0 ? (
          <div class="confirm waiting" role="status">
            <span class="txt">
              <b>{pending.length} impulsion{pending.length > 1 ? 's' : ''} en attente</b>
              <span class="mono">{fmtClock(pending[0])} → choisir la ligne</span>
            </span>
            {r.roles.includes('start') && idle.length > 1 && idle.length === results.length ? (
              <button class="q" onClick={massStart}>Tous partent</button>
            ) : (
              <button class="q" onClick={() => setPending((p) => p.slice(1))} aria-label="Supprimer l'impulsion"><Icon name="x" size={20} /></button>
            )}
          </div>
        ) : toast ? (
          <div class="confirm" role="status">
            <span class="txt"><b>{toast.text}</b><span class="mono">{toast.extra}</span></span>
            {toast.id && <button class="undo" onClick={() => undo(toast.id)}>Annuler</button>}
            <Icon name="check" />
          </div>
        ) : r.roles.includes('start') && nextUp.length > 0 ? null : (
          <p class="hint-line">Touchez le <b>logo</b>, puis la ligne de l'athlète.<span>Séance de {fmtHM(Date.parse(r.created_at))} · toucher un temps pour une pénalité</span></p>
        )}
      </div>

      <div class={`rows-head px n${kinds.length} ${results.length > 10 ? 'dense' : ''}`}>
        <span class="label">Athlète</span>
        <span class="label">Temps</span>
        {kinds.map((k) => <span key={k} class="label c">{SHORT[k]}</span>)}
      </div>

      <ul class={`rows n${kinds.length} ${results.length > 10 ? 'dense' : ''} ${pending.length ? 'armed' : ''}`}>
        {results.length === 0 && <li class="none">En attente des athlètes…</li>}
        {results.map((a) => {
          const run = a.openStart !== undefined
          const next = autoKind(a, splits)
          const lastRun = a.runs[a.runs.length - 1]
          return (
            <li key={a.athlete.id} class={`${run ? 'running' : ''} ${a.athlete.withPrev ? 'with-prev' : ''} ${!run && !lastRun && !(manches > 1) ? 'idle' : ''}`}>
              <span class="nm">
                {run && <span class="dot" />}
                {a.athlete.bib !== undefined && <span class="bibn mono">{a.athlete.bib}</span>}
                <span class="n">{a.athlete.name}</span>
              </span>
              {run || lastRun ? (
                <button class="tm mono tm-pen" onClick={() => setPenId(a.athlete.id)} aria-label={`Pénalités de ${a.athlete.name}`}>
                  {run ? fmtDuration(now - a.openStart!) : fmtDuration(lastRun!.time)}
                  <small>{manches > 1 ? `M${run ? a.runs.length + 1 : a.runs.length} · ` : ''}{!run && lastRun?.pen ? `+${lastRun.pen} s pén.` : run ? 'pénalité ›' : 'pén. ›'}</small>
                </button>
              ) : (
                <span class="tm mono idle">—{manches > 1 && <small>Manche {Math.min(nextManche(a), manches)}</small>}</span>
              )}
              {kinds.map((k) => k === 'start' && run ? (
                <button key={k} class="act reset" disabled={!live} aria-label={`Réinitialiser le départ de ${a.athlete.name}`} onClick={() => setResetId(a.athlete.id)}>↺</button>
              ) : (
                <button
                  key={k}
                  class={`act ${k === next ? 'next' : ''}`}
                  disabled={!live || !canDo(a, k)}
                  aria-label={`${KIND_LABEL[k]} ${a.athlete.name}`}
                  onPointerDown={(e) => { downAt.current = eventTime(e) }}
                  onClick={() => record(a, k)}
                >
                  {SHORT[k]}
                </button>
              ))}
            </li>
          )
        })}
      </ul>

      {penId && session && (
        <PenaltySheet session={session} athleteId={penId} author={name} onUpsert={upsertPenalty} onClose={() => setPenId(null)} />
      )}

      {resetId && session && (() => {
        const a = session.athletes.find((x) => x.id === resetId)
        return (
          <div class="modal-wrap" onClick={() => setResetId(null)}>
            <div class="modal" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-label="Réinitialiser le départ">
              <h2>Réinitialiser le départ ?</h2>
              <p>{a?.bib !== undefined ? `${a.bib} ` : ''}{a?.name} revient à « pas parti » et pourra être relancé. Le départ annulé reste dans le journal du coach ({name}, {fmtClock(serverNow())}).</p>
              <button class="btn primary" onClick={() => { resetStart(resetId); setResetId(null) }}>Réinitialiser le départ</button>
              <button class="btn outline" onClick={() => setResetId(null)}>Garder le départ</button>
            </div>
          </div>
        )
      })()}

      {over && (
        <div class="modal-wrap" onClick={() => setOver(null)}>
          <div class="modal" onClick={(e) => e.stopPropagation()} role="alertdialog" aria-label="Toutes les manches faites">
            <h2>Déjà {manches} manche{manches > 1 ? 's' : ''}</h2>
            <p>{over.r.athlete.bib !== undefined ? `${over.r.athlete.bib} ` : ''}{over.r.athlete.name} a déjà couru toutes ses manches. Le lancer quand même ? Ce passage ne comptera pas au classement.</p>
            <button class="btn primary" onClick={() => { const o = over; setOver(null); record(o.r, 'start', o.t, true) }}>Lancer quand même</button>
            <button class="btn outline" onClick={() => setOver(null)}>Annuler</button>
          </div>
        </div>
      )}

      <div class="tap-dock">
        <div class="ring">
          <button
            class={`tap logo ${pressed ? 'pressed' : ''}`}
            aria-label="Impulsion — capturer le temps"
            disabled={!live}
            onPointerDown={impulse}
            onPointerUp={() => setPressed(false)}
            onPointerCancel={() => setPressed(false)}
            onPointerLeave={() => setPressed(false)}
            onContextMenu={(e) => e.preventDefault()}
          >
            <img src="/logo.png" alt="" draggable={false} />
            {pending.length > 0 && <span class="tap-count">{pending.length}</span>}
          </button>
        </div>
      </div>
    </div>
  )
}
