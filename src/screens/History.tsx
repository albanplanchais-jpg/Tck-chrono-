import { isDemo } from '../demo'
import { useMemo, useState } from 'preact/hooks'
import type { Course, Session } from '../core/model'
import { summarize } from '../core/stats'
import { SessionItem } from '../components/SessionItem'
import { Icon } from '../components/Icon'

interface Props {
  /** Compte connecté : permet de séparer « Mes séances » des séances des autres coachs. */
  userId?: string
  courses?: Course[]
  sessions: Session[]
  loading: boolean
  source: 'cloud' | 'local'
  onOpen: (s: Session) => void
  onRefresh: () => void
}

/** Toutes les séances du coach, de la plus récente à la plus ancienne, regroupées par mois. */
export function History({ userId, courses = [], sessions: allSessions, loading, source, onOpen, onRefresh }: Props) {
  const others = allSessions.some((x) => x.coachId && x.coachId !== userId)
  const [scope, setScope] = useState<'mine' | 'all'>('mine')
  const sessions = useMemo(
    () => (scope === 'all' ? allSessions : allSessions.filter((x) => !x.coachId || x.coachId === userId)),
    [allSessions, scope, userId]
  )
  const months = useMemo(() => {
    const out: { label: string; items: ReturnType<typeof summarize>[] }[] = []
    for (const s of sessions) {
      const label = new Date(s.createdAt).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
      const cap = label.charAt(0).toUpperCase() + label.slice(1)
      if (out[out.length - 1]?.label !== cap) out.push({ label: cap, items: [] })
      out[out.length - 1].items.push(summarize(s))
    }
    return out
  }, [sessions])

  return (
    <div class="screen tabbed">
      <div class="scroll px">
        <header class="page-head">
          <div>
            <span class="label">Historique</span>
            <h1>Mes séances</h1>
          </div>
          <button class="icon-btn" onClick={onRefresh} aria-label="Actualiser"><Icon name="undo" size={18} /></button>
        </header>
        {others && (
          <div class="segment n2 lic-scope" role="group" aria-label="Séances affichées" style={{ marginBottom: 6 }}>
            <button class={scope === 'mine' ? 'on' : ''} aria-pressed={scope === 'mine'} onClick={() => setScope('mine')}>Mes séances</button>
            <button class={scope === 'all' ? 'on' : ''} aria-pressed={scope === 'all'} onClick={() => setScope('all')}>Tous les coachs</button>
          </div>
        )}
        {source === 'local' && sessions.length > 0 && (
          <p class="note">{isDemo ? 'Mode test : séances d’exemple, enregistrées sur ce téléphone.' : 'Hors ligne : séances enregistrées sur ce téléphone.'}</p>
        )}

        {loading && !sessions.length ? (
          <p class="muted" style={{ padding: '24px 0' }}>Chargement…</p>
        ) : !sessions.length ? (
          <div class="empty-state">
            <div class="ico"><Icon name="stopwatch" size={24} stroke={1.8} /></div>
            <h3>Aucune séance</h3>
            <p>Les séances que tu chronomètres apparaîtront ici, avec les temps de chaque athlète.</p>
          </div>
        ) : (
          months.map((m) => (
            <section key={m.label} class="month">
              <div class="sec-head"><h2>{m.label}</h2><span class="label">{m.items.length} séance{m.items.length > 1 ? 's' : ''}</span></div>
              <ul class="sess-list">
                {m.items.map((sum) => <SessionItem
                    key={sum.session.id}
                    sum={sum}
                    course={courses.find((c) => c.id === sum.session.courseId)?.name}
                    coach={sum.session.coachId && sum.session.coachId !== userId ? sum.session.coachName || 'Autre coach' : undefined}
                    onOpen={() => onOpen(sum.session)}
                  />)}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  )
}
