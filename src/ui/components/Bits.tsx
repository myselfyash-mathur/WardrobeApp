import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { store } from '../../data/store'
import { COLOR_FAMILIES, type ColorFamily } from '../../core/types'

/** Decrypts a stored photo into a memory-only blob: URL. */
export function Photo({ id, alt, className = '', ratio }: { id?: string; alt: string; className?: string; ratio?: 'square' | 'tall' }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    let live = true
    if (id) void store.imageUrl(id).then((u) => { if (live) setUrl(u) })
    return () => { live = false }
  }, [id])
  const cls = `photo ${ratio ?? ''} ${className}`
  return url ? <img src={url} alt={alt} className={cls} loading="lazy" decoding="async" /> : <div className={cls} role="img" aria-label={alt} style={{ minHeight: ratio ? undefined : 120 }} />
}

export function Chip({ on, onClick, children, swatch }: { on: boolean; onClick: () => void; children: ReactNode; swatch?: ColorFamily }) {
  return (
    <button type="button" className="chip" aria-pressed={on} onClick={onClick}>
      {swatch && <span className="swatch" style={{ background: COLOR_FAMILIES[swatch].swatch }} />}
      {children}
    </button>
  )
}

export function ChipSet<T extends string>({ options, selected, label, onToggle, swatches, scroll, single }: {
  options: readonly T[]; selected: readonly T[]; label: (t: T) => string; onToggle: (t: T) => void; swatches?: boolean; scroll?: boolean; single?: boolean
}) {
  return (
    <div className={`chips ${scroll ? 'scroll' : ''}`} role={single ? 'radiogroup' : 'group'}>
      {options.map((o) => <Chip key={o} on={selected.includes(o)} onClick={() => onToggle(o)} swatch={swatches ? (o as unknown as ColorFamily) : undefined}>{label(o)}</Chip>)}
    </div>
  )
}

export const toggle = <T,>(list: readonly T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const titleId = useId()
  // Parents pass a new onClose on every render; keep the latest in a ref so focus is only moved
  // once, when the dialog opens (otherwise each keystroke would steal focus from the input).
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const auto = ref.current?.querySelector<HTMLElement>('[autofocus], input, select, textarea')
    ;(auto ?? ref.current)?.focus()
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    addEventListener('keydown', key)
    return () => { removeEventListener('keydown', key); prev?.focus() }
  }, [])
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={ref}>
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </div>
  )
}

let toastSetter: ((m: string | undefined) => void) | undefined
export function toast(message: string) { toastSetter?.(message) }
export function ToastHost() {
  const [msg, setMsg] = useState<string>()
  useEffect(() => { toastSetter = setMsg; return () => { toastSetter = undefined } }, [])
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(undefined), 2600); return () => clearTimeout(t) }, [msg])
  return msg ? <div className="toast" role="status" aria-live="polite">{msg}</div> : null
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="empty sheet ruled tape blush">
      <p className="hand">{title}</p>
      <p className="muted">{body}</p>
      {action}
    </div>
  )
}

/** Hand-drawn circle with a percentage, like a teacher's mark. */
export function MatchMark({ value }: { value: number }) {
  return (
    <div className="match" aria-label={`${value}% match`}>
      <svg viewBox="0 0 62 62" aria-hidden="true"><path d="M31 5c15 0 26 10 26 25S46 57 31 57 5 46 5 31 15 8 33 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      <span>{value}%<small>match</small></span>
    </div>
  )
}

export function FilePick({ onFiles, multiple, capture, children, className = 'btn' }: { onFiles: (f: File[]) => void; multiple?: boolean; capture?: boolean; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <button type="button" className={className} onClick={() => ref.current?.click()}>{children}</button>
      <input ref={ref} type="file" hidden accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif" multiple={multiple}
        {...(capture ? { capture: 'environment' as const } : {})}
        onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) onFiles(f) }} />
    </>
  )
}
