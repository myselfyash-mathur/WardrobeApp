import { useEffect, useRef, useState } from 'react'
import { store, useAppState } from '../../data/store'
import { geoLabel, searchCity, type GeoResult } from '../../data/weatherApi'
import { hourLabel, localEpochDay, localHour, weekdayShort } from '../../core/dates'
import { compass, describeCode, fmtTemp, localAlerts, rainWindowLabel, summarizeDay, uvLabel } from '../../core/weather'
import { Empty, Modal, toast } from '../components/Bits'
import { IconPin, IconRain, IconSearch, IconTrash } from '../components/Icons'

export function WeatherPage() {
  const s = useAppState()
  const [places, setPlaces] = useState(false)
  const f = s.forecast
  const unit = s.prefs.unit
  const now = Math.floor(Date.now() / 1000)

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Weather</h1>
          <p className="page-sub">{f?.locationName ?? 'No city yet'}{f && `, updated ${new Date(f.fetchedAt * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}</p>
        </div>
        <div className="row">
          <button className="btn small" onClick={() => setPlaces(true)}><IconPin /> Places</button>
          <button className="btn small" disabled={s.weather.kind === 'loading' || s.demo} onClick={() => store.refreshWeather(true)}>Refresh</button>
        </div>
      </header>
      {s.weather.kind === 'offline' && <div className="banner" role="status" style={{ marginBottom: 14 }}>{s.weather.message}</div>}

      {!f ? (
        <Empty title="Where are you?" body="Search for your city. Only the city name you type is sent to the weather service." action={<button className="btn primary" onClick={() => setPlaces(true)}>Choose a city</button>} />
      ) : (() => {
        const today = localEpochDay(now, f.offsetSec)
        const d = summarizeDay(f, today, 0, 24)
        const idx = Math.max(0, f.hourly.findIndex((h) => h.time + 3600 > now))
        const next = f.hourly.slice(idx, idx + 24)
        const alerts = localAlerts(f, today)
        return (
          <>
            <section className="sheet tape blue">
              <div className="forecast-card">
                <span className="big-temp">{fmtTemp(f.current.tempC, unit)}</span>
                <div>
                  <strong>{describeCode(f.current.code)}</strong>, feels like {fmtTemp(f.current.apparentC, unit)}
                  <div className="muted">Wind {Math.round(f.current.windKph)} km/h from the {compass(f.current.windDir)}, humidity {f.current.humidity}%{f.current.uv !== undefined && `, UV ${Math.round(f.current.uv)} (${uvLabel(f.current.uv).toLowerCase()})`}</div>
                </div>
              </div>
            </section>
            {alerts.map((a) => <div key={a.event} className="banner" style={{ marginTop: 12 }}><strong>{a.event}.</strong>&nbsp;{a.description}</div>)}

            <h2 className="section-title">Rain, next 24 hours</h2>
            <div className="sheet">
              <div className="rainbar" role="img" aria-label={`Rain chance by hour. ${d?.rainWindows.length ? 'Likely ' + d.rainWindows.map(rainWindowLabel).join(' and ') : 'No rain window today'}.`}>
                {next.map((h) => <span key={h.time} className={h.precipProb >= 40 ? 'wet' : ''} style={{ height: `${Math.max(3, h.precipProb)}%` }} />)}
              </div>
              <div className="spread muted" style={{ fontSize: '0.8rem' }}>{next.filter((_, i) => i % 6 === 0).map((h) => <span key={h.time}>{hourLabel(localHour(h.time, f.offsetSec))}</span>)}</div>
              <p style={{ marginBottom: 0 }}>{d?.rainWindows.length ? <><IconRain /> Likely {d.rainWindows.map((w) => `${rainWindowLabel(w)} (${w.maxProb}%)`).join(', ')}</> : 'No rain window above 40% today.'}</p>
            </div>

            <h2 className="section-title">Hour by hour</h2>
            <div className="hours">
              {next.map((h) => (
                <div key={h.time} className="hour sheet" aria-label={`${hourLabel(localHour(h.time, f.offsetSec))}, ${fmtTemp(h.tempC, unit)}, rain ${h.precipProb}%`}>
                  <div className="muted" style={{ fontSize: '0.8rem' }}>{hourLabel(localHour(h.time, f.offsetSec))}</div>
                  <div className="t">{fmtTemp(h.tempC, unit)}</div>
                  <div style={{ fontSize: '0.8rem', color: h.precipProb >= 40 ? 'var(--wet)' : 'var(--graphite)' }}>{h.precipProb}%</div>
                </div>
              ))}
            </div>

            <h2 className="section-title">Seven days</h2>
            <div className="sheet ruled">
              <table className="days">
                <tbody>
                  {f.daily.map((x) => (
                    <tr key={x.day}>
                      <td><strong>{x.day === today ? 'Today' : weekdayShort(x.day)}</strong></td>
                      <td>{describeCode(x.code)}</td>
                      <td style={{ color: x.precipProbMax >= 40 ? 'var(--wet)' : undefined }}>{x.precipProbMax}% rain</td>
                      <td style={{ textAlign: 'right' }}>{fmtTemp(x.minC, unit)} to {fmtTemp(x.maxC, unit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted" style={{ fontSize: '0.8rem' }}>Forecast by Open-Meteo (CC BY 4.0). Only your city’s position, rounded to about 1 km, is sent.</p>
          </>
        )
      })()}

      {places && (
        <Modal title="Places" onClose={() => setPlaces(false)}>
          {s.locations.map((l) => (
            <div key={l.id} className="spread" style={{ borderBottom: '1px solid var(--rule)', padding: '8px 0' }}>
              <button className="btn quiet" aria-pressed={l.isDefault} onClick={() => store.setDefaultLocation(l.id)}>{l.isDefault ? '● ' : '○ '}{l.name}</button>
              <button className="icon-btn" aria-label={`Remove ${l.name}`} onClick={() => store.removeLocation(l.id)}><IconTrash /></button>
            </div>
          ))}
          <CitySearch onPicked={() => setPlaces(false)} />
          <p className="muted" style={{ fontSize: '0.85rem' }}>Wardrobe never asks for your device location. Pick a city instead; it’s only used to look up the forecast.</p>
        </Modal>
      )}
    </div>
  )
}

export function CitySearch({ onPicked }: { onPicked?: () => void }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<GeoResult[]>([])
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    clearTimeout(timer.current)
    if (q.trim().length < 2) { setResults([]); return }
    timer.current = setTimeout(async () => {
      setState('busy')
      try { setResults(await searchCity(q)); setState('idle') } catch { setState('error') }
    }, 450)
    return () => clearTimeout(timer.current)
  }, [q])
  return (
    <div className="field">
      <span>Search a city</span>
      <div style={{ position: 'relative' }}>
        <span style={{ position: 'absolute', left: 12, top: 12, width: 20, color: 'var(--graphite)' }}><IconSearch /></span>
        <input className="input" style={{ paddingLeft: 40 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Jaipur" autoComplete="off" />
      </div>
      <small role="status">{state === 'busy' ? 'Searching…' : state === 'error' ? 'Couldn’t reach the city search. Check your connection.' : 'Only the text you type is sent to Open-Meteo’s city search.'}</small>
      {results.map((g) => (
        <button key={`${g.lat},${g.lon}`} className="btn quiet" style={{ justifyContent: 'flex-start' }}
          onClick={async () => { await store.addLocation(geoLabel(g), g.lat, g.lon); toast(`Weather for ${g.name}`); setQ(''); setResults([]); onPicked?.() }}>
          {geoLabel(g)}
        </button>
      ))}
    </div>
  )
}
