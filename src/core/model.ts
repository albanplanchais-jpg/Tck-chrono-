export type Kind = 'start' | 'split' | 'finish'

export interface Athlete {
  id: string
  name: string
  /** Numéro de dossard. */
  bib?: number
  /** Part en même temps que l'athlète précédent dans l'ordre de départ (même vague). */
  withPrev?: boolean
  /** Infos FFCK (si choisi dans la liste des licenciés). */
  licence?: string
  club?: string
  categorie?: string
  embarcation?: string
}

/** Un tap = un instant capturé. Les temps sont toujours recalculés à partir des taps. */
export interface Tap {
  id: string
  t: number // epoch ms (précision sub-ms possible)
  athleteId?: string
  kind?: Kind
  voided?: boolean
  /** Nom du chronométreur qui a pris ce tap (absent = le coach). */
  by?: string
}

/** Parcours de référence (ex. « Bassin 500 m ») : records et classement par parcours. */
export interface Course {
  id: string
  name: string
  /** Longueur en mètres. */
  distance?: number
  /** Nombre d'inters habituel sur ce parcours. */
  splits?: number
  notes?: string
}

export type SessionMode = 'classic' | 'mass' | 'pursuit'

export interface Session {
  id: string
  createdAt: number
  endedAt?: number
  athletes: Athlete[]
  taps: Tap[]
  /** Nombre de chronos intermédiaires attendus par passage (0 = aucun). */
  splits?: number
  /** Type de séance : départs libres (défaut), départ groupé de tous, ou poursuite. */
  mode?: SessionMode
  /** Poursuite : décalage de départ de chaque athlète (ms après le top départ) et temps de référence. */
  pursuit?: { fromId?: string; fromTitle?: string; offsets: Record<string, number>; refs: Record<string, number> }
  /** Parcours sur lequel la séance a été faite. */
  courseId?: string
  /** Coach qui a chronométré (séances partagées). Absent = séance de ce téléphone. */
  coachId?: string
  coachName?: string
  /** Titre libre (ex. « Bassin · 6 × 1 min »). */
  title?: string
  /** Commentaire libre (ex. « beaucoup de vent »). */
  comment?: string
  /** Chrono général pour lancer les bateaux : départ (heure commune, ms) et intervalle (s). */
  general?: { start?: number; interval?: number }
  /**
   * Slalom : nombre de portes et pénalités par passage (clé = id du tap d'arrivée,
   * valeur = pénalité de chaque porte en secondes : 0, 2 = touche, 50 = porte manquée).
   */
  slalom?: { gates: number; penalties?: Record<string, number[]> }
  /** Code à 6 caractères du lien athlète (séance synchronisée en ligne). */
  code?: string
  /** Version déjà intégrée de chaque tap de chronométreur (id → updated_at). */
  remoteSeen?: Record<string, string>
}

/** Pénalités de slalom (secondes). */
export const PEN_TOUCH = 2
export const PEN_MISS = 50

export const MODE_LABEL: Record<SessionMode, string> = { classic: 'Classique', mass: 'Mass start', pursuit: 'Poursuite' }

export const KIND_LABEL: Record<Kind, string> = { start: 'DÉPART', split: 'INTER', finish: 'ARRIVÉE' }

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36)
