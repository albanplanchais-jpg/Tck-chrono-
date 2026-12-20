import type { Athlete, Kind, Penalty, Session, Tap } from './model'

export interface Run {
  start: number
  finish: number
  /** Temps retenu = temps brut + pénalités (slalom). */
  time: number
  /** Temps brut, sans pénalités. */
  raw: number
  /** Pénalités du passage, en secondes (slalom). */
  pen: number
  /** Tap d'arrivée (clé des pénalités de slalom). */
  finishId: string
  /** Manche : 1er passage = manche 1, 2e = manche 2… */
  manche: number
  /** Temps intermédiaires, en ms depuis le départ. */
  splits: number[]
}

export interface AthleteResult {
  athlete: Athlete
  runs: Run[]
  best?: number
  openStart?: number // en course depuis…
  openSplits: number[] // inters déjà pris sur le passage en cours
}

export interface Ranked extends AthleteResult {
  rank?: number
  gap?: number
}

const active = (taps: Tap[]) => taps.filter((t) => !t.voided && t.athleteId && t.kind)

/** Associe chaque départ à l'arrivée suivante (inters entre les deux), par athlète. */
export type Penalties = Record<string, number[]> | undefined
export const penOf = (pen: Penalties, finishId: string) => (pen?.[finishId] ?? []).reduce((n, x) => n + (x || 0), 0)

/** Pénalités (liste) d'un athlète sur une manche, en secondes. */
export const listPen = (list: Penalty[] | undefined, athleteId: string, manche: number) =>
  (list ?? []).reduce((n, p) => (!p.deleted && p.athleteId === athleteId && p.manche === manche ? n + (Number(p.seconds) || 0) : n), 0)

export function computeAthlete(athlete: Athlete, taps: Tap[], penalties?: Penalties, list?: Penalty[]): AthleteResult {
  const mine = active(taps)
    .filter((t) => t.athleteId === athlete.id)
    .sort((a, b) => a.t - b.t)
  const runs: Run[] = []
  let open: number | undefined
  let splits: number[] = []
  for (const tap of mine) {
    if (tap.kind === 'start') {
      open = tap.t
      splits = []
    } else if (open === undefined || tap.t < open) {
      continue // inter ou arrivée sans départ : ignoré
    } else if (tap.kind === 'split') {
      splits.push(tap.t - open)
    } else {
      const manche = runs.length + 1
      const pen = penOf(penalties, tap.id) + listPen(list, athlete.id, manche)
      runs.push({ start: open, finish: tap.t, raw: tap.t - open, pen, time: tap.t - open + Math.round(pen * 1000), finishId: tap.id, manche, splits })
      open = undefined
      splits = []
    }
  }
  const best = runs.length ? Math.min(...runs.map((r) => r.time)) : undefined
  return { athlete, runs, best, openStart: open, openSplits: open === undefined ? [] : splits }
}

/** Résultat d'un athlète dans une séance (pénalités de slalom et pénalités saisies comprises). */
export const resultOf = (a: Athlete, s: Pick<Session, 'taps' | 'slalom' | 'penalties'>) => computeAthlete(a, s.taps, s.slalom?.penalties, s.penalties)

export function computeAll(session: Pick<Session, 'athletes' | 'taps' | 'slalom' | 'penalties'>): AthleteResult[] {
  return session.athletes.map((a) => resultOf(a, session))
}

/** État de chaque athlète juste avant un tap (ce tap exclu) — sert à proposer départ / inter / arrivée. */
export function stateAt(session: Session, tap: Tap): AthleteResult[] {
  return computeAll({ ...session, taps: session.taps.filter((x) => x.id !== tap.id && x.t <= tap.t) })
}

/** Ce qu'un tap devrait être pour cet athlète si le coach ne force rien. */
export function autoKind(r: AthleteResult, splits = 0): Kind {
  if (r.openStart === undefined) return 'start'
  return r.openSplits.length < splits ? 'split' : 'finish'
}

/**
 * Valeur de classement d'un athlète :
 * - une manche donnée : le temps de cette manche ;
 * - plusieurs manches, mode « addition » : somme des manches (seulement si toutes sont courues) ;
 * - sinon : meilleur temps (sur les manches prévues s'il y en a).
 */
export function scoreOf(r: AthleteResult, session: Pick<Session, 'manches' | 'rankMode'>, manche?: number): number | undefined {
  if (manche) return r.runs[manche - 1]?.time
  const n = session.manches
  const runs = n ? r.runs.slice(0, n) : r.runs
  if (!runs.length) return undefined
  if (n && n > 1 && session.rankMode === 'sum') return runs.length === n ? runs.reduce((t, x) => t + x.time, 0) : undefined
  return Math.min(...runs.map((x) => x.time))
}

/** Classement (meilleur temps, manche donnée ou addition des manches) ; ceux sans temps à la fin. */
export function ranking(session: Session, opts: { manche?: number } = {}): Ranked[] {
  const raw = computeAll(session)
  // Poursuite : le classement se fait à l'ordre d'arrivée (premier qui franchit la ligne).
  if (session.mode === 'pursuit' && !opts.manche) {
    const arrived = raw.filter((r) => r.runs.length).sort((a, b) => a.runs[0].finish - b.runs[0].finish)
    const first = arrived[0]?.runs[0].finish
    const ranked: Ranked[] = arrived.map((r) => ({
      ...r,
      rank: arrived.findIndex((x) => x.runs[0].finish === r.runs[0].finish) + 1,
      gap: r.runs[0].finish - first!
    }))
    return [...ranked, ...raw.filter((r) => !r.runs.length)]
  }
  // Classement au centième, comme l'affichage : deux temps affichés identiques sont ex aequo.
  const cs = (v: number | undefined) => (v === undefined ? undefined : Math.floor(v / 10) * 10)
  const all = raw.map((r) => ({ ...r, best: cs(scoreOf(r, session, opts.manche)) }))
  const timed = all.filter((r) => r.best !== undefined).sort((a, b) => a.best! - b.best!)
  const lead = timed[0]?.best
  // Ex aequo : même temps → même rang (1, 1, 3…).
  const ranked: Ranked[] = timed.map((r) => ({ ...r, rank: timed.findIndex((x) => x.best === r.best) + 1, gap: r.best! - lead! }))
  // Sans classement : d'abord ceux qui ont couru (manches incomplètes), puis les autres.
  const rest = all.filter((r) => r.best === undefined).sort((a, b) => b.runs.length - a.runs.length)
  return [...ranked, ...rest]
}

/** Manche en cours (athlète sur l'eau) ou qu'il va courir à son prochain départ (1, 2…). */
export const nextManche = (r: AthleteResult) => r.runs.length + 1

/** 1 → « 1er », 2 → « 2e »… */
export const ordinal = (n: number) => (n === 1 ? '1er' : `${n}e`)

export function pendingTaps(session: Session): Tap[] {
  return session.taps.filter((t) => !t.voided && (!t.athleteId || !t.kind)).sort((a, b) => a.t - b.t)
}

/** Numéro de l'inter (1, 2…) que représente ce tap. */
export function splitIndex(session: Session, tap: Tap): number {
  const r = stateAt(session, tap).find((x) => x.athlete.id === tap.athleteId)
  return (r?.openSplits.length ?? 0) + 1
}

export type { Kind }
