import type { Session } from '../core/model'
import { penaltyFrom } from './sync'

/** Ligne renvoyée par public_session (athlètes /s/ et spectateurs /v/), selon les migrations passées. */
export interface PublicRow {
  code: string; created_at: string; ended_at: string | null; splits: number
  athletes: Session['athletes']; taps: Session['taps']; updated_at?: string
  title?: string | null; comment?: string | null; slalom?: Session['slalom'] | null
  manches?: number | null; rank_mode?: Session['rankMode'] | null; penalties?: any[] | null
  mode?: Session['mode'] | null; general?: Session['general'] | null
}

/** Séance (lecture seule) à partir de public_session. */
export const publicSession = (r: PublicRow): Session => ({
  id: r.code,
  code: r.code,
  createdAt: Date.parse(r.created_at),
  endedAt: r.ended_at ? Date.parse(r.ended_at) : undefined,
  splits: r.splits,
  athletes: r.athletes ?? [],
  taps: r.taps ?? [],
  ...(r.title ? { title: r.title } : {}),
  ...(r.comment ? { comment: r.comment } : {}),
  ...(r.slalom ? { slalom: r.slalom } : {}),
  ...(r.manches && r.manches > 1 ? { manches: r.manches, rankMode: r.rank_mode ?? 'best' } : {}),
  ...(r.penalties?.length ? { penalties: r.penalties.map(penaltyFrom) } : {}),
  ...(r.mode ? { mode: r.mode } : {}),
  ...(r.general ? { general: r.general } : {})
})
