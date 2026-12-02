// Hand-drawn style logo: a sea scroll on the waves, a pigeon carrying a letter, and a sun.
export function Logo({ height = 56 }: { height?: number }) {
  return (
    <svg
      className="logo"
      width={height * 1.5}
      height={height}
      viewBox="0 0 120 80"
      role="img"
      aria-label="Sea Scroll logo"
    >
      {/* sun with rays */}
      <circle cx="98" cy="18" r="8" fill="#f2c46d" stroke="#3b3128" strokeWidth="2" />
      <path
        d="M98 4 v4 M98 28 v4 M84 18 h4 M108 18 h4 M88 8 l3 3 M108 8 l-3 3 M88 28 l3 -3"
        stroke="#3b3128"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* pigeon flying with a letter tied to its feet */}
      <g transform="translate(14 6) scale(0.5)">
        <path
          d="M38 22 Q24 6 14 18 Q26 20 34 30 Z"
          fill="#8c99a8"
          stroke="#3b3128"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <ellipse cx="30" cy="36" rx="18" ry="12" fill="#b8c4cf" stroke="#3b3128" strokeWidth="3" />
        <circle cx="48" cy="24" r="9" fill="#b8c4cf" stroke="#3b3128" strokeWidth="3" />
        <path d="M56 22 L68 25 L56 28 Z" fill="#e0a53a" stroke="#3b3128" strokeWidth="2.5" strokeLinejoin="round" />
        <circle cx="51" cy="22" r="2" fill="#3b3128" />
        <path d="M26 46 L26 56 M34 46 L34 56" stroke="#3b3128" strokeWidth="2.5" strokeLinecap="round" />
        <rect x="22" y="54" width="18" height="12" fill="#fffaf0" stroke="#3b3128" strokeWidth="2.5" transform="rotate(-8 31 60)" />
        <path d="M25 59 L36 58" stroke="#c0392b" strokeWidth="2" />
      </g>

      {/* the scroll */}
      <g transform="rotate(-4 60 44)">
        <rect x="30" y="34" width="60" height="26" rx="3" fill="#fffaf0" stroke="#3b3128" strokeWidth="3" />
        <ellipse cx="30" cy="47" rx="6" ry="13" fill="#f3e3b5" stroke="#3b3128" strokeWidth="3" />
        <ellipse cx="90" cy="47" rx="6" ry="13" fill="#f3e3b5" stroke="#3b3128" strokeWidth="3" />
        <path
          d="M40 42 H80 M40 48 H74 M40 54 H66"
          stroke="#3b3128"
          strokeWidth="2"
          strokeLinecap="round"
        />
        {/* wax seal */}
        <circle cx="80" cy="54" r="4" fill="#c0392b" stroke="#3b3128" strokeWidth="1.8" />
      </g>

      {/* sea */}
      <path d="M0 66 Q10 60 20 66 T40 66 T60 66 T80 66 T100 66 T120 66 V80 H0 Z" fill="#8fb8c9" />
      <path
        d="M4 70 q6 -5 12 0 t12 0 t12 0 t12 0 t12 0 t12 0 t12 0"
        fill="none"
        stroke="#3b3128"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M18 76 q6 -4 12 0 t12 0 t12 0 t12 0 t12 0"
        fill="none"
        stroke="#3b3128"
        strokeWidth="1.6"
        strokeLinecap="round"
        opacity="0.7"
      />
    </svg>
  );
}
