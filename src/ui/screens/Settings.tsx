import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { store, useAppState } from '../../data/store'
import { passphraseProblems } from '../../security/crypto'
import { CONNECT_HOSTS } from '../../../security-headers.mjs'
import { COLOR_FAMILIES, COLOR_KEYS, OCCASION_KEYS, OCCASIONS, STYLES, type Style } from '../../core/types'
import { ChipSet, FilePick, Modal, toast, toggle } from '../components/Bits'
import { currentTheme, setTheme, THEMES, type Theme } from '../theme'
import { IconBack, IconDownload, IconLock, IconUpload } from '../components/Icons'

const THERMAL = ['I run hot', 'Slightly hot', 'Average', 'Slightly cold', 'I get cold easily']

export function Settings() {
  const s = useAppState()
  const nav = useNavigate()
  const p = s.prefs
  const [dialog, setDialog] = useState<'pass' | 'export' | 'import' | 'erase'>()
  const [theme, setThemeState] = useState<Theme>(currentTheme)
  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <header className="page-head">
        <div className="row">
          <button className="icon-btn" aria-label="Back" onClick={() => nav(-1)}><IconBack /></button>
          <h1 className="page-title">Settings</h1>
        </div>
        <button className="btn" onClick={() => store.lock()}><IconLock /> Lock now</button>
      </header>

      <section className="sheet tape blush" aria-label="Paper">
        <p className="hand" style={{ marginTop: 0 }}>Paper</p>
        <div className="themes" role="radiogroup" aria-label="Theme">
          {(Object.keys(THEMES) as Theme[]).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={theme === t} aria-pressed={theme === t} className="theme-card" onClick={() => { setTheme(t); setThemeState(t) }}>
              <div className="swatch-paper" style={{ background: THEMES[t].paper, backgroundImage: `radial-gradient(${THEMES[t].dots} 1px, transparent 1.2px)`, backgroundSize: '9px 9px' }}>
                <i style={{ background: THEMES[t].sheet }} /><b style={{ background: THEMES[t].pin }} />
              </div>
              <span>{THEMES[t].label}<small>{THEMES[t].note}</small></span>
            </button>
          ))}
        </div>
      </section>

      <h2 className="section-title">Your taste</h2>
      <section className="sheet tape">
        <div className="field"><span>Styles you like</span>
          <ChipSet options={Object.keys(STYLES) as Style[]} selected={p.styles} label={(x) => STYLES[x]} onToggle={(x) => store.updatePrefs({ styles: toggle(p.styles, x) })} /></div>
        <div className="field"><span>Colours you love</span>
          <ChipSet swatches options={COLOR_KEYS} selected={p.favoriteColors} label={(c) => COLOR_FAMILIES[c].label} onToggle={(c) => store.updatePrefs({ favoriteColors: toggle(p.favoriteColors, c), avoidColors: p.avoidColors.filter((x) => x !== c) })} /></div>
        <div className="field"><span>Colours to avoid</span>
          <ChipSet swatches options={COLOR_KEYS} selected={p.avoidColors} label={(c) => COLOR_FAMILIES[c].label} onToggle={(c) => store.updatePrefs({ avoidColors: toggle(p.avoidColors, c), favoriteColors: p.favoriteColors.filter((x) => x !== c) })} /></div>
        <div className="field"><span>Usual occasion</span>
          <ChipSet single options={OCCASION_KEYS} selected={[p.defaultOccasion]} label={(o) => OCCASIONS[o].label} onToggle={(o) => store.updatePrefs({ defaultOccasion: o })} /></div>
        <label className="field"><span>Temperature comfort: {THERMAL[p.thermalBias + 2]}</span>
          <input className="range" type="range" min={-2} max={2} value={p.thermalBias} onChange={(e) => store.updatePrefs({ thermalBias: Number(e.target.value) })} /></label>
        <div className="grid2" style={{ gap: 10 }}>
          <label className="field"><span>Units</span>
            <select className="select" value={p.unit} onChange={(e) => store.updatePrefs({ unit: e.target.value as 'C' | 'F' })}><option value="C">Celsius</option><option value="F">Fahrenheit</option></select></label>
          <label className="field"><span>Out of the house</span>
            <div className="row" style={{ gap: 6 }}>
              <select className="select" value={p.activeStartHour} onChange={(e) => store.updatePrefs({ activeStartHour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}</select>
              <span>to</span>
              <select className="select" value={p.activeEndHour} onChange={(e) => store.updatePrefs({ activeEndHour: Number(e.target.value) })}>{Array.from({ length: 24 }, (_, h) => h + 1).map((h) => <option key={h} value={h}>{String(h % 24).padStart(2, '0')}:00</option>)}</select>
            </div></label>
        </div>
        <label className="switch"><span><strong>Style ideas from the web</strong><br /><small className="muted">Reads public fashion feeds. Sends nothing about you.</small></span>
          <input type="checkbox" checked={p.trendsEnabled} onChange={(e) => store.updatePrefs({ trendsEnabled: e.target.checked })} /></label>
      </section>

      <h2 className="section-title">Style model</h2>
      <section className="sheet" aria-label="Style model">
        <ModelState />
      </section>

      <h2 className="section-title">Security</h2>
      <section className="sheet ruled tape blue">
        <label className="field"><span>Lock after I’m away for</span>
          <select className="select" value={p.autoLockMinutes} onChange={(e) => store.updatePrefs({ autoLockMinutes: Number(e.target.value) })}>
            {[1, 2, 5, 10, 15, 30].map((m) => <option key={m} value={m}>{m} {m === 1 ? 'minute' : 'minutes'}</option>)}
          </select>
          <small>It also locks a minute after you switch to another tab or app.</small></label>
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn" onClick={() => setDialog('pass')}>Change passphrase</button>
          <button className="btn" onClick={() => setDialog('export')}><IconDownload /> Back up</button>
          <button className="btn" onClick={() => setDialog('import')}><IconUpload /> Restore a backup</button>
        </div>
        <p className="muted" style={{ marginBottom: 0 }}>A backup is a single encrypted file. Use it to move your wardrobe to another phone or laptop: nothing is ever uploaded.</p>
      </section>

      <h2 className="section-title">Privacy</h2>
      <section className="sheet">
        <ul className="notes" style={{ marginTop: 0 }}>
          <li>Everything you add lives only in this browser, encrypted with your passphrase (AES-256-GCM). The website’s server never receives it.</li>
          <li>Anyone else who opens this site sees an empty, locked app. Without your passphrase the data on this device can’t be read.</li>
          <li>Photos are re-drawn on your device before saving, which removes location data and anything hidden inside the file.</li>
          <li>No accounts, analytics, ads, trackers or third-party scripts. The browser is told to block every connection except these: {CONNECT_HOSTS.join(', ')} and this site.</li>
          <li>Forgetting your passphrase means the data can’t be recovered. Keep a backup.</li>
        </ul>
        <p className="hand">Every connection this session</p>
        {s.netlog.length === 0 ? <p className="muted">None yet.</p> : (
          <table className="netlog">
            <thead><tr><th>Time</th><th>Site</th><th>Why</th><th>Result</th></tr></thead>
            <tbody>
              {[...s.netlog].reverse().slice(0, 50).map((e, i) => (
                <tr key={i}><td>{new Date(e.at * 1000).toLocaleTimeString()}</td><td>{e.host}</td><td>{e.purpose}</td><td>{e.status === 0 ? 'Failed' : e.status === -1 ? 'Blocked' : e.status}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <h2 className="section-title">Danger zone</h2>
      <section className="sheet">
        <p style={{ marginTop: 0 }}>Erase every item, photo, board, journal entry and setting from this device, including the passphrase. This can’t be undone.</p>
        <button className="btn danger" onClick={() => setDialog('erase')}>Erase all data</button>
      </section>

      {dialog === 'pass' && <ChangePass onClose={() => setDialog(undefined)} />}
      {dialog === 'export' && <ExportDialog onClose={() => setDialog(undefined)} />}
      {dialog === 'import' && <ImportDialog onClose={() => setDialog(undefined)} />}
      {dialog === 'erase' && <EraseDialog onClose={() => setDialog(undefined)} />}
    </div>
  )
}

function ChangePass({ onClose }: { onClose: () => void }) {
  const [cur, setCur] = useState(''); const [next, setNext] = useState(''); const [again, setAgain] = useState('')
  const [err, setErr] = useState<string>(); const [busy, setBusy] = useState(false)
  const problem = next ? passphraseProblems(next) : undefined
  return (
    <Modal title="Change passphrase" onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault(); if (problem || next !== again) return
        setBusy(true); setErr(undefined)
        try { await store.changePassphrase(cur, next); toast('Passphrase changed'); onClose() } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
      }}>
        <label className="field"><span>Current passphrase</span><input className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></label>
        <label className="field"><span>New passphrase</span><input className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />{problem && <small>{problem}</small>}</label>
        <label className="field"><span>New passphrase again</span><input className="input" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />{again && again !== next && <small>These don’t match.</small>}</label>
        {err && <p role="alert" style={{ color: 'var(--pin)' }}>{err}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !cur || !!problem || !next || next !== again}>{busy ? 'Changing…' : 'Change passphrase'}</button></div>
      </form>
    </Modal>
  )
}

function ExportDialog({ onClose }: { onClose: () => void }) {
  const [pass, setPass] = useState(''); const [busy, setBusy] = useState(false)
  const problem = pass ? passphraseProblems(pass) : undefined
  return (
    <Modal title="Back up your wardrobe" onClose={onClose}>
      <p>The backup file is encrypted with the passphrase you choose here. You’ll need it to restore.</p>
      <label className="field"><span>Backup passphrase</span><input className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} />{problem && <small>{problem}</small>}</label>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy || !pass || !!problem} onClick={async () => {
          setBusy(true)
          try {
            const blob = await store.exportBackup(pass)
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a'); a.href = url; a.download = `wardrobe-${new Date().toISOString().slice(0, 10)}.wardrobe`; a.click()
            setTimeout(() => URL.revokeObjectURL(url), 5000)
            toast('Backup downloaded'); onClose()
          } catch (e) { toast((e as Error).message) } finally { setBusy(false) }
        }}>{busy ? 'Encrypting…' : 'Download backup'}</button>
      </div>
    </Modal>
  )
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const [file, setFile] = useState<File>(); const [pass, setPass] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string>()
  return (
    <Modal title="Restore a backup" onClose={onClose}>
      <p>Items from the backup are added to what’s here. Every record and photo is checked before it’s accepted.</p>
      <div className="row"><FilePick onFiles={([f]) => setFile(f)}>{file ? 'Choose another file' : 'Choose .wardrobe file'}</FilePick>{file && <span className="muted">{file.name.slice(0, 40)}</span>}</div>
      <label className="field"><span>Backup passphrase</span><input className="input" type="password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
      {err && <p role="alert" style={{ color: 'var(--pin)' }}>{err}</p>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy || !file || !pass} onClick={async () => {
          if (!file) return
          setBusy(true); setErr(undefined)
          try { const r = await store.importBackup(file, pass); toast(`Restored ${r.items} pieces, ${r.boards} boards${r.skipped ? `, skipped ${r.skipped} invalid` : ''}`); onClose() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
        }}>{busy ? 'Checking…' : 'Restore'}</button>
      </div>
    </Modal>
  )
}

function EraseDialog({ onClose }: { onClose: () => void }) {
  const [typed, setTyped] = useState('')
  return (
    <Modal title="Erase all data?" onClose={onClose}>
      <p>Type <strong>erase</strong> to permanently delete everything on this device.</p>
      <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type erase to confirm" />
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Keep my data</button>
        <button className="btn danger solid" disabled={typed.trim().toLowerCase() !== 'erase'} onClick={() => store.eraseEverything()}>Erase everything</button>
      </div>
    </Modal>
  )
}

function ModelState() {
  const s = useAppState()
  const m = s.model
  return (
    <div>
      {m.state === 'absent' && <p style={{ marginTop: 0 }}>This site has no vision model, so photos are read by colour and shape only. Deploy with the model (see README) for better type, pattern and style detection.</p>}
      {m.state === 'loading' && (
        <>
          <p style={{ marginTop: 0 }}>Downloading the style model to this device, once: {Math.round(m.loaded / 1e6)} of {Math.round(m.total / 1e6)} MB.</p>
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={m.total} aria-valuenow={m.loaded}><span style={{ width: `${(100 * m.loaded) / m.total}%` }} /></div>
        </>
      )}
      {m.state === 'ready' && <p style={{ marginTop: 0 }} data-model={m.id}>The style model is on this device and runs offline ({m.threads} {m.threads === 1 ? 'thread' : 'threads'}). Photos never leave your phone.</p>}
      {m.state === 'failed' && <p style={{ marginTop: 0 }}>The style model couldn’t be loaded ({m.message}). Photos are read by colour and shape for now.</p>}
      {s.reanalysing && <p className="muted" style={{ marginBottom: 0 }}>Re-reading your photos with the latest analysis: {s.reanalysing.done} of {s.reanalysing.total}.</p>}
    </div>
  )
}
