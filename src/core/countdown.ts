/**
 * Compte à rebours de départ, sans dérive :
 * - tout se calcule à partir d'un HORODATAGE CIBLE (heure de départ), jamais en décrémentant un compteur ;
 * - l'affichage arrondit toujours à la seconde supérieure (« 4 » de 4,0 s à 3,0 s restantes) :
 *   chaque chiffre dure exactement une seconde, aucun ne saute ni ne dure deux fois plus longtemps ;
 * - le temps de départ enregistré est l'heure cible, pas l'instant où le minuteur s'est déclenché.
 */

/** Chiffre affiché pour un temps restant (ms) : 4 000 → 4, 3 999 → 4, 3 000 → 3, 1 → 1, 0 → 0 (« Partez »). */
export const countdownDigit = (remaining: number) => (remaining <= 0 ? 0 : Math.ceil(remaining / 1000))

/** Instants (même base que la cible) des bips : un court à chaque seconde des 3 dernières, un long au départ. */
export function beepPlan(target: number, lastSeconds = 3): { at: number; long: boolean }[] {
  const out: { at: number; long: boolean }[] = []
  for (let k = lastSeconds; k >= 1; k--) out.push({ at: target - k * 1000, long: false })
  out.push({ at: target, long: true })
  return out
}

/**
 * Heure de départ à enregistrer (heure commune serveur) pour une cible exprimée en performance.now().
 * timeOrigin + cible = heure du téléphone ; + décalage serveur = heure commune.
 */
export const plannedStart = (targetPerf: number, timeOrigin: number, serverOffset: number) => timeOrigin + targetPerf + serverOffset

/** Prochain lancement d'un chrono général à intervalle (heure commune), ou undefined. */
export function nextLaunch(start: number | undefined, intervalSec: number | undefined, now: number): number | undefined {
  if (start === undefined || !intervalSec) return undefined
  const per = intervalSec * 1000
  if (now < start) return start
  return start + Math.ceil((now - start) / per) * per
}

/**
 * Un DÉP pris juste autour d'un lancement programmé (± tolérance) est calé sur l'heure du lancement :
 * le temps enregistré est l'heure prévue, pas la réaction du doigt. Sinon, l'heure du tap.
 */
export function snapToLaunch(t: number, start: number | undefined, intervalSec: number | undefined, tolerance = 1500) {
  if (start === undefined || !intervalSec) return { t, snapped: false, gap: 0 }
  const per = intervalSec * 1000
  const k = Math.round((t - start) / per)
  const target = start + k * per
  return Math.abs(t - target) <= tolerance && k >= 0 ? { t: target, snapped: true, gap: t - target } : { t, snapped: false, gap: 0 }
}
