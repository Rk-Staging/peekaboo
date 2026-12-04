type IconProps = { className?: string }

function base(className: string | undefined) {
  return className ?? 'h-5 w-5'
}

export function IconCamera({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M4.5 8.5h2.8l1.4-2h6.6l1.4 2H19.5v9.2a1.3 1.3 0 0 1-1.3 1.3H5.8a1.3 1.3 0 0 1-1.3-1.3V8.5Z" strokeLinejoin="round" />
      <circle cx="12" cy="13" r="3.1" />
    </svg>
  )
}

export function IconRecord({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="12" r="6" />
    </svg>
  )
}

export function IconPage({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M7 3.8h7.2L19 8.6V20.2H7V3.8Z" strokeLinejoin="round" />
      <path d="M14 3.8V8.8H19" strokeLinejoin="round" />
      <path d="M9.5 13h5M9.5 16.2h3.6" strokeLinecap="round" />
    </svg>
  )
}

export function IconPen({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M13.2 6.2 17.8 10.8 8.6 20H4v-4.6L13.2 6.2Z" strokeLinejoin="round" />
      <path d="M12 7.4 16.6 12" strokeLinecap="round" />
    </svg>
  )
}

export function IconArrow({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M6 18 18 6" strokeLinecap="round" />
      <path d="M10 6h8v8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconBox({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </svg>
  )
}

export function IconBlur({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="currentColor" aria-hidden="true">
      <circle cx="8" cy="9" r="1.3" />
      <circle cx="12" cy="8" r="1.6" />
      <circle cx="16" cy="10" r="1.2" />
      <circle cx="7.5" cy="13" r="1.5" />
      <circle cx="11.5" cy="13.5" r="1.8" />
      <circle cx="16" cy="14" r="1.4" />
      <circle cx="9" cy="17" r="1.2" />
      <circle cx="13.5" cy="17.2" r="1.5" />
    </svg>
  )
}

export function IconText({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M6 6h12M12 6v12" strokeLinecap="round" />
    </svg>
  )
}

export function IconGear({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2M12 18.3v2.2M4.8 6.6l1.6 1.6M17.6 15.8l1.6 1.6M3.5 12h2.2M18.3 12h2.2M4.8 17.4l1.6-1.6M17.6 8.2l1.6-1.6" strokeLinecap="round" />
    </svg>
  )
}

export function IconConsole({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="m7 9 2.4 2.2L7 13.5M12 14.5h5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconNetwork({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="6" cy="12" r="2.2" />
      <circle cx="18" cy="7" r="2.2" />
      <circle cx="18" cy="17" r="2.2" />
      <path d="M8 11.2 15.8 8.2M8 12.8l7.8 3" strokeLinecap="round" />
    </svg>
  )
}

export function IconBrowser({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M3.5 8.5h17" />
      <circle cx="6.5" cy="6.6" r="0.6" fill="currentColor" />
      <circle cx="9" cy="6.6" r="0.6" fill="currentColor" />
    </svg>
  )
}

export function IconChevron({ className, open }: IconProps & { open?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={`${base(className)} transition ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconRedact({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="currentColor" aria-hidden="true">
      <rect x="4" y="8" width="16" height="8" rx="2" />
    </svg>
  )
}

export function IconMarker({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M10.4 10.2 12.4 9v6.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconCrop({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M7 3v13a1 1 0 0 0 1 1h13M3 7h13a1 1 0 0 1 1 1v13" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconTextBox({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={base(className)} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <path d="M8 10h8M8 14h5" strokeLinecap="round" />
    </svg>
  )
}
