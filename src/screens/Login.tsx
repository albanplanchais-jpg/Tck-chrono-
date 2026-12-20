import { checkDemoCode, enterDemo } from '../demo'
import { useState } from 'preact/hooks'
import { frError } from '../cloud/supabase'
import { resetPassword, signIn, signUp } from '../cloud/auth'

/** Connexion / inscription du coach (obligatoire pour créer une séance). */
export function Login() {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [name, setName] = useState('')
  const [role, setRole] = useState<'coach' | 'athlete'>('coach')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  const submit = async (e: Event) => {
    e.preventDefault()
    setError('')
    setInfo('')
    setBusy(true)
    try {
      if (mode === 'in') await signIn(email, password)
      else {
        const active = await signUp(email, password, name, role)
        if (!active) {
          setInfo(`Compte créé. Un e-mail de confirmation a été envoyé à ${email.trim()} : clique sur le lien, puis reviens ici pour te connecter.`)
          setMode('in')
        }
      }
    } catch (err) {
      setError(frError(err))
    } finally {
      setBusy(false)
    }
  }

  const forgot = async () => {
    setError('')
    if (!email.trim()) return setError("Entre ton e-mail d'abord.")
    try {
      await resetPassword(email)
      setInfo('E-mail de réinitialisation envoyé.')
    } catch (err) {
      setError(frError(err))
    }
  }

  return (
    <div class="screen login">
      <div class="scroll px">
        <header class="login-head">
          <img src="/logo.png" alt="Torcy Canoë-Kayak" width={120} height={120} />
          <span class="label">TCK Chrono</span>
          <h1>{mode === 'in' ? 'Connexion' : 'Créer un compte'}</h1>
          <p class="muted">Coach : crée et chronomètre tes séances. Athlète : retrouve tous tes résultats.</p>
        </header>

        <form class="login-form" onSubmit={submit}>
          {mode === 'up' && (
            <div class="segment n2 role-pick" role="group" aria-label="Je suis">
              <button type="button" class={role === 'coach' ? 'on' : ''} aria-pressed={role === 'coach'} onClick={() => setRole('coach')}>Coach</button>
              <button type="button" class={role === 'athlete' ? 'on' : ''} aria-pressed={role === 'athlete'} onClick={() => setRole('athlete')}>Athlète</button>
            </div>
          )}
          {mode === 'up' && (
            <label>
              <span class="label">Prénom et nom</span>
              <input value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} autocomplete="name" required />
            </label>
          )}
          <label>
            <span class="label">E-mail</span>
            <input type="email" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} autocomplete="email" inputMode="email" required />
          </label>
          <label>
            <span class="label">Mot de passe</span>
            <input
              type="password"
              value={password}
              onInput={(e) => setPassword((e.target as HTMLInputElement).value)}
              autocomplete={mode === 'in' ? 'current-password' : 'new-password'}
              minLength={6}
              required
            />
          </label>
          {error && <p class="form-msg err" role="alert">{error}</p>}
          {info && <p class="form-msg" role="status">{info}</p>}
          <button class="btn primary" type="submit" disabled={busy}>
            {busy ? '…' : mode === 'in' ? 'Se connecter' : 'Créer mon compte'}
          </button>
        </form>

        <div class="login-alt">
          <button class="link" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setError(''); setInfo('') }}>
            {mode === 'in' ? 'Pas de compte ? Créer un compte' : "J'ai déjà un compte"}
          </button>
          {mode === 'in' && <button class="link" onClick={forgot}>Mot de passe oublié</button>}
        </div>

        <FollowRace />
        <TestAccess />
      </div>
    </div>
  )
}

/** « Accès test » : avec le code, ouvre le mode test (sans compte, données d'exemple sur ce téléphone). */
function TestAccess() {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [bad, setBad] = useState(false)
  if (!open) return <button class="link dim test-access" onClick={() => setOpen(true)}>Accès test</button>
  return (
    <form
      class="login-form test-form"
      onSubmit={(e) => { e.preventDefault(); if (checkDemoCode(code)) enterDemo(); else setBad(true) }}
    >
      <label>
        <span class="label">Code d'accès test</span>
        <input value={code} onInput={(e) => { setCode((e.target as HTMLInputElement).value); setBad(false) }} autocapitalize="characters" autocomplete="off" autoFocus />
      </label>
      {bad && <p class="form-msg err" role="alert">Code incorrect.</p>}
      <p class="muted test-note">Mode test : l'app fonctionne sans compte, avec des athlètes, parcours et séances d'exemple. Tes vraies données ne sont pas touchées.</p>
      <button class="btn outline" type="submit" disabled={!code.trim()}>Entrer en mode test</button>
    </form>
  )
}

/** Spectateur : suivre une course avec son code (lecture seule, sans compte). */
function FollowRace() {
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const ok = /^[A-Za-z0-9]{6}$/.test(code.trim())
  if (!open) return <button class="link test-access follow-access" onClick={() => setOpen(true)}>Suivre une course (spectateur)</button>
  return (
    <form class="login-form test-form follow-form" onSubmit={(e) => { e.preventDefault(); if (ok) location.href = `/v/${code.trim().toUpperCase()}` }}>
      <label>
        <span class="label">Code de la course</span>
        <input class="mono" value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} placeholder="ABC123" maxLength={6} autocapitalize="characters" autocomplete="off" autoFocus />
      </label>
      <button class="btn outline" type="submit" disabled={!ok}>Suivre en direct</button>
    </form>
  )
}

