import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { uid, type Athlete, type Kind, type Penalty, type Session, type Tap } from '../core/model'
import { get, set } from 'idb-keyval'
import { cloudEnabled, newCode } from '../cloud/supabase'
import { storeKey } from '../demo'
import { archive, loadRoster, loadSession, saveRoster, saveSession } from './db'

export function useSessionStore() {
  const [ready, setReady] = useState(false)
  const [session, setSession] = useState<Session | undefined>()
  const [roster, setRoster] = useState<Athlete[]>([])
  const [lastSplits, setLastSplits] = useState(0)
  const rosterRef = useRef<Athlete[]>([])
  rosterRef.current = roster
  const loaded = useRef(false)

  useEffect(() => {
    Promise.all([loadSession(), loadRoster(), get<number>(storeKey('splits'))]).then(([s, r, sp]) => {
      setSession(s)
      setRoster(r)
      setLastSplits(sp ?? 0)
      loaded.current = true
      setReady(true)
    })
  }, [])

  // Sauvegarde après chaque modification (chaque tap).
  useEffect(() => {
    // Séance terminée puis corrigée (pénalités, journal…) : l'historique garde la dernière version.
    if (loaded.current && session?.endedAt) archive(session)
    if (loaded.current) saveSession(session)
  }, [session])

  const patchTaps = useCallback((fn: (taps: Tap[]) => Tap[]) => {
    setSession((s) => (s ? { ...s, taps: fn(s.taps) } : s))
  }, [])

  const start = useCallback(
    (
      athletes: Athlete[],
      splits = 0,
      title = '',
      comment = '',
      courseId?: string,
      extra: Pick<Session, 'mode' | 'pursuit' | 'slalom' | 'manches' | 'rankMode'> = {}
    ) => {
      setLastSplits(splits)
      set(storeKey('splits'), splits)
      const clean = athletes.map(({ withPrev: _w, ...a }) => a)
      const next = [...clean, ...roster.filter((a) => !athletes.some((x) => x.name.toLowerCase() === a.name.toLowerCase()))].slice(0, 200)
      setRoster(next)
      saveRoster(next)
      const t = title.trim().slice(0, 80)
      setSession({
        id: uid(), createdAt: Date.now(), athletes, taps: [], splits,
        ...(t ? { title: t } : {}),
        ...(comment.trim() ? { comment: comment.trim().slice(0, 500) } : {}),
        ...(courseId ? { courseId } : {}),
        ...(extra.mode && extra.mode !== 'classic' ? { mode: extra.mode } : {}),
        ...(extra.pursuit ? { pursuit: extra.pursuit } : {}),
        ...(extra.slalom ? { slalom: { gates: extra.slalom.gates, penalties: {} } } : {}),
        ...(extra.manches && extra.manches > 1 ? { manches: extra.manches, rankMode: extra.rankMode ?? 'best' } : {}),
        ...(cloudEnabled ? { code: newCode() } : {})
      })
    },
    [roster]
  )

  const addTap = useCallback(
    (t: number, kind?: Kind) => {
      const id = uid()
      patchTaps((taps) => [...taps, kind ? { id, t, kind } : { id, t }])
      return id
    },
    [patchTaps]
  )

  /** Groupe du coach chargé depuis la base : il fait foi, les athlètes locaux en plus sont gardés. */
  const mergeRoster = useCallback((cloud: Athlete[]) => {
    setRoster((r) => {
      const names = new Set(cloud.map((a) => a.name.toLowerCase()))
      const next = [...cloud, ...r.filter((a) => !names.has(a.name.toLowerCase()) && !cloud.some((c) => c.id === a.id))]
      saveRoster(next)
      return next
    })
  }, [])

  const removeFromRoster = useCallback((id: string) => {
    setRoster((r) => {
      const next = r.filter((a) => a.id !== id)
      saveRoster(next)
      return next
    })
  }, [])

  const addToRoster = useCallback((a: Athlete) => {
    setRoster((r) => {
      // Même fiche (même id) remplacée ; un autre athlète n'est jamais supprimé, même s'il porte ce nom.
      const next = [a, ...r.filter((x) => x.id !== a.id)]
      saveRoster(next)
      return next
    })
  }, [])

  /** Titre, commentaire, chrono général. */
  const setMeta = useCallback(
    (patch: Partial<Pick<Session, 'title' | 'comment' | 'general' | 'splits' | 'manches' | 'rankMode'>>) => setSession((s) => (s ? { ...s, ...patch } : s)),
    []
  )

  /** Slalom : pénalité d'une porte (0, 2 ou 50 s) pour un passage (tap d'arrivée). */
  const setPenalty = useCallback((finishId: string, gate: number, value: number) =>
    setSession((s) => {
      if (!s?.slalom) return s
      const cur = [...(s.slalom.penalties?.[finishId] ?? Array(s.slalom.gates).fill(0))]
      while (cur.length < s.slalom.gates) cur.push(0)
      cur[gate] = value
      const penalties = { ...(s.slalom.penalties ?? {}) }
      if (cur.some(Boolean)) penalties[finishId] = cur
      else delete penalties[finishId]
      return { ...s, slalom: { ...s.slalom, penalties } }
    }), [])

  /** Pénalité ajoutée / modifiée / supprimée (supprimée = deleted, gardée pour l'historique). */
  const upsertPenalty = useCallback((p: Penalty) =>
    setSession((s) => (s ? { ...s, penalties: [...(s.penalties ?? []).filter((x) => x.id !== p.id), p] } : s)), [])

  /** Pénalités venues des autres postes : la version la plus récente l'emporte. */
  const mergePenalties = useCallback((list: Penalty[]) =>
    setSession((s) => {
      if (!s || !list.length) return s
      const byId = new Map((s.penalties ?? []).map((p) => [p.id, p]))
      let changed = false
      for (const p of list) {
        const cur = byId.get(p.id)
        if (!cur || p.updatedAt > cur.updatedAt) { byId.set(p.id, p); changed = true }
      }
      return changed ? { ...s, penalties: [...byId.values()] } : s
    }), [])

  /**
   * Réinitialiser le départ d'un athlète en course (faux départ, mauvais dossard, départ lancé par erreur) :
   * le départ et les inters du passage en cours sont annulés, avec la trace (qui, quand). Il redevient « pas parti ».
   */
  const resetStart = useCallback((athleteId: string, by: string) =>
    setSession((s) => {
      if (!s) return s
      const mine = s.taps.filter((t) => !t.voided && t.athleteId === athleteId && t.kind).sort((a, b) => a.t - b.t)
      let open: Tap | undefined
      for (const t of mine) if (t.kind === 'start') open = t; else if (t.kind === 'finish') open = undefined
      if (!open) return s
      const at = Date.now()
      const ids = new Set(mine.filter((t) => t.t >= open!.t).map((t) => t.id))
      return { ...s, taps: s.taps.map((t) => (ids.has(t.id) ? { ...t, voided: true, voidedBy: by, voidedAt: at } : t)) }
    }), [])

  /** Annulations faites par un chronométreur (réinitialisation de départ) : appliquées avec leur trace. */
  const mergeVoids = useCallback((rows: { tapId: string; voided: boolean; author: string; at: number }[]) =>
    setSession((s) => {
      if (!s || !rows.length) return s
      const by = new Map(rows.map((r) => [r.tapId, r]))
      let changed = false
      const taps = s.taps.map((t) => {
        const v = by.get(t.id)
        if (!v || (t.voidedAt !== undefined && t.voidedAt >= v.at) || (!!t.voided === v.voided && t.voidedBy === v.author)) return t
        changed = true
        return { ...t, voided: v.voided || undefined, voidedBy: v.author, voidedAt: v.at }
      })
      return changed ? { ...s, taps } : s
    }), [])

  /** Nouvel ordre de départ / dossards pendant la séance. */
  const setAthletes = useCallback((athletes: Athlete[]) => setSession((s) => (s ? { ...s, athletes } : s)), [])

  /** Athlète qui a rejoint la séance par le lien (ignoré si le nom existe déjà). */
  const addAthletes = useCallback((list: Athlete[]) => {
    setSession((s) => {
      if (!s) return s
      const byName = new Map(list.map((a) => [a.name.toLowerCase(), a]))
      const known = new Set(s.athletes.map((a) => a.name.toLowerCase()))
      // Un athlète déjà dans le groupe garde son identifiant (historique continu).
      const fresh = list
        .filter((a) => !known.has(a.name.toLowerCase()))
        .map((a) => {
          const g = rosterRef.current.find((x) => x.name.toLowerCase() === a.name.toLowerCase())
          return g ? { ...g, ...(a.bib !== undefined ? { bib: a.bib } : {}) } : a
        })
      // Dossard donné par l'athlète : complète un athlète déjà inscrit par le coach sans dossard.
      let changed = false
      const athletes = s.athletes.map((a) => {
        const j = byName.get(a.name.toLowerCase())
        if (j?.bib !== undefined && a.bib === undefined) { changed = true; return { ...a, bib: j.bib } }
        return a
      })
      return fresh.length || changed ? { ...s, athletes: [...athletes, ...fresh] } : s
    })
  }, [])

  /**
   * Intègre les taps des chronométreurs. Seules les versions nouvelles (updated_at)
   * sont appliquées : une correction faite par le coach n'est pas écrasée.
   */
  const mergeRemote = useCallback((rows: (Tap & { updatedAt: string })[]) => {
    setSession((s) => {
      if (!s) return s
      const seen = s.remoteSeen ?? {}
      const fresh = rows.filter((r) => seen[r.id] !== r.updatedAt)
      if (!fresh.length) return s
      const byId = new Map(s.taps.map((t) => [t.id, t]))
      const nextSeen = { ...seen }
      for (const { updatedAt, ...tap } of fresh) {
        byId.set(tap.id, tap)
        nextSeen[tap.id] = updatedAt
      }
      return { ...s, taps: [...byId.values()], remoteSeen: nextSeen }
    })
  }, [])

  /** Plusieurs passages d'un coup (top départ d'un mass start ou d'une poursuite). */
  const addAssignedMany = useCallback(
    (items: { t: number; athleteId: string; kind: Kind }[]) => patchTaps((taps) => [...taps, ...items.map((it) => ({ id: uid(), ...it }))]),
    [patchTaps]
  )

  /** Enregistre directement un passage (bouton d'une ligne sans impulsion en attente). */
  const addAssigned = useCallback(
    (t: number, athleteId: string, kind: Kind) => patchTaps((taps) => [...taps, { id: uid(), t, athleteId, kind }]),
    [patchTaps]
  )

  /**
   * Attribue un tap à un ou plusieurs athlètes (départ / arrivée groupés) :
   * le premier garde le tap, les autres reçoivent un tap au même instant.
   */
  const assignMany = useCallback(
    (id: string, items: { athleteId: string; kind: Kind }[]) =>
      patchTaps((taps) => {
        const src = taps.find((x) => x.id === id)
        if (!src || !items.length) return taps
        const [first, ...rest] = items
        return [
          ...taps.map((x) => (x.id === id ? { ...x, ...first, voided: false } : x)),
          ...rest.map((it) => ({ id: uid(), t: src.t, ...it }))
        ]
      }),
    [patchTaps]
  )

  /**
   * Annuler : revient aux taps d'avant, SAUF ceux des chronométreurs arrivés entre-temps
   * (sinon ils disparaîtraient pour de bon : ils sont déjà marqués comme vus).
   */
  const restore = useCallback((prev: Tap[]) =>
    patchTaps((cur) => {
      const ids = new Set(prev.map((t) => t.id))
      return [...prev, ...cur.filter((t) => !ids.has(t.id) && t.by)]
    }), [patchTaps])
  const voidTap = useCallback((id: string, by?: string) =>
    patchTaps((taps) => taps.map((x) => (x.id === id ? { ...x, voided: true, ...(by ? { voidedBy: by, voidedAt: Date.now() } : {}) } : x))), [patchTaps])

  const end = useCallback(() => {
    setSession((s) => {
      if (!s) return s
      const done = { ...s, endedAt: Date.now() }
      archive(done)
      return done
    })
  }, [])
  const resume = useCallback(() => setSession((s) => (s ? { ...s, endedAt: undefined } : s)), [])
  const [lastGroup, setLastGroup] = useState<Athlete[]>([])
  const reset = useCallback(() => {
    if (session) setLastGroup(session.athletes)
    setSession(undefined)
  }, [session])

  return { ready, session, roster, lastGroup, lastSplits, start, setPenalty, upsertPenalty, mergePenalties, resetStart, mergeVoids, addTap, addAssignedMany, setMeta, mergeRoster, removeFromRoster, addToRoster, setAthletes, addAthletes, mergeRemote, addAssigned, assignMany, restore, voidTap, end, resume, reset }
}

export type Store = ReturnType<typeof useSessionStore>
