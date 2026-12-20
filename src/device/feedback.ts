import { getSettings } from '../store/settings'

let ctx: AudioContext | undefined

export function tapFeedback() {
  const { vibrate, beep } = getSettings()
  if (vibrate) try { navigator.vibrate?.(25) } catch {}
  if (beep) try {
    ctx ??= new AudioContext()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.value = 1760
    g.gain.setValueAtTime(0.15, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.08)
    o.connect(g).connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + 0.09)
  } catch {}
}

/** Bip de lancement (chrono général) : toujours joué, indépendamment du réglage « bip au tap ». */
export function launchBeep(long = false) {
  try { navigator.vibrate?.(long ? 300 : 60) } catch {}
  try {
    ctx ??= new AudioContext()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.value = long ? 1320 : 880
    const d = long ? 0.45 : 0.12
    g.gain.setValueAtTime(0.25, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + d)
    o.connect(g).connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + d + 0.02)
  } catch {}
}

/**
 * iPhone (Safari) : le son n'est autorisé qu'après un toucher. On prépare donc le contexte audio
 * au premier toucher, pour que les bips du chrono général (déclenchés par le minuteur) sonnent.
 */
export function unlockAudioOnFirstTouch() {
  const unlock = () => {
    try {
      ctx ??= new AudioContext()
      if (ctx.state === 'suspended') ctx.resume()
      // Son silencieux très court : « réveille » la sortie audio sur iOS.
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      g.gain.value = 0
      o.connect(g).connect(ctx.destination)
      o.start()
      o.stop(ctx.currentTime + 0.01)
    } catch {}
  }
  window.addEventListener('pointerdown', unlock, { once: true, capture: true })
  // Au retour dans l'app, iOS peut suspendre le son : on le relance au toucher suivant.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') window.addEventListener('pointerdown', unlock, { once: true, capture: true })
  })
}

/**
 * Bips programmés à l'avance sur l'horloge audio (précision de l'échantillon, sans dérive de minuteur) :
 * `plan` en ms de performance.now(). Renvoie une fonction qui annule les bips pas encore joués.
 * Vibrations : déclenchées au plus près (minuteur recalé sur la cible à chaque seconde).
 */
export function scheduleBeeps(plan: { at: number; long: boolean }[]): () => void {
  const stops: (() => void)[] = []
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') ctx.resume()
    const c = ctx
    const nowPerf = performance.now()
    for (const b of plan) {
      const when = c.currentTime + (b.at - nowPerf) / 1000
      if (when < c.currentTime - 0.05) continue
      const o = c.createOscillator()
      const g = c.createGain()
      o.frequency.value = b.long ? 1320 : 880
      const d = b.long ? 0.45 : 0.12
      g.gain.setValueAtTime(0.0001, c.currentTime)
      g.gain.setValueAtTime(0.25, Math.max(when, c.currentTime))
      g.gain.exponentialRampToValueAtTime(0.0001, Math.max(when, c.currentTime) + d)
      o.connect(g).connect(c.destination)
      o.start(Math.max(when, c.currentTime))
      o.stop(Math.max(when, c.currentTime) + d + 0.02)
      stops.push(() => { try { o.stop() } catch { /* déjà fini */ } })
    }
  } catch { /* pas de son possible */ }
  for (const b of plan) {
    const id = window.setTimeout(() => { try { navigator.vibrate?.(b.long ? 300 : 60) } catch {} }, Math.max(0, b.at - performance.now()))
    stops.push(() => clearTimeout(id))
  }
  return () => stops.forEach((f) => f())
}
