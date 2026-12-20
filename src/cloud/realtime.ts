import { useEffect, useRef } from 'preact/hooks'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './supabase'

/**
 * Signal temps réel d'une course (Supabase Realtime, « broadcast ») : quand un poste écrit
 * (tap, pénalité, réinitialisation…), il envoie « changed » sur le canal de la course ; tous les
 * autres appareils rechargent aussitôt. Le canal ne transporte AUCUNE donnée : les données restent
 * derrière les règles d'accès. Si le temps réel ne passe pas (réseau faible), la relecture
 * régulière (toutes les 2 s) prend le relais : rien n'est perdu.
 */
const channels = new Map<string, { ch: RealtimeChannel; listeners: Set<() => void>; ready: boolean }>()

function channel(code: string) {
  if (!supabase) return null
  let c = channels.get(code)
  if (!c) {
    const ch = supabase.channel(`race-${code}`, { config: { broadcast: { self: false, ack: false } } })
    const entry = { ch, listeners: new Set<() => void>(), ready: false }
    ch.on('broadcast', { event: 'changed' }, () => entry.listeners.forEach((fn) => fn()))
    ch.subscribe((status) => { entry.ready = status === 'SUBSCRIBED' })
    channels.set(code, entry)
    c = entry
  }
  return c
}

/** Prévient les autres appareils qu'il y a du nouveau sur cette course. */
export function racePing(code: string | undefined) {
  if (!code) return
  const c = channel(code)
  if (!c) return
  try { c.ch.send({ type: 'broadcast', event: 'changed', payload: {} }) } catch { /* relecture régulière */ }
}

/** Appelle `onChange` (au plus toutes les 300 ms) quand un autre appareil signale du nouveau. */
export function useRacePing(code: string | undefined, onChange: () => void) {
  const cb = useRef(onChange)
  cb.current = onChange
  useEffect(() => {
    if (!code) return
    const c = channel(code)
    if (!c) return
    let t: number | undefined
    const fn = () => { clearTimeout(t); t = window.setTimeout(() => cb.current(), 300) }
    c.listeners.add(fn)
    return () => { c.listeners.delete(fn); clearTimeout(t) }
  }, [code])
}
