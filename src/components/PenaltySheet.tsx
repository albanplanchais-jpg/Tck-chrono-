import { useMemo, useState } from 'preact/hooks'
import { PEN_MISS, PEN_TOUCH, uid, type Penalty, type Session } from '../core/model'
import { resultOf } from '../core/results'
import { fmtDuration, fmtHM } from '../core/format'
import { Icon } from './Icon'

const NEXT: Record<number, number> = { 0: PEN_TOUCH, [PEN_TOUCH]: PEN_MISS, [PEN_MISS]: 0 }
const QUICK = [2, 5, 50]

/** « 2 » → 2 ; « 2,5 » → 2.5 ; invalide → undefined. */
export const parseSeconds = (v: string) => {
  const n = Number(v.replace(',', '.').trim())
  return Number.isFinite(n) && n > 0 && n <= 9999 ? Math.round(n * 100) / 100 : undefined
}

/**
 * Pénalités d'un athlète, manche par manche. Ouverte depuis n'importe quel poste (coach ou
 * chronométreur, quel que soit son rôle) : +2 s, +5 s, +50 s ou saisie libre, motif facultatif,
 * modifier / supprimer. Slalom : grille des portes en plus (coach).
 */
export function PenaltySheet({ session, athleteId, author, onUpsert, onGate, onClose, manche: initial }: {
  session: Session
  athleteId: string
  /** Manche ouverte au départ (sinon : celle en cours, ou la dernière courue). */
  manche?: number
  /** Nom affiché comme auteur des pénalités ajoutées. */
  author: string
  onUpsert: (p: Penalty) => void
  /** Slalom : pénalité d'une porte (coach). */
  onGate?: (finishId: string, gate: number, value: number) => void
  onClose: () => void
}) {
  const athlete = session.athletes.find((a) => a.id === athleteId)
  const res = useMemo(() => (athlete ? resultOf(athlete, session) : undefined), [athlete, session.taps, session.slalom, session.penalties])
  const runs = res?.runs ?? []
  const running = res?.openStart !== undefined
  const count = Math.max(runs.length + (running ? 1 : 0), session.manches ?? 1, 1)
  const [manche, setManche] = useState(initial ?? (running ? runs.length + 1 : Math.max(runs.length, 1)))
  const [value, setValue] = useState('')
  const [reason, setReason] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  if (!athlete) return null

  const run = runs[manche - 1]
  const list = (session.penalties ?? []).filter((p) => p.athleteId === athleteId && p.manche === manche && !p.deleted).sort((a, b) => a.at - b.at)
  const gates = onGate && session.slalom && run ? session.slalom.gates : 0
  const gatePens = run ? session.slalom?.penalties?.[run.finishId] ?? [] : []
  const editingPen = list.find((p) => p.id === editing)

  const add = (seconds: number) => {
    const now = Date.now()
    if (editingPen) onUpsert({ ...editingPen, seconds, reason: reason.trim() || undefined, updatedAt: now })
    else onUpsert({ id: uid(), athleteId, manche, seconds, reason: reason.trim() || undefined, author, at: now, updatedAt: now })
    setValue(''); setReason(''); setEditing(null)
  }
  const free = parseSeconds(value)

  return (
    <div class="modal-wrap" onClick={onClose}>
      <div class="modal pen-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Pénalités de ${athlete.name}`}>
        <div class="share-head">
          <h2>{athlete.bib !== undefined && <span class="bibn mono">{athlete.bib}</span>}{athlete.name}</h2>
          <button class="rm" onClick={onClose} aria-label="Fermer"><Icon name="x" size={24} /></button>
        </div>

        {count > 1 && (
          <div class="seg-sm pen-runs" role="group" aria-label="Manche">
            {Array.from({ length: count }, (_, i) => (
              <button key={i} class={i + 1 === manche ? 'on' : ''} aria-pressed={i + 1 === manche} onClick={() => { setManche(i + 1); setEditing(null) }}>M{i + 1}</button>
            ))}
          </div>
        )}

        <div class="pen-total">
          {run ? (
            <>
              <span class="mono raw">{fmtDuration(run.raw)}</span>
              <span class="mono plus">+ {run.pen} s</span>
              <b class="mono">{fmtDuration(run.time)}</b>
            </>
          ) : (
            <span class="muted">{running && manche === runs.length + 1 ? 'En course · la pénalité comptera à l’arrivée' : 'Manche pas encore courue'}</span>
          )}
        </div>

        <div class="pen-quick">
          {QUICK.map((q) => (
            <button key={q} class="pen-q mono" onClick={() => add(q)} aria-label={`Ajouter ${q} secondes`}>+{q} s</button>
          ))}
        </div>
        <div class="pen-free">
          <input class="mono" value={value} onInput={(e) => setValue((e.target as HTMLInputElement).value)} placeholder="Autre" inputMode="decimal" aria-label="Pénalité en secondes" />
          <input value={reason} onInput={(e) => setReason((e.target as HTMLInputElement).value)} placeholder="Motif (facultatif)" maxLength={80} aria-label="Motif" />
          <button class="pill solid" disabled={!free} onClick={() => free && add(free)}>{editingPen ? 'Modifier' : 'Ajouter'}</button>
        </div>

        {list.length > 0 && (
          <ul class="pen-list">
            {list.map((p) => (
              <li key={p.id} class={editing === p.id ? 'on' : ''}>
                <button class="pen-item" onClick={() => { setEditing(p.id); setValue(String(p.seconds)); setReason(p.reason ?? '') }}>
                  <b class="mono">+{p.seconds} s</b>
                  <small>{[p.reason, `${p.author} · ${fmtHM(p.at)}`].filter(Boolean).join(' · ')}</small>
                </button>
                <button class="rm" aria-label={`Supprimer la pénalité de ${p.seconds} secondes`} onClick={() => onUpsert({ ...p, deleted: true, updatedAt: Date.now() })}>
                  <Icon name="x" size={18} />
                </button>
              </li>
            ))}
          </ul>
        )}

        {gates > 0 && run && (
          <>
            <p class="pen-legend">Portes : touche → <b>2 s</b> → <b>50 s</b> (manquée) → rien.</p>
            <div class="gates">
              {Array.from({ length: gates }, (_, g) => {
                const v = gatePens[g] ?? 0
                return (
                  <button
                    key={g}
                    class={`gate ${v === PEN_TOUCH ? 'touch' : v === PEN_MISS ? 'miss' : ''}`}
                    aria-label={`Porte ${g + 1} : ${v === PEN_TOUCH ? 'touche, 2 secondes' : v === PEN_MISS ? 'manquée, 50 secondes' : 'sans pénalité'}`}
                    onClick={() => onGate!(run.finishId, g, NEXT[v] ?? 0)}
                  >
                    <small>{g + 1}</small>
                    <b class="mono">{v ? v : '·'}</b>
                  </button>
                )
              })}
            </div>
          </>
        )}

        <button class="btn primary" onClick={onClose}>Valider</button>
      </div>
    </div>
  )
}
