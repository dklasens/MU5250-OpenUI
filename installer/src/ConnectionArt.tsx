export function ConnectionArt({ usb }: { usb: boolean }) {
  return (
    <svg viewBox="0 0 300 106" className="connection-art" aria-hidden="true" fill="none">
      <defs>
        <linearGradient id="case" x2="0.9" y2="1">
          <stop stopColor="#405d86" /><stop offset="1" stopColor="#122038" />
        </linearGradient>
        <linearGradient id="glass" x2="1" y2="1">
          <stop stopColor="#4075ba"/><stop offset="1" stopColor="#13386b"/>
        </linearGradient>
      </defs>
      <g stroke="#558acf" opacity=".2">
        {[42, 64, 86, 108].map(r => <circle key={r} cx="241" cy="51" r={r}/>)}
      </g>
      <rect x="28" y="23" width="93" height="59" rx="6" fill="#31486c"/>
      <rect x="32" y="27" width="85" height="51" rx="3" fill="url(#glass)"/>
      <path d="M19 81H130L124 87H25Z" fill="#7794b8"/>
      <path d="M65 81H84L82 83H67Z" fill="#e5edfc"/>
      <g stroke="#d1eaff" strokeWidth="3" strokeLinecap="round">
        <path d="M62 49Q74 38 86 49 M67 55Q74 48 81 55 M74 61h.1"/>
      </g>
      <path d="M126 50H198" stroke="#508fdf" strokeWidth="2" strokeDasharray="3 5"/>
      <rect x="201" y="18" width="78" height="69" rx="14" fill="#6580a3"/>
      <rect x="201" y="16" width="78" height="68" rx="14" fill="url(#case)"/>
      <rect x="211" y="25" width="58" height="39" rx="6" fill="#091a34"/>
      <text x="218" y="51" fill="#eef7ff" fontSize="16" fontWeight="700">5G</text>
      <path d="M246 51v-4m4 4v-7m4 7V41m4 10V38" stroke="#64ddc8" strokeWidth="2"/>
      <rect x="234" y="72" width="12" height="3" rx="1.5" fill="#91b6e6"/>
      {usb && <g stroke="#3778cc" strokeWidth="3">
        <path d="M121 69h15q8 0 8 8v6q0 11 11 11h11q11 0 11-11v-6q0-8 8-8h15"/>
        <path d="M121 69h10m60 0h10" strokeWidth="7"/>
      </g>}
    </svg>
  )
}
