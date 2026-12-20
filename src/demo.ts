/**
 * Mode test (démo) : l'app tourne sans compte ni serveur, avec des données d'exemple
 * rangées à part sur le téléphone (préfixe « demo: »). Les vraies données ne sont jamais touchées.
 *
 * Entrée : bouton « Mode test » de l'écran de connexion, ou l'adresse /app?demo=1.
 * Sortie : bouton « Quitter », ou /app?demo=0.
 */
const FLAG = 'tck-demo'

export const isDemo: boolean = (() => {
  try {
    // Liens partagés (athlète /s/, chronométreur /t/, spectateur /v/) : jamais en mode test.
    if (/^\/(s|t|v)\//.test(location.pathname)) return false
    const q = new URLSearchParams(location.search).get('demo')
    if (q === '1') localStorage.setItem(FLAG, '1')
    if (q === '0') localStorage.removeItem(FLAG)
    return localStorage.getItem(FLAG) === '1'
  } catch {
    return false
  }
})()

/** Préfixe des clés de stockage local : le mode test a ses propres données. */
export const storeKey = (k: string) => (isDemo ? `demo:${k}` : k)

/**
 * Code de l'« Accès test » (écran de connexion). Modifiable sur Vercel avec la variable VITE_DEMO_CODE.
 * Ce n'est pas une sécurité (il est dans l'app) : le mode test n'ouvre que des données d'exemple.
 */
export const DEMO_CODE = ((import.meta.env.VITE_DEMO_CODE as string | undefined) || 'TCK-TEST').trim().toUpperCase()
export const checkDemoCode = (code: string) => code.trim().toUpperCase() === DEMO_CODE

export function enterDemo() {
  try { localStorage.setItem(FLAG, '1') } catch { /* stockage bloqué */ }
  location.href = '/app'
}

export function exitDemo() {
  try { localStorage.removeItem(FLAG) } catch { /* stockage bloqué */ }
  location.href = '/app'
}
