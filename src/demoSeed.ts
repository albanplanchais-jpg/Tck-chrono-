import { get, set } from 'idb-keyval'
import type { Athlete, Course, Session, Tap } from './core/model'
import { storeKey } from './demo'

/** Données d'exemple du mode test : un groupe, trois parcours et quatre séances terminées. */
export function demoData(now = Date.now()) {
  const athletes: Athlete[] = [
    { id: 'demo-a1', name: 'Ilyan Martin', bib: 1 },
    { id: 'demo-a2', name: 'Emma Durand', bib: 3 },
    { id: 'demo-a3', name: 'Hugo Petit', bib: 7 },
    { id: 'demo-a4', name: 'Léa Moreau', bib: 10 },
    { id: 'demo-a5', name: 'Nathan Roux', bib: 12 },
    { id: 'demo-a6', name: 'Chloé Fournier', bib: 15 }
  ]
  const courses: Course[] = [
    { id: 'demo-c1', name: 'Bassin 500 m', distance: 500, splits: 1, notes: 'Départ au ponton, arrivée à la bouée jaune.' },
    { id: 'demo-c2', name: 'Slalom Torcy', splits: 0, notes: '18 portes, bassin d’eau vive.' },
    { id: 'demo-c3', name: 'Rivière 3 km', distance: 3000, splits: 2 }
  ]
  const day = 86400000
  let n = 0
  const id = () => `demo-t${++n}`

  /** Un passage : départ, inters (fractions du temps), arrivée. Renvoie l'id du tap d'arrivée. */
  const run = (taps: Tap[], a: string, start: number, ms: number, inters: number[] = []) => {
    taps.push({ id: id(), t: start, athleteId: a, kind: 'start' })
    for (const f of inters) taps.push({ id: id(), t: start + Math.round(ms * f), athleteId: a, kind: 'split' })
    const fin = id()
    taps.push({ id: fin, t: start + ms, athleteId: a, kind: 'finish' })
    return fin
  }

  // 1. Bassin 500 m, il y a 9 jours : un passage chacun, 1 inter.
  const t1 = now - 9 * day
  const s1: Tap[] = []
  ;[118400, 121900, 116200, 125300, 131800, 123700].forEach((ms, i) => run(s1, athletes[i].id, t1 + i * 30000, ms, [0.48]))

  // 2. Bassin 500 m, il y a 2 jours : deux passages chacun (progression).
  const t2 = now - 2 * day
  const s2: Tap[] = []
  ;[[116900, 115300], [120400, 119100], [114800, 113900], [124100, 122600], [129500, 128200], [121800, 120900]].forEach(([a, b], i) => {
    run(s2, athletes[i].id, t2 + i * 30000, a, [0.47])
    run(s2, athletes[i].id, t2 + 600000 + i * 30000, b, [0.47])
  })

  // 3. Slalom, il y a 5 jours : 18 portes avec pénalités.
  const t3 = now - 5 * day
  const s3: Tap[] = []
  const penalties: Record<string, number[]> = {}
  const gates = (list: [number, number][]) => { const g = Array(18).fill(0); for (const [i, v] of list) g[i] = v; return g }
  ;[
    [92400, gates([[3, 2]])],
    [95100, gates([])],
    [90200, gates([[7, 2], [12, 50]])],
    [97800, gates([[1, 2], [2, 2]])],
    [101300, gates([])],
    [96000, gates([[15, 2]])]
  ].forEach(([ms, g], i) => {
    const fin = run(s3, athletes[i].id, t3 + i * 45000, ms as number)
    if ((g as number[]).some(Boolean)) penalties[fin] = g as number[]
  })

  // 4. Rivière 3 km en mass start, hier : départ commun, 2 inters.
  const t4 = now - 1 * day
  const s4: Tap[] = []
  ;[742000, 755000, 731000, 768000, 790000, 760000].forEach((ms, i) => run(s4, athletes[i].id, t4, ms, [0.33, 0.66]))

  const sessions: Session[] = [
    { id: 'demo-s4', createdAt: t4 - 60000, endedAt: t4 + 800000, athletes, taps: s4, splits: 2, mode: 'mass', courseId: 'demo-c3', title: 'Rivière 3 km', comment: 'Vent de face sur la fin' },
    { id: 'demo-s2', createdAt: t2 - 60000, endedAt: t2 + 900000, athletes, taps: s2, splits: 1, courseId: 'demo-c1', title: 'Bassin 500 m · 2 passages' },
    { id: 'demo-s3', createdAt: t3 - 60000, endedAt: t3 + 500000, athletes, taps: s3, splits: 0, courseId: 'demo-c2', title: 'Slalom Torcy', slalom: { gates: 18, penalties } },
    { id: 'demo-s1', createdAt: t1 - 60000, endedAt: t1 + 400000, athletes, taps: s1, splits: 1, courseId: 'demo-c1', title: 'Bassin 500 m' }
  ]
  return { athletes, courses, sessions }
}

/** Remplit le mode test au premier lancement (ou à la demande). */
export async function seedDemo(force = false) {
  if (!force && (await get(storeKey('seeded')))) return
  const d = demoData()
  await set(storeKey('roster'), d.athletes)
  await set(storeKey('courses'), d.courses)
  await set(storeKey('history'), d.sessions)
  await set(storeKey('session'), undefined)
  await set(storeKey('seeded'), true)
}
