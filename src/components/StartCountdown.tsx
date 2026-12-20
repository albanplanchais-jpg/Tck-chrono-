import { useEffect, useRef, useState } from 'preact/hooks'
import { beepPlan, countdownDigit, plannedStart } from '../core/countdown'
import { scheduleBeeps } from '../device/feedback'
import { toServer } from '../cloud/clock'
import { Icon } from './Icon'

const CHOICES = [5, 10, 30]

/** Écarts mesurés (ms) entre l'heure prévue et l'heure enregistrée / le déclenchement réel (contrôle < 50 ms). */
export const countdownLog: { planned: number; recorded: number; recordGap: number; fireLate: number }[] = []

/**
 * Départ au compte à rebours (starter) : « Départ dans 5 s » → 5, 4, 3 (bip), 2 (bip), 1 (bip), PARTEZ (bip long).
 * Le départ est enregistré à l'heure CIBLE exacte (heure commune serveur), même si l'écran ou le minuteur a du retard.
 * Annulable à tout moment avant le départ.
 */
export function StartCountdown({ label, sub, disabled, onFire, onActive, hidden }: {
  /** Qui part (« Dossard 12 – Emma »). */
  label: string
  /** Précision (« 2e départ / Manche 2 »). */
  sub?: string
  disabled?: boolean
  /** Prévient quand le compte à rebours tourne (l'écran le garde alors toujours visible). */
  onActive?: (active: boolean) => void
  /** Masqué (mais gardé monté) quand l'écran affiche autre chose. */
  hidden?: boolean
  /** Départ : heure commune exacte prévue (ms). */
  onFire: (t: number) => void
}) {
  const [secs, setSecs] = useState(5)
  const [target, setTarget] = useState<number | null>(null) // en performance.now()
  const [digit, setDigit] = useState(0)
  const stop = useRef<() => void>(() => {})
  const fired = useRef(false)
  const fire = useRef(onFire)
  fire.current = onFire

  const active = useRef(onActive)
  active.current = onActive
  useEffect(() => { active.current?.(target !== null) }, [target])

  useEffect(() => {
    if (target === null) return
    fired.current = false
    stop.current = scheduleBeeps(beepPlan(target))
    let raf = 0
    const tick = () => {
      const now = performance.now()
      const left = target - now
      setDigit(countdownDigit(left))
      if (left <= 0 && !fired.current) {
        fired.current = true
        // Heure enregistrée = heure cible (heure commune), pas l'heure de ce rafraîchissement.
        const planned = plannedStart(target, performance.timeOrigin, toServer(0))
        const recorded = planned
        countdownLog.push({ planned, recorded, recordGap: recorded - planned, fireLate: now - target })
        console.info(`[départ] prévu ${new Date(planned).toISOString()} · enregistré · écart ${recorded - planned} ms (déclenché ${Math.round(now - target)} ms après le top)`)
        fire.current(recorded)
        setTimeout(() => setTarget(null), 900)
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    // Filet de sécurité si l'écran ne rafraîchit plus (onglet en arrière-plan) : départ au plus tard 50 ms après.
    const safety = window.setTimeout(tick, Math.max(0, target - performance.now()) + 50)
    return () => { cancelAnimationFrame(raf); clearTimeout(safety) }
  }, [target])

  useEffect(() => () => stop.current(), [])

  const cancel = () => { stop.current(); setTarget(null) }

  if (hidden && target === null) return null
  if (target !== null)
    return (
      <div class={`countdown ${digit === 0 ? 'go' : ''}`} role="timer" aria-live="assertive">
        <span class="cd-who">{label}{sub && <small>{sub}</small>}</span>
        <b class="cd-digit mono">{digit === 0 ? 'PARTEZ' : digit}</b>
        {digit > 0 && <button class="cd-cancel" onClick={cancel}><Icon name="x" size={18} />Annuler</button>}
      </div>
    )

  return (
    <div class="cd-start">
      <button class="cd-go" disabled={disabled} onClick={() => setTarget(performance.now() + secs * 1000)}>
        <Icon name="stopwatch" size={18} />
        <span><b>Départ dans {secs} s · {label}</b><small>{sub ?? 'Bips 3, 2, 1 puis départ'}</small></span>
      </button>
      <button class="cd-secs mono" onClick={() => setSecs(CHOICES[(CHOICES.indexOf(secs) + 1) % CHOICES.length])} aria-label="Durée du compte à rebours">{secs} s</button>
    </div>
  )
}
