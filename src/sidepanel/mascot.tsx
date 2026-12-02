export function Mascot({ className = 'h-16 w-16' }: { className?: string }) {
  return (
    <svg viewBox="0 0 80 80" className={className} aria-hidden="true">
      <ellipse cx="22" cy="62" rx="7" ry="4" fill="#5b3fd6" opacity="0.35" />
      <ellipse cx="58" cy="62" rx="7" ry="4" fill="#5b3fd6" opacity="0.35" />
      <path d="M30 28c-2-10-8-14-12-16" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M50 28c2-10 8-14 12-16" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" />
      <circle cx="17" cy="11" r="4" fill="#fff" />
      <circle cx="63" cy="11" r="4" fill="#fff" />
      <ellipse cx="40" cy="44" rx="24" ry="22" fill="#f7f2ff" />
      <ellipse cx="40" cy="46" rx="20" ry="17" fill="#efe7ff" />
      <ellipse cx="31" cy="44" rx="7" ry="8" fill="#fff" />
      <ellipse cx="49" cy="44" rx="7" ry="8" fill="#fff" />
      <circle cx="33" cy="46" r="3.2" fill="#2a2140" />
      <circle cx="51" cy="46" r="3.2" fill="#2a2140" />
      <circle cx="34.2" cy="44.6" r="1.2" fill="#fff" />
      <circle cx="52.2" cy="44.6" r="1.2" fill="#fff" />
      <path d="M34 55q6 6 12 0" stroke="#2a2140" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <ellipse cx="24" cy="52" rx="3.4" ry="2" fill="#ff8ab5" />
      <ellipse cx="56" cy="52" rx="3.4" ry="2" fill="#ff8ab5" />
      <path d="M16 42c-6 1-8 6-7 9" stroke="#d7ccff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d="M64 42c6 1 8 6 7 9" stroke="#d7ccff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    </svg>
  )
}
