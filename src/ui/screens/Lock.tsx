import { type FormEvent, useState } from 'react'
import { store } from '../../data/store'
import { passphraseProblems } from '../../security/crypto'
import { LockedOutError } from '../../security/vault'

export function LockScreen({ isNew }: { isNew: boolean }) {
  const [pass, setPass] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(undefined)
    if (isNew) {
      const problem = passphraseProblems(pass)
      if (problem) return setError(problem)
      if (pass !== confirm) return setError('The two passphrases don’t match.')
    }
    setBusy(true)
    try {
      if (isNew) await store.create(pass)
      else await store.unlock(pass)
    } catch (err) {
      setError(err instanceof LockedOutError
        ? `Too many wrong tries. Wait until ${new Date(err.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
        : (err as Error).message)
    } finally {
      setBusy(false)
      setPass(''); setConfirm('')
    }
  }

  return (
    <div className="lock">
      <form className="sheet tape" onSubmit={submit}>
        <div className="tag" aria-hidden="true">yours</div>
        <h1>{isNew ? 'Start your wardrobe' : 'Welcome back'}</h1>
        <p className="muted">
          {isNew
            ? 'Choose a passphrase. It encrypts every photo and note on this device. Nobody, including the website, can read them without it.'
            : 'Enter your passphrase to unlock your wardrobe on this device.'}
        </p>
        <label className="field">
          <span>Passphrase</span>
          <input className="input" type="password" autoComplete={isNew ? 'new-password' : 'current-password'} value={pass}
            onChange={(e) => setPass(e.target.value)} required minLength={isNew ? 10 : 1} autoFocus aria-invalid={!!error} aria-describedby="pass-help" />
        </label>
        {isNew && (
          <label className="field">
            <span>Type it again</span>
            <input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </label>
        )}
        <p id="pass-help" className={error ? '' : 'muted'} role={error ? 'alert' : undefined} style={{ color: error ? 'var(--pin)' : undefined, fontSize: '0.9rem' }}>
          {error ?? (isNew ? 'There is no reset: if you forget it, your data can’t be recovered. A short sentence is easy to remember and hard to guess.' : ' ')}
        </p>
        <button className="btn primary" style={{ width: '100%' }} disabled={busy}>
          {busy ? (isNew ? 'Creating your vault…' : 'Unlocking…') : isNew ? 'Create my wardrobe' : 'Unlock'}
        </button>
        {import.meta.env.DEV && isNew && (
          <button type="button" className="btn quiet small" style={{ width: '100%', marginTop: 10 }} disabled={busy}
            onClick={async () => { setBusy(true); await store.create('demo passphrase 123'); await store.loadDemo(); setBusy(false) }}>
            Load demo wardrobe (development only)
          </button>
        )}
      </form>
    </div>
  )
}
