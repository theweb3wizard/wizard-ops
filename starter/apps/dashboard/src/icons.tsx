import type { ReactNode } from 'react';

const glyphs: Record<string, ReactNode> = {
  home: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  assurance: (
    <>
      <path d="M12 3 21 7v5c0 5-5 8-9 10-4-2-9-5-9-10V7z" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
  approvals: (
    <>
      <rect x="5" y="5" width="14" height="16" rx="2" />
      <rect x="9" y="2" width="6" height="5" rx="1" />
      <path d="m9 14 2 2 4-5" />
    </>
  ),
  inbox: (
    <>
      <path d="M3 14 6 5h12l3 9v6H3z" />
      <path d="M3 14h6l1.5 2h3L15 14h6" />
    </>
  ),
  knowledge: (
    <>
      <path d="M3 5c4-1 7 0 9 2 2-2 5-3 9-2v14c-4-1-7 0-9 2-2-2-5-3-9-2zM12 7v14" />
    </>
  ),
  communities: (
    <>
      <circle cx="8" cy="8" r="3" />
      <path d="M2 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m6 9v-2a6 6 0 0 0-5-6" />
    </>
  ),
  reports: (
    <>
      <path d="M4 3v17h17M8 16v-5m5 5V7m5 9v-9" />
    </>
  ),
  usage: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v9h9M12 12l-6 6" />
    </>
  ),
  settings: (
    <>
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="8" cy="6" r="2" fill="currentColor" stroke="none" />
      <circle cx="16" cy="12" r="2" fill="currentColor" stroke="none" />
      <circle cx="10" cy="18" r="2" fill="currentColor" stroke="none" />
    </>
  ),
  team: (
    <>
      <circle cx="12" cy="7" r="4" />
      <path d="M4 21v-3a8 8 0 0 1 16 0v3" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9a3 3 0 1 1 4 3c-1 1-1 1-1 2" />
      <circle cx="12" cy="17" r=".7" fill="currentColor" />
    </>
  ),
  signout: (
    <>
      <path d="M11 4H4v16h7M10 12h11m-4-4 4 4-4 4" />
    </>
  ),
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  close: <path d="m5 5 14 14M19 5 5 19" />,
  ok: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
  warn: (
    <>
      <path d="M12 3 2 20h20z" />
      <path d="M12 9v4m0 3v1" />
    </>
  ),
  bad: (
    <>
      <path d="m8 3-5 5v8l5 5h8l5-5V8l-5-5zM12 8v5m0 3v1" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6m0-10v1" />
    </>
  ),
  muted: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h8" />
    </>
  ),
};

export function Icon({ name }: { name: string }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {glyphs[name]}
    </svg>
  );
}

export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 40 40" width="34" height="34" fill="none">
        <path d="M20 3 34 9v12c0 9-7 13-14 16C13 34 6 30 6 21V9z" stroke="currentColor" strokeWidth="1.7" />
        <path
          d="m10 13 5 14 5-9 5 9 5-14"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <path d="M20 8v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </span>
  );
}
