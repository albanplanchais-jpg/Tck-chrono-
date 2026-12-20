import { describe, expect, it } from 'vitest'
import { nextManche, ranking, resultOf } from '../src/core/results'
import type { Penalty, Session } from '../src/core/model'

const A = { id: 'a', name: 'Lucas', bib: 12 }
const B = { id: 'b', name: 'Emma', bib: 3 }
const run = (id: string, a: string, start: number, ms: number) => [
  { id: `${id}s`, t: start, athleteId: a, kind: 'start' as const },
  { id: `${id}f`, t: start + ms, athleteId: a, kind: 'finish' as const }
]
const taps = [...run('a1', 'a', 0, 90_000), ...run('b1', 'b', 1000, 92_000), ...run('a2', 'a', 200_000, 95_000), ...run('b2', 'b', 201_000, 91_000)]
const base: Session = { id: 's', createdAt: 0, athletes: [A, B], taps, manches: 2 }
const pen = (id: string, athleteId: string, manche: number, seconds: number, deleted = false): Penalty =>
  ({ id, athleteId, manche, seconds, author: 'Marie', at: 1, updatedAt: 1, ...(deleted ? { deleted } : {}) })

describe('manches et pénalités', () => {
  it('chaque passage est rattaché à sa manche', () => {
    const r = resultOf(A, base)
    expect(r.runs.map((x) => x.manche)).toEqual([1, 2])
    expect(nextManche(r)).toBe(3)
    expect(nextManche({ ...r, openStart: 5 })).toBe(3)
  })
  it('meilleure manche / addition / classement d’une manche', () => {
    expect(ranking({ ...base, rankMode: 'best' }).map((r) => `${r.athlete.name} ${r.best}`)).toEqual(['Lucas 90000', 'Emma 91000'])
    expect(ranking({ ...base, rankMode: 'sum' }).map((r) => `${r.athlete.name} ${r.best}`)).toEqual(['Emma 183000', 'Lucas 185000'])
    expect(ranking(base, { manche: 2 }).map((r) => r.athlete.name)).toEqual(['Emma', 'Lucas'])
  })
  it('addition : manches incomplètes non classées', () => {
    const s = { ...base, rankMode: 'sum' as const, taps: taps.filter((t) => !t.id.startsWith('b2')) }
    const rk = ranking(s)
    expect(rk[0]).toMatchObject({ rank: 1, athlete: { name: 'Lucas' } })
    expect(rk[1].rank).toBeUndefined()
  })
  it('pénalités de tous les postes ajoutées au temps de la bonne manche ; supprimées ignorées', () => {
    const s = { ...base, penalties: [pen('p1', 'a', 1, 2), pen('p2', 'a', 1, 50, true), pen('p3', 'a', 2, 5)] }
    const r = resultOf(A, s)
    expect(r.runs.map((x) => [x.raw, x.pen, x.time])).toEqual([[90_000, 2, 92_000], [95_000, 5, 100_000]])
    expect(ranking({ ...s, rankMode: 'best' })[0].athlete.name).toBe('Emma') // Lucas 92 s > Emma 91 s
  })
  it('passage au-delà des manches prévues : hors classement', () => {
    const extra = [...taps, ...run('a3', 'a', 400_000, 60_000)]
    expect(ranking({ ...base, taps: extra, rankMode: 'best' })[0].best).toBe(90_000)
  })
})
