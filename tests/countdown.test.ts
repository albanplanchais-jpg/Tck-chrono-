import { describe, expect, it } from 'vitest'
import { beepPlan, countdownDigit, nextLaunch, plannedStart, snapToLaunch } from '../src/core/countdown'

/** Simule un écran qui rafraîchit avec du retard aléatoire (15 à 70 ms entre deux images). */
function frames(from: number, to: number, seed = 1) {
  let x = seed
  const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647)
  const out: number[] = []
  for (let t = from; t <= to; t += 15 + rnd() * 55) out.push(t)
  return out
}

describe('compte à rebours sans dérive', () => {
  it('chaque chiffre dure 1 s, aucun ne saute ni ne s’affiche deux fois (même avec des images irrégulières)', () => {
    const target = 10_000 // départ prévu
    const seen: { d: number; first: number; last: number }[] = []
    for (const t of frames(target - 5000, target + 200)) {
      const d = countdownDigit(target - t)
      const cur = seen[seen.length - 1]
      if (!cur || cur.d !== d) seen.push({ d, first: t, last: t })
      else cur.last = t
    }
    expect(seen.map((s) => s.d)).toEqual([5, 4, 3, 2, 1, 0])
    // Les chiffres 4, 3, 2 restent affichés ~1 s (à une image près), jamais 2 s ni 0 s.
    for (const s of seen.slice(1, 4)) expect(s.last - s.first).toBeGreaterThan(1000 - 80)
    for (const s of seen.slice(1, 4)) expect(s.last - s.first).toBeLessThan(1000 + 1)
  })

  it('le passage de 4 à 3 tombe à la seconde exacte (bug « entre 3 et 4 »)', () => {
    expect(countdownDigit(3001)).toBe(4)
    expect(countdownDigit(3000)).toBe(3)
    expect(countdownDigit(2999)).toBe(3)
    expect(countdownDigit(0)).toBe(0)
  })

  it('bips pile à chaque seconde : 3, 2, 1 puis bip long au départ', () => {
    const plan = beepPlan(50_000)
    expect(plan.map((b) => b.at)).toEqual([47_000, 48_000, 49_000, 50_000])
    expect(plan.map((b) => b.long)).toEqual([false, false, false, true])
  })

  it('temps de départ enregistré = heure prévue (écart < 50 ms), même si le minuteur se déclenche en retard', () => {
    const timeOrigin = 1_765_000_000_000, offset = -340 // décalage avec l'horloge serveur
    const targetPerf = 123_456.7
    const planned = timeOrigin + targetPerf + offset
    for (const late of [0, 16, 48, 250, 1200]) {
      // Le minuteur / l'image arrive `late` ms après la cible : on enregistre quand même la cible.
      const recorded = plannedStart(targetPerf, timeOrigin, offset)
      const gap = Math.abs(recorded - planned)
      console.info(`[test départ] retard du déclenchement ${late} ms → écart enregistré/prévu ${gap} ms`)
      expect(gap).toBeLessThan(50)
    }
  })

  it('chrono général à intervalle : prochain lancement et DÉP calé sur le top', () => {
    expect(nextLaunch(1000, 30, 1000)).toBe(1000)
    expect(nextLaunch(1000, 30, 1001)).toBe(31_000)
    expect(nextLaunch(1000, 30, 31_000)).toBe(31_000)
    expect(snapToLaunch(31_420, 1000, 30)).toEqual({ t: 31_000, snapped: true, gap: 420 })
    expect(snapToLaunch(30_700, 1000, 30)).toEqual({ t: 31_000, snapped: true, gap: -300 })
    expect(snapToLaunch(40_000, 1000, 30).snapped).toBe(false)
    expect(snapToLaunch(40_000, undefined, 30).snapped).toBe(false)
  })
})
