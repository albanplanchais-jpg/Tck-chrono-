import { useMemo, useState } from 'preact/hooks'
import { PEN_MISS, PEN_TOUCH, type Session } from '../core/model'
import { computeAthlete } from '../core/results'
import { fmtDuration } from '../core/format'
import { Icon } from './Icon'

const NEXT: Record<number, number> = { 0: PEN_TOUCH, [PEN_TOUCH]: PEN_MISS, [PEN_MISS]: 0 }

/**
 * Slalom : pénalités d'un passage, porte par porte.
 * Un toucher sur une porte : rien → 2 s (touche) → 50 s (porte manquée) → rien.
 */
export function PenaltySheet({ session, athleteId, onPenalty, onClose }: {
  session: Session
  athleteId: string
  onPenalty: (finishId: string, gate: number, value: number) => void
  onClose: () => void
}) {
  const athlete = session.athletes.find((a) => a.id === athleteId)
  const gates = session.slalom?.gates ?? 0
  const res = useMemo(
    () => (athlete ? computeAthlete(athlete, session.taps, session.slalom?.penalties) : undefined),
    [athlete, session.taps, session.slalom]
  )
  const runs = res?.runs ?? []
  const [idx, setIdx] = useState(runs.length - 1)
  const run = runs[Math.min(Math.max(idx, 0), runs.length - 1)]
  if (!athlete || !run) return null
  const pens = session.slalom?.penalties?.[run.finishId] ?? []
  const touches = pens.filter((x) => x === PEN_TOUCH).length
  const misses = pens.filter((x) => x === PEN_MISS).length

  return (
    <div class="modal-wrap" onClick={onClose}>
      <div class="modal pen-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Pénalités de ${athlete.name}`}>
        <div class="share-head">
          <h2>{athlete.bib !== undefined && <span class="bibn mono">{athlete.bib}</span>}{athlete.name}</h2>
          <button class="rm" onClick={onClose} aria-label="Fermer"><Icon name="x" size={24} /></button>
        </div>

        {runs.length > 1 && (
          <div class="seg-sm pen-runs" role="group" aria-label="Passage">
            {runs.map((_, i) => (
              <button key={i} class={i === idx ? 'on' : ''} aria-pressed={i === idx} onClick={() => setIdx(i)}>P{i + 1}</button>
            ))}
          </div>
        )}

        <div class="pen-total">
          <span class="mono raw">{fmtDuration(run.raw)}</span>
          <span class="mono plus">+ {run.pen} s</span>
          <b class="mono">{fmtDuration(run.time)}</b>
        </div>
        <p class="pen-legend">
          Touche la porte : <b>2 s</b> (touche) → <b>50 s</b> (manquée) → rien.
          {touches + misses > 0 && <> · {touches} touche{touches > 1 ? 's' : ''}, {misses} manquée{misses > 1 ? 's' : ''}</>}
        </p>

        <div class="gates">
          {Array.from({ length: gates }, (_, g) => {
            const v = pens[g] ?? 0
            return (
              <button
                key={g}
                class={`gate ${v === PEN_TOUCH ? 'touch' : v === PEN_MISS ? 'miss' : ''}`}
                aria-label={`Porte ${g + 1} : ${v === PEN_TOUCH ? 'touche, 2 secondes' : v === PEN_MISS ? 'manquée, 50 secondes' : 'sans pénalité'}`}
                onClick={() => onPenalty(run.finishId, g, NEXT[v] ?? 0)}
              >
                <small>{g + 1}</small>
                <b class="mono">{v ? v : '·'}</b>
              </button>
            )
          })}
        </div>

        <button class="btn primary" onClick={onClose}>Valider</button>
      </div>
    </div>
  )
}
