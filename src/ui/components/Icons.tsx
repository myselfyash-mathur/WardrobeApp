// Small hand-drawn-ish line icons (inline SVG, no icon font or CDN).
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' } as const
type Props = { title?: string }
const Svg = ({ title, children }: Props & { children: React.ReactNode }) => (
  <svg className="ico" viewBox="0 0 24 24" aria-hidden={title ? undefined : true} role={title ? 'img' : undefined} {...P}>{title && <title>{title}</title>}{children}</svg>
)

export const IconToday = (p: Props) => <Svg {...p}><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /><path d="M9 14.5l2 2 4-4" /></Svg>
export const IconHanger = (p: Props) => <Svg {...p}><path d="M12 7.5a2 2 0 1 1 2-2c0 1.2-2 1.6-2 3v.5L3.5 15.4a1 1 0 0 0 .6 1.8h15.8a1 1 0 0 0 .6-1.8L12 9" /></Svg>
export const IconBoard = (p: Props) => <Svg {...p}><rect x="3.5" y="4" width="7.5" height="9" rx="1" transform="rotate(-4 7 8.5)" /><rect x="13" y="5" width="7.5" height="6" rx="1" transform="rotate(3 16.7 8)" /><rect x="11" y="13" width="9" height="7" rx="1" transform="rotate(-2 15.5 16.5)" /><path d="M5 17h4" /></Svg>
export const IconJournal = (p: Props) => <Svg {...p}><path d="M6 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14.5H7a2 2 0 0 1-2-2V4.5a1 1 0 0 1 1-1Z" /><path d="M5 17.5a2 2 0 0 1 2-2h11.5M9 8h6M9 11h4" /></Svg>
export const IconCloud = (p: Props) => <Svg {...p}><path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7Z" /></Svg>
export const IconRain = (p: Props) => <Svg {...p}><path d="M7 14h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 7a3.5 3.5 0 0 0 1 7Z" /><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3" /></Svg>
export const IconSun = (p: Props) => <Svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></Svg>
export const IconSettings = (p: Props) => <Svg {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></Svg>
export const IconPlus = (p: Props) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>
export const IconCamera = (p: Props) => <Svg {...p}><path d="M4 8h3l1.5-2.5h7L17 8h3v11H4Z" /><circle cx="12" cy="13" r="3.5" /></Svg>
export const IconHeart = ({ filled, ...p }: Props & { filled?: boolean }) => <Svg {...p}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z" fill={filled ? 'currentColor' : 'none'} /></Svg>
export const IconUp = (p: Props) => <Svg {...p}><path d="M7 11v8H4v-8ZM7 11l4-7c1.5 0 2.3 1 2 2.5L12.5 10H18a2 2 0 0 1 2 2.3l-1 5A2.5 2.5 0 0 1 16.5 19H7" /></Svg>
export const IconDown = (p: Props) => <Svg {...p}><path d="M17 13V5h3v8ZM17 13l-4 7c-1.5 0-2.3-1-2-2.5L11.5 14H6a2 2 0 0 1-2-2.3l1-5A2.5 2.5 0 0 1 7.5 5H17" /></Svg>
export const IconCheck = (p: Props) => <Svg {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>
export const IconShuffle = (p: Props) => <Svg {...p}><path d="M4 7h3.5c4 0 5 10 9 10H20M17 14l3 3-3 3M4 17h3.5c1.3 0 2.2-1 3-2.5M13.5 9.5C14.3 8 15.2 7 16.5 7H20M17 4l3 3-3 3" /></Svg>
export const IconMore = (p: Props) => <Svg {...p}><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></Svg>
export const IconBack = (p: Props) => <Svg {...p}><path d="M15 5l-7 7 7 7" /></Svg>
export const IconTrash = (p: Props) => <Svg {...p}><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" /></Svg>
export const IconLock = (p: Props) => <Svg {...p}><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></Svg>
export const IconUmbrella = (p: Props) => <Svg {...p}><path d="M3 12a9 9 0 0 1 18 0ZM12 12v6.5a2 2 0 0 1-4 0" /><path d="M12 3v0" /></Svg>
export const IconSwap = (p: Props) => <Svg {...p}><path d="M4 8h14l-3-3M20 16H6l3 3" /></Svg>
export const IconSpark = (p: Props) => <Svg {...p}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z" /><path d="M18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7Z" /></Svg>
export const IconSearch = (p: Props) => <Svg {...p}><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></Svg>
export const IconPin = (p: Props) => <Svg {...p}><path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11Z" /><circle cx="12" cy="10" r="2.3" /></Svg>
export const IconDownload = (p: Props) => <Svg {...p}><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" /></Svg>
export const IconUpload = (p: Props) => <Svg {...p}><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14" /></Svg>
export const IconExternal = (p: Props) => <Svg {...p}><path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5" /></Svg>
export const IconIdeas = (p: Props) => <Svg {...p}><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.3 1 2.1h5c0-.8.4-1.6 1-2.1A6 6 0 0 0 12 3Z" /></Svg>
