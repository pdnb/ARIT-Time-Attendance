import { useId } from 'react';

/** A clock with a check badge. The clock takes the text colour; the gap around the badge is cut out, so it sits on any background. */
export function Logo({ size = 28 }: { size?: number }) {
  const gap = useId();
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 32 32" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <mask id={gap} maskUnits="userSpaceOnUse" x="0" y="0" width="32" height="32">
        <path fill="#fff" d="M0 0h32v32H0z" />
        <circle cx="23.5" cy="23.5" r="9.5" fill="#000" />
      </mask>
      <g mask={`url(#${gap})`} stroke="currentColor" strokeWidth="2.6">
        <circle cx="14.5" cy="14.5" r="12" />
        <path d="M14.5 7.5v7h-5" />
      </g>
      <circle className="logo-badge" cx="23.5" cy="23.5" r="7.5" />
      <path d="m20.2 23.7 2.4 2.4 4.3-4.6" stroke="#fff" strokeWidth="2.2" />
    </svg>
  );
}
