import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cx } from '@/components/ui'

/** Small building blocks shared by every game screen. */

export function ArcMark({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId()
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="Arc" className={cx('shrink-0', className)}>
      <defs>
        <linearGradient id={id} x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2cf5a6" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <path d="M8 34 A18 18 0 1 1 40 34" fill="none" stroke={`url(#${id})`} strokeWidth="6" strokeLinecap="round" />
      <circle cx="24" cy="31" r="4.2" fill="#fff" />
    </svg>
  )
}

export function BuiltOnArc({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/80', className)}>
      <ArcMark size={16} />
      Built on Arc
    </span>
  )
}

export const panel = 'rounded-3xl border border-white/15 bg-[#071218]/70 backdrop-blur-md shadow-[0_20px_60px_-20px_rgba(0,0,0,0.8)]'

type Variant = 'primary' | 'ghost' | 'danger'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-gradient-to-r from-[#2cf5a6] to-[#22d3ee] text-[#04221a] shadow-[0_8px_30px_-8px_#2cf5a6]',
  ghost: 'border border-white/20 bg-white/10 text-white hover:bg-white/15',
  danger: 'border border-red-400/40 bg-red-500/15 text-red-100 hover:bg-red-500/25',
}

export function GameButton({ variant = 'ghost', className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; children: ReactNode }) {
  return (
    <button type="button" {...rest} className={cx('display inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl px-5 text-base font-bold tracking-wide transition active:scale-[0.97] disabled:opacity-45 disabled:active:scale-100', VARIANTS[variant], className)}>
      {children}
    </button>
  )
}

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<{ id: T; label: string }>; onChange: (next: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-2xl border border-white/15 bg-black/30 p-1">
      {options.map((option) => (
        <button key={option.id} type="button" role="radio" aria-checked={value === option.id} onClick={() => onChange(option.id)} className={cx('min-h-10 flex-1 rounded-xl px-3 text-sm font-semibold transition', value === option.id ? 'bg-[#2cf5a6] text-[#04221a]' : 'text-white/75 hover:bg-white/10')}>
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className={cx('relative h-8 w-14 shrink-0 rounded-full transition', checked ? 'bg-[#2cf5a6]' : 'bg-white/20')}>
      <span className={cx('absolute top-1 size-6 rounded-full bg-white shadow transition-all', checked ? 'left-7' : 'left-1')} />
    </button>
  )
}

export const formatTime = (seconds: number): string => {
  const safe = Math.max(0, seconds)
  const minutes = Math.floor(safe / 60)
  const rest = safe - minutes * 60
  return `${minutes}:${rest.toFixed(1).padStart(4, '0')}`
}
export const kmh = (metersPerSecond: number): number => Math.round(metersPerSecond * 3.6)
export const km = (meters: number): string => (meters / 1000).toFixed(2)
