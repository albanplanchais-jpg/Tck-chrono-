import { get, set } from 'idb-keyval'
import type { Athlete, Course, Session } from '../core/model'
import { storeKey } from '../demo'

// Mode test : clés préfixées « demo: », jamais mélangées aux vraies données.
const K = { session: storeKey('session'), roster: storeKey('roster'), history: storeKey('history'), courses: storeKey('courses') }

export const loadSession = () => get<Session>(K.session)
export const saveSession = (s: Session | undefined) => set(K.session, s)

export const loadRoster = async () => (await get<Athlete[]>(K.roster)) ?? []
export const saveRoster = (r: Athlete[]) => set(K.roster, r)

// Historique toujours du plus récent au plus ancien (date de la séance, pas date de la dernière modification).
const newest = (list: Session[]) => [...list].sort((a, b) => b.createdAt - a.createdAt)
export const loadHistory = async () => newest((await get<Session[]>(K.history)) ?? [])
export async function archive(s: Session) {
  const h = await loadHistory()
  await set(K.history, newest([s, ...h.filter((x) => x.id !== s.id)]).slice(0, 100))
}

export const loadCourses = async () => (await get<Course[]>(K.courses)) ?? []
export const saveCourses = (c: Course[]) => set(K.courses, c)

/** Demande au navigateur de ne pas effacer nos données. */
export function requestPersist() {
  navigator.storage?.persist?.().catch(() => {})
}
