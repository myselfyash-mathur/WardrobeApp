import { HashRouter, NavLink, Route, Routes } from 'react-router-dom'
import { useAppState } from '../data/store'
import { IconBoard, IconCloud, IconHanger, IconJournal, IconToday } from './components/Icons'
import { ToastHost } from './components/Bits'
import { LockScreen } from './screens/Lock'
import { Onboarding } from './screens/Onboarding'
import { Today } from './screens/Today'
import { Closet } from './screens/Closet'
import { ItemEditor } from './screens/ItemEditor'
import { AddPieces } from './screens/AddPieces'
import { Boards, BoardDetail } from './screens/Boards'
import { Journal } from './screens/Journal'
import { WeatherPage } from './screens/Weather'
import { Ideas } from './screens/Ideas'
import { Settings } from './screens/Settings'

const TABS = [
  { to: '/', label: 'Today', icon: <IconToday /> },
  { to: '/closet', label: 'Wardrobe', icon: <IconHanger /> },
  { to: '/boards', label: 'Boards', icon: <IconBoard /> },
  { to: '/journal', label: 'Journal', icon: <IconJournal /> },
  { to: '/weather', label: 'Weather', icon: <IconCloud /> },
]

export function App() {
  const s = useAppState()
  if (s.phase === 'loading') return <div className="lock"><p className="hand">Opening your notebook…</p></div>
  if (s.phase !== 'unlocked') return <><LockScreen isNew={s.phase === 'new'} /><ToastHost /></>
  if (!s.prefs.onboarded) return <><Onboarding /><ToastHost /></>
  return (
    <HashRouter>
      <div className="shell">
        <nav className="tabs" aria-label="Sections">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.to === '/'} className="tab">{t.icon}<span>{t.label}</span></NavLink>
          ))}
        </nav>
        <main>
          <Routes>
            <Route path="/" element={<Today />} />
            <Route path="/closet" element={<Closet />} />
            <Route path="/item/new" element={<AddPieces />} />
            <Route path="/item/:id" element={<ItemEditor />} />
            <Route path="/boards" element={<Boards />} />
            <Route path="/boards/:id" element={<BoardDetail />} />
            <Route path="/journal" element={<Journal />} />
            <Route path="/weather" element={<WeatherPage />} />
            <Route path="/ideas" element={<Ideas />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Today />} />
          </Routes>
        </main>
      </div>
      <ToastHost />
    </HashRouter>
  )
}
