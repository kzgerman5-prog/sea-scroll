// Doodle-style icons. A pigeon carries a letter tied to its feet; a sea scroll is a rolled letter.

export const PIGEON_SVG = `
<svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true">
  <ellipse cx="30" cy="34" rx="16" ry="11" fill="#b8c4cf" stroke="#3b3128" stroke-width="2.5"/>
  <circle cx="44" cy="22" r="8" fill="#b8c4cf" stroke="#3b3128" stroke-width="2.5"/>
  <path d="M50 21 L58 23 L50 25 Z" fill="#e0a53a" stroke="#3b3128" stroke-width="2"/>
  <circle cx="46" cy="20" r="1.7" fill="#3b3128"/>
  <path d="M20 32 Q28 18 38 30 Z" fill="#8c99a8" stroke="#3b3128" stroke-width="2"/>
  <path d="M28 44 L28 50 M34 44 L34 50" stroke="#3b3128" stroke-width="2"/>
  <rect x="22" y="50" width="18" height="10" fill="#fffaf0" stroke="#3b3128" stroke-width="2" transform="rotate(-8 31 55)"/>
  <path d="M25 54 L35 53" stroke="#c0392b" stroke-width="1.5"/>
</svg>`;

export const SCROLL_SVG = `
<svg viewBox="0 0 64 64" width="44" height="44" aria-hidden="true">
  <rect x="16" y="18" width="32" height="28" rx="3" fill="#fffaf0" stroke="#3b3128" stroke-width="2.5"/>
  <ellipse cx="16" cy="32" rx="5" ry="14" fill="#f3e3b5" stroke="#3b3128" stroke-width="2.5"/>
  <ellipse cx="48" cy="32" rx="5" ry="14" fill="#f3e3b5" stroke="#3b3128" stroke-width="2.5"/>
  <path d="M24 28 H40 M24 34 H38 M24 40 H34" stroke="#3b3128" stroke-width="1.8" stroke-linecap="round"/>
</svg>`;

// Second pigeon frame with wings raised, swapped with PIGEON_SVG for a flap.
export const PIGEON_UP_SVG = PIGEON_SVG.replace(
  '<path d="M20 32 Q28 18 38 30 Z"',
  '<path d="M20 26 Q28 8 38 24 Z"',
);
