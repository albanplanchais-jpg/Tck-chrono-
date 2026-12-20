import { useEffect, useState } from 'preact/hooks'
import { MODE_LABEL, type Athlete, type Course, type RankMode, type Session, type SessionMode } from '../core/model'
import { fmtOffset, pursuitPlan, type PursuitEntry } from '../core/modes'
import { fmtDay, fmtDuration, fmtHM } from '../core/format'
import type { Store } from '../store/useSession'
import { Icon } from '../components/Icon'
import { StartOrder } from '../components/StartOrder'
import { LicenseeSearch } from '../components/LicenseeSearch'
import type { useLicensees } from '../ffck/store'
import { label } from '../core/startOrder'
import type { User } from '@supabase/supabase-js'
import { cloudEnabled } from '../cloud/supabase'

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true

export function Setup({ store, user, courses = [], initialCourse, ffck, sessions = [], onBack }: {
  store: Store
  /** Séances passées : référence pour une poursuite. */
  sessions?: Session[]
  /** Retour à l'accueil de l'onglet Séance. */
  onBack?: () => void
  /** Licenciés FFCK (autocomplétion). */
  ffck?: ReturnType<typeof useLicensees>
  user?: User | null
  courses?: Course[]
  /** Parcours choisi depuis l'onglet Parcours (« Nouvelle séance sur ce parcours »). */
  initialCourse?: Course
}) {
  const [list, setList] = useState<Athlete[]>(store.lastGroup)
  const [hint, setHint] = useState(() => {
    try { return isIOS && !standalone && localStorage.getItem('tck-install-hint') !== '0' } catch { return isIOS && !standalone }
  })
  const [splits, setSplits] = useState(store.lastSplits)
  const [title, setTitle] = useState('')
  const [comment, setComment] = useState('')
  const [showMeta, setShowMeta] = useState(false)
  const [mode, setMode] = useState<UIMode | null>(null)
  // Slalom : nombre de portes du parcours (pénalités saisies porte par porte).
  const [gates, setGates] = useState(18)
  // Manches : nombre et classement (meilleure manche ou addition).
  const [manches, setManches] = useState(1)
  const [courseId, setCourseId] = useState<string | undefined>(initialCourse?.id)
  const [rankMode, setRankMode] = useState<RankMode>('best')
  const race = manches > 1 ? { manches, rankMode } : {}
  // Poursuite : séance de référence et ordre / décalages calculés.
  const [fromId, setFromId] = useState<string | null>(null)
  const [plan, setPlan] = useState<PursuitEntry[]>([])
  const candidates = sessions.filter((x) => x.endedAt && pursuitPlan(x).entries.length >= 2).slice(0, 12)
  const pickSource = (src: Session) => {
    setFromId(src.id)
    setPlan(pursuitPlan(src).entries)
    setTitle((t) => t || `Poursuite · ${src.title || fmtDay(src.createdAt)}`)
  }
  /** Retirer un athlète : les décalages repartent du plus lent restant. */
  const removeFromPlan = (id: string) =>
    setPlan((p) => {
      const rest = p.filter((e) => e.athlete.id !== id)
      const base = Math.min(...rest.map((e) => e.offset))
      return rest.map((e) => ({ ...e, offset: e.offset - base }))
    })
  // Résumé des réglages (bloc replié) : on voit tout d'un coup d'œil.
  const summary = [
    courses.find((c) => c.id === courseId)?.name ?? 'Parcours libre',
    mode === 'classic' || mode === 'slalom' ? (manches > 1 ? `${manches} manches · ${rankMode === 'sum' ? 'addition' : 'meilleure'}` : '1 manche') : null,
    splits ? `${splits} inter${splits > 1 ? 's' : ''}` : 'sans inter',
    title.trim() || null
  ].filter(Boolean).join(' · ')

  // Type utilisé la dernière fois : mis en avant au prochain choix.
  const lastMode = (() => { try { return (localStorage.getItem('tck-last-mode') as UIMode | null) ?? 'classic' } catch { return 'classic' } })()
  const begin = () => {
    try { if (mode) localStorage.setItem('tck-last-mode', mode) } catch { /* stockage bloqué */ }
    if (mode === 'pursuit') {
      const src = sessions.find((x) => x.id === fromId)
      store.start(plan.map((e) => ({ ...e.athlete, withPrev: undefined })), splits, title, comment, courseId, {
        mode,
        pursuit: {
          fromId: fromId ?? undefined,
          fromTitle: src?.title || (src ? fmtDay(src.createdAt) : undefined),
          offsets: Object.fromEntries(plan.map((e) => [e.athlete.id, e.offset])),
          refs: Object.fromEntries(plan.map((e) => [e.athlete.id, e.ref]))
        }
      })
    } else if (mode === 'slalom') store.start(list, splits, title, comment, courseId, { mode: 'classic', slalom: { gates }, ...race })
    else store.start(list, splits, title, comment, courseId, { mode: mode ?? 'classic', ...(mode === 'classic' ? race : {}) })
  }
  const canStart = mode === 'pursuit' ? plan.length >= 1 : !!list.length || cloudEnabled
  useEffect(() => {
    if (!initialCourse) return
    setCourseId(initialCourse.id)
    setTitle((t) => t || initialCourse.name)
    setSplits(initialCourse.splits ?? 0)
  }, [initialCourse?.id])
  const pickCourse = (c?: Course) => {
    const prev = courses.find((x) => x.id === courseId)
    setCourseId(c?.id)
    // Le nom de la séance suit le parcours tant qu'il n'a pas été changé à la main.
    setTitle((t) => (!t || t === prev?.name ? c?.name ?? '' : t))
    if (c) setSplits(c.splits ?? 0)
  }

  const has = (n: string) => list.some((a) => a.name.toLowerCase() === n.trim().toLowerCase())
  const add = (a: Athlete) =>
    !has(a.name) && !(a.licence && list.some((x) => x.licence === a.licence)) && setList((l) => [...l, { ...a, withPrev: undefined }])
  const myClub = ((user?.user_metadata?.club as string) || 'Torcy Canoë-Kayak').trim()
  const recents = store.roster.filter((a) => !has(a.name))

  if (!mode)
    return (
      <div class="screen setup">
        <div class="scroll px">
          {onBack && (
            <button class="back" onClick={onBack}><Icon name="left" size={18} stroke={2.6} />Accueil</button>
          )}
          <header class="head brand">
            <div>
              <span class="label">{fmtDay(Date.now())}{initialCourse ? ` · ${initialCourse.name}` : ''}</span>
              <h1>Quel type de séance ?</h1>
            </div>
            <img src="/logo.png" alt="Torcy Canoë-Kayak" width={72} height={72} />
          </header>
          <div class="mode-cards">
            {MODES.map((m) => (
              <button key={m.id} class={`mode-card ${m.id === lastMode ? 'is-last' : ''}`} onClick={() => setMode(m.id)}>
                <ModeArt mode={m.id} />
                <span class="mc-text">
                  {m.id === lastMode && <i class="mc-last">Comme la dernière fois</i>}
                  <b>{LABEL[m.id]}</b>
                  <small>{m.help}</small>
                </span>
                <Icon name="right" size={20} />
              </button>
            ))}
          </div>
          <div style={{ height: 24 }} />
        </div>
      </div>
    )

  return (
    <div class="screen setup">
      <div class="scroll px">
        <button class="back" onClick={() => setMode(null)}><Icon name="left" size={18} stroke={2.6} />Type de séance</button>
        <header class="head brand">
          <div>
            <span class="label">{fmtDay(Date.now())}</span>
            <h1>{LABEL[mode]}</h1>
          </div>
        </header>
        <p class="mode-help">{MODES.find((m) => m.id === mode)!.help}</p>
        {hint && (
          <div class="banner">
            <span>Pour installer l'app : <b>Partager</b> → <b>Sur l'écran d'accueil</b>.</span>
            <button class="rm" onClick={() => { setHint(false); try { localStorage.setItem('tck-install-hint', '0') } catch {} }} aria-label="Fermer"><Icon name="x" size={18} /></button>
          </div>
        )}

        {mode === 'slalom' && (
          <div class="gates-pick">
            <span>
              <b>Portes</b>
              <small>Touche = 2 s · porte manquée = 50 s</small>
            </span>
            <span class="stepper">
              <button type="button" onClick={() => setGates((g) => Math.max(1, g - 1))} aria-label="Une porte de moins" disabled={gates <= 1}>−</button>
              <b class="mono" aria-live="polite">{gates}</b>
              <button type="button" onClick={() => setGates((g) => Math.min(40, g + 1))} aria-label="Une porte de plus" disabled={gates >= 40}>+</button>
            </span>
          </div>
        )}

        {mode === 'pursuit' ? (
          <section class="pursuit">
            <span class="label white">Séance de référence</span>
            {!candidates.length && <p class="muted">Il faut une séance terminée avec au moins 2 athlètes chronométrés.</p>}
            <div class="chips src-pick">
              {candidates.map((x) => (
                <button key={x.id} class={`chip ${fromId === x.id ? 'on' : ''}`} onClick={() => pickSource(x)}>
                  {x.title || 'Séance'} · {fmtDay(x.createdAt)} {fmtHM(x.createdAt)}
                </button>
              ))}
            </div>
            {plan.length > 0 && (
              <>
                <div class="order-tools"><span class="label white">Ordre de départ · {plan.length}</span><span class="label">Écart</span></div>
                <ol class="plan">
                  {plan.map((e, i) => (
                    <li key={e.athlete.id}>
                      <span class="idx mono">{i + 1}</span>
                      <span class="p-name">
                        <b>{e.athlete.bib !== undefined && <span class="bibn mono">{e.athlete.bib}</span>}{e.athlete.name}</b>
                        <small class="mono">réf. {fmtDuration(e.ref)}</small>
                      </span>
                      <b class="mono p-off">{fmtOffset(e.offset)}</b>
                      <button class="rm" onClick={() => removeFromPlan(e.athlete.id)} aria-label={`Retirer ${e.athlete.name}`}><Icon name="x" size={18} /></button>
                    </li>
                  ))}
                </ol>
                <p class="mode-help">Départ du dernier à {fmtOffset(Math.max(...plan.map((e) => e.offset)))} après le top.</p>
              </>
            )}
          </section>
        ) : (
          <>
        <div style={{ marginTop: 14 }}>
          <LicenseeSearch
            index={ffck?.index}
            count={ffck?.count}
            version={ffck?.version}
            status={ffck?.status ?? 'idle'}
            myClub={myClub}
            roster={store.roster}
            isAdded={(a) => list.some((x) => (a.licence && x.licence === a.licence) || x.name.toLowerCase() === a.name.toLowerCase())}
            onAdd={add}
          />
        </div>

        {recents.length > 0 && (
          <section class="recents">
            <span class="label">Mon groupe</span>
            <div class="chips">
              {recents.length > 1 && (
                <button class="chip all" onClick={() => setList((l) => [...l, ...recents.map((a) => ({ ...a, withPrev: undefined }))])}>
                  <Icon name="plus" size={18} stroke={2.6} />Tout le groupe ({recents.length})
                </button>
              )}
              {recents.map((a) => (
                <button key={a.id} class="chip" onClick={() => add(a)}><Icon name="plus" size={18} stroke={2.6} />{label(a)}</button>
              ))}
            </div>
          </section>
        )}
        {list.length === 0 ? (
          <p class="muted empty-line">
            {cloudEnabled
              ? 'Ajoute des athlètes, ou démarre et partage le lien : ils s’inscrivent eux-mêmes.'
              : 'Ajoute au moins un athlète pour démarrer.'}
          </p>
        ) : (
          <StartOrder
            athletes={list}
            onChange={setList}
            onRemove={(id) => setList((l) => l.filter((x) => x.id !== id))}
            noWaves={mode === 'mass'}
            title={mode === 'mass' ? 'Au départ' : 'Ordre de départ'}
          />
        )}

          </>
        )}

        <section class={`settings ${showMeta ? 'open' : ''}`}>
          <button class="set-head" aria-expanded={showMeta} onClick={() => setShowMeta(!showMeta)}>
            <span>
              <b>Réglages</b>
              <small>{summary}</small>
            </span>
            <Icon name={showMeta ? 'up' : 'down'} size={20} />
          </button>
          {showMeta && (
            <div class="set-body">
            {courses.length > 0 && (
              <div class="course-pick">
                <span class="label">Parcours</span>
                <div class="chips">
                  <button class={`chip ${!courseId ? 'on' : ''}`} onClick={() => pickCourse(undefined)}>Libre</button>
                  {courses.map((c) => (
                    <button key={c.id} class={`chip ${courseId === c.id ? 'on' : ''}`} aria-pressed={courseId === c.id} onClick={() => pickCourse(c)}>
                      <Icon name="flag" size={14} stroke={2.4} />{c.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(mode === 'classic' || mode === 'slalom') && (
              <div class="gates-pick manches-pick">
                <span>
                  <b>Manches</b>
                  <small>{manches > 1 ? 'Chaque départ est rattaché à sa manche' : 'Une seule manche (passages libres)'}</small>
                </span>
                <span class="stepper">
                  <button type="button" onClick={() => setManches((n) => Math.max(1, n - 1))} aria-label="Une manche de moins" disabled={manches <= 1}>−</button>
                  <b class="mono" aria-live="polite">{manches}</b>
                  <button type="button" onClick={() => setManches((n) => Math.min(5, n + 1))} aria-label="Une manche de plus" disabled={manches >= 5}>+</button>
                </span>
                {manches > 1 && (
                  <div class="seg-sm two rank-pick" role="group" aria-label="Classement sur les manches">
                    <button type="button" class={rankMode === 'best' ? 'on' : ''} aria-pressed={rankMode === 'best'} onClick={() => setRankMode('best')}>Meilleure</button>
                    <button type="button" class={rankMode === 'sum' ? 'on' : ''} aria-pressed={rankMode === 'sum'} onClick={() => setRankMode('sum')}>Addition</button>
                  </div>
                )}
              </div>
            )}
            <div class="opt set-row">
              <span class="label white">Chronos inter</span>
              <div class="seg-sm" role="group" aria-label="Nombre de chronos intermédiaires par passage">
                {[0, 1, 2, 3].map((n) => (
                  <button key={n} class={splits === n ? 'on' : ''} aria-pressed={splits === n} onClick={() => setSplits(n)}>
                    {n === 0 ? 'Non' : n}
                  </button>
                ))}
              </div>
            </div>
            <label class="title-in">
              <span class="label">Nom de la séance · facultatif</span>
              <input value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} placeholder="Bassin · 6 × 1 min" maxLength={80} />
            </label>
            <label class="title-in">
              <span class="label">Commentaire · facultatif</span>
              <input value={comment} onInput={(e) => setComment((e.target as HTMLInputElement).value)} placeholder="Beaucoup de vent, eau calme…" maxLength={500} />
            </label>
            </div>
          )}
        </section>
      </div>

      <footer class="bottom bar">
        <button class="btn primary" disabled={!canStart} onClick={begin}>
          {mode === 'classic' ? 'Démarrer la séance' : mode === 'slalom' ? 'Démarrer le slalom' : mode === 'mass' ? 'Préparer le mass start' : 'Préparer la poursuite'}
          {mode !== 'pursuit' && list.length > 0 && <small class="btn-count">{list.length}</small>}
        </button>
      </footer>
    </div>
  )
}

/** Types proposés à l'écran : le slalom est une séance classique avec portes et pénalités. */
type UIMode = SessionMode | 'slalom'
const LABEL: Record<UIMode, string> = { ...MODE_LABEL, slalom: 'Slalom' }

const MODES: { id: UIMode; help: string }[] = [
  { id: 'classic', help: 'Chacun part quand tu touches son DÉP, seul ou par vagues.' },
  { id: 'mass', help: 'Tout le monde part ensemble : un seul toucher donne le départ.' },
  { id: 'pursuit', help: "Le plus lent part en premier avec son écart : le premier arrivé gagne." },
  { id: 'slalom', help: 'Avec portes : à l\'arrivée, touche (2 s) ou porte manquée (50 s), porte par porte.' }
]

/** Petit schéma : 3 couloirs, départs (ronds) et arrivée (trait) selon le mode. */
function ModeArt({ mode }: { mode: UIMode }) {
  if (mode === 'slalom')
    return (
      <svg class="mode-art" viewBox="0 0 100 60" aria-hidden="true">
        <path d="M6 44 C 20 44, 22 16, 36 16 S 52 44, 64 44 S 82 16, 94 16" fill="none" stroke="currentColor" stroke-opacity=".35" stroke-width="3" stroke-linecap="round" stroke-dasharray="1 6" />
        {[[30, 8], [58, 36], [86, 8]].map(([x, y]) => (
          <g key={x}>
            <line x1={x - 6} y1={y} x2={x - 6} y2={y + 16} stroke="currentColor" stroke-width="3" stroke-linecap="round" />
            <line x1={x + 6} y1={y} x2={x + 6} y2={y + 16} stroke="currentColor" stroke-width="3" stroke-linecap="round" />
            <line x1={x - 6} y1={y} x2={x + 6} y2={y} stroke="currentColor" stroke-width="1.5" />
          </g>
        ))}
        <circle cx="6" cy="44" r="4.5" fill="currentColor" />
      </svg>
    )
  const starts = mode === 'classic' ? [8, 26, 44] : mode === 'mass' ? [8, 8, 8] : [8, 20, 34]
  const ends = mode === 'classic' ? [52, 70, 88] : mode === 'mass' ? [70, 84, 62] : [88, 88, 88]
  return (
    <svg class="mode-art" viewBox="0 0 100 60" aria-hidden="true">
      {[14, 30, 46].map((y, i) => (
        <g key={y}>
          <line x1="4" y1={y} x2="96" y2={y} stroke="currentColor" stroke-opacity=".18" stroke-width="2" stroke-linecap="round" />
          <line x1={starts[i]} y1={y} x2={ends[i]} y2={y} stroke="currentColor" stroke-width="4" stroke-linecap="round" />
          <circle cx={starts[i]} cy={y} r="4.5" fill="currentColor" />
        </g>
      ))}
      {mode !== 'classic' && <line x1={mode === 'mass' ? 8 : 88} y1="5" x2={mode === 'mass' ? 8 : 88} y2="55" stroke="currentColor" stroke-width="2" stroke-dasharray="3 3" />}
    </svg>
  )
}
