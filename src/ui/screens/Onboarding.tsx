import { useState } from 'react'
import { store } from '../../data/store'
import { COLOR_FAMILIES, COLOR_KEYS, OCCASION_KEYS, OCCASIONS, STYLES, type Style, type Preferences } from '../../core/types'
import { ChipSet, toggle } from '../components/Bits'
import { CitySearch } from './Weather'

const STYLE_KEYS = Object.keys(STYLES) as Style[]

export function Onboarding() {
  const [step, setStep] = useState(0)
  const [d, setD] = useState<Preferences>(store.get().prefs)
  const edit = (p: Partial<Preferences>) => setD((x) => ({ ...x, ...p }))
  const finish = () => store.updatePrefs({ ...d, onboarded: true, defaultOccasion: d.usualOccasions[0] ?? 'CASUAL' })
  const steps = [
    <>
      <h1 className="page-title">Which styles feel like you?</h1>
      <p className="muted">Pick any. You can teach it more later with style boards.</p>
      <ChipSet options={STYLE_KEYS} selected={d.styles} label={(s) => STYLES[s]} onToggle={(s) => edit({ styles: toggle(d.styles, s) })} />
      <h2 className="section-title">Where do you usually go?</h2>
      <ChipSet options={OCCASION_KEYS} selected={d.usualOccasions} label={(o) => OCCASIONS[o].label} onToggle={(o) => edit({ usualOccasions: toggle(d.usualOccasions, o) })} />
    </>,
    <>
      <h1 className="page-title">Colours</h1>
      <h2 className="section-title">Ones you love</h2>
      <ChipSet options={COLOR_KEYS} selected={d.favoriteColors} swatches label={(c) => COLOR_FAMILIES[c].label} onToggle={(c) => edit({ favoriteColors: toggle(d.favoriteColors, c) })} />
      <h2 className="section-title">Ones to avoid</h2>
      <ChipSet options={COLOR_KEYS} selected={d.avoidColors} swatches label={(c) => COLOR_FAMILIES[c].label} onToggle={(c) => edit({ avoidColors: toggle(d.avoidColors, c) })} />
    </>,
    <>
      <h1 className="page-title">Your city</h1>
      <p className="muted">Used only to look up the weather, rounded to about 1 km. You can skip this and add it later.</p>
      <CitySearch onPicked={() => setStep(3)} />
    </>,
    <>
      <h1 className="page-title">Comfort</h1>
      <p className="hand">{['I run very hot', 'I run a bit hot', 'About average', 'I run a bit cold', 'I run very cold'][d.thermalBias + 2]}</p>
      <input className="range" type="range" min={-2} max={2} step={1} value={d.thermalBias} aria-label="How warm you usually feel" onChange={(e) => edit({ thermalBias: Number(e.target.value) })} />
      <label className="switch"><span>Show style ideas from fashion sites (opens a few public feeds; nothing about you is sent)</span><input type="checkbox" checked={d.trendsEnabled} onChange={(e) => edit({ trendsEnabled: e.target.checked })} /></label>
    </>,
  ]
  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="sheet tape" style={{ marginTop: 28 }}>
        <p className="muted" style={{ marginTop: 0 }}>Step {step + 1} of {steps.length}</p>
        {steps[step]}
        <div className="spread" style={{ marginTop: 24 }}>
          {step > 0 ? <button className="btn quiet" onClick={() => setStep(step - 1)}>Back</button> : <button className="btn quiet" onClick={finish}>Skip setup</button>}
          <button className="btn primary" onClick={() => (step === steps.length - 1 ? finish() : setStep(step + 1))}>{step === steps.length - 1 ? 'Open my wardrobe' : 'Next'}</button>
        </div>
      </div>
    </div>
  )
}
