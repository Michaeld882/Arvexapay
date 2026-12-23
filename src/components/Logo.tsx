import { useId } from 'react'
import { cx } from '@/components/ui'

/**
 * The ArvexaPay mark: a mint hexagon holding an "A", circled by an orbit ring, on a dark tile.
 * The tile is dark in both themes so the mint reads on light and dark backgrounds alike.
 */
export function LogoMark({ size = 36, className }: { size?: number; className?: string }) {
  const id = useId()
  const mint = `${id}-mint`
  const tile = `${id}-tile`
  return (
    <svg
      role="img"
      aria-label="Arvexa"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={cx('shrink-0', className)}
    >
      <defs>
        <linearGradient id={mint} x1="8" y1="8" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#6bf5c8" />
          <stop offset="1" stopColor="#1fc78e" />
        </linearGradient>
        <linearGradient id={tile} x1="24" y1="0" x2="24" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#0d1a16" />
          <stop offset="1" stopColor="#060c0a" />
        </linearGradient>
      </defs>
      <rect x=".5" y=".5" width="47" height="47" rx="12" fill={`url(#${tile})`} stroke="#16302a" />
      <g transform="rotate(-24 24 25)">
        <path d="M6.5 25a17.5 6.5 0 0 1 35 0" fill="none" stroke={`url(#${mint})`} strokeWidth="2.4" strokeLinecap="round" />
      </g>
      <path d="M24 9.5l12.6 7.25v14.5L24 38.5 11.4 31.25v-14.5z" fill="none" stroke={`url(#${mint})`} strokeWidth="2.8" strokeLinejoin="round" />
      <path
        d="M17 31.5 24 17l7 14.5M20.6 26.5h6.8"
        fill="none"
        stroke={`url(#${mint})`}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g transform="rotate(-24 24 25)">
        <path d="M6.5 25a17.5 6.5 0 0 0 35 0" fill="none" stroke={`url(#${mint})`} strokeWidth="2.4" strokeLinecap="round" />
      </g>
    </svg>
  )
}

interface LogoProps {
  size?: number
  /** Tailwind classes for the wordmark, so callers can hide it on narrow screens. */
  wordmarkClassName?: string
  className?: string
}

export function Logo({ size = 36, wordmarkClassName, className }: LogoProps) {
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <LogoMark size={size} />
      <span aria-hidden className={cx('display text-lg font-semibold tracking-[-0.02em] text-ink', wordmarkClassName)}>
        Arvexa<span className="text-accent">Pay</span>
      </span>
    </span>
  )
}
