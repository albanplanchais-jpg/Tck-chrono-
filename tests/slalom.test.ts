import { describe, expect, it } from 'vitest'
import { computeAthlete, ranking } from '../src/core/results'
import type { Session } from '../src/core/model'
import { resultsText } from '../src/device/share'

const A = { id: 'a', name: 'Lucas' }
const B = { id: 'b', name: 'Emma' }
const taps: Session['taps'] = [
  { id: 's1', t: 0, athleteId: 'a', kind: 'start' },
  { id: 'f1', t: 90000, athleteId: 'a', kind: 'finish' }, // 90 s
  { id: 's2', t: 1000, athleteId: 'b', kind: 'start' },
  { id: 'f2', t: 94000, athleteId: 'b', kind: 'finish' } // 93 s
]

describe('slalom', () => {
  it('ajoute les pénalités (2 s touche, 50 s manquée) au temps du passage', () => {
    const r = computeAthlete(A, taps, { f1: [0, 2, 0, 50] })
    expect(r.runs[0]).toMatchObject({ raw: 90000, pen: 52, time: 142000, finishId: 'f1' })
    expect(r.best).toBe(142000)
  })
  it('classe sur le temps avec pénalités', () => {
    const s: Session = { id: 's', createdAt: 0, athletes: [A, B], taps, slalom: { gates: 18, penalties: { f1: [2, 2, 2] } } }
    const rk = ranking(s)
    // Lucas 90 + 6 = 96 s, Emma 93 s sans pénalité : Emma gagne.
    expect(rk.map((r) => `${r.rank} ${r.athlete.name} ${r.best}`)).toEqual(['1 Emma 93000', '2 Lucas 96000'])
    expect(rk[1].gap).toBe(3000)
  })
  it('sans pénalités : temps inchangé', () => {
    expect(computeAthlete(A, taps).runs[0]).toMatchObject({ raw: 90000, pen: 0, time: 90000 })
  })
  it('WhatsApp : détail brut + pénalités', () => {
    const s: Session = { id: 's', createdAt: 0, athletes: [A, B], taps, slalom: { gates: 18, penalties: { f1: [0, 50] } } }
    const t = resultsText(s)
    expect(t).toContain('Slalom · 18 portes')
    expect(t).toMatch(/01:30\.00 \+ 50 s/)
  })
})
