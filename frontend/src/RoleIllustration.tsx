type Role = "school" | "teacher" | "student" | "parent";

const motifs = {
  school: <>
    <path d="M16 51 76 35l52 15v28L67 96 16 80Z" fill="var(--paper)"/>
    <path d="M16 51 76 35l52 15-61 18Z" fill="var(--mid)"/>
    <path d="M67 68 128 50v28L67 96Z" opacity=".38"/>
    <path d="m16 51 51 17 61-18" fill="none" stroke="currentColor" strokeWidth="4"/>
    {[0,1,2,3].map(i => <g key={i}>
      <path d={`M${21+i*8} ${60+i*2.6}l4 1.3v13l-4-1.3z`}/>
      <path d={`M${93+i*8} ${66-i*2.4}l4-1.2v13l-4 1.2z`}/>
    </g>)}
    <path d="M49 41h37v49l-19 6-18-6Z" fill="var(--paper)"/>
    <path d="M67 47 86 41v49l-19 6Z" fill="var(--mid)"/>
    <path d="M44 39 66 19 91 39 67 47Z"/>
    <path d="m44 39 22-20 1 28Z" fill="var(--mid)"/>
    <path d="M66 21V5" fill="none" stroke="currentColor" strokeWidth="2"/>
    <path d="M67 6q7-4 15 1v9q-8-5-15-1Z"/>
    <circle cx="58" cy="57" r="6"/><path d="M58 53v4l3 1" fill="none" stroke="white" strokeWidth="1.6"/>
    <path d="M53 91V79a5 5 0 0 1 10 0v15zm19-35 9-3v3l-9 3zm0 7 9-3v3l-9 3z"/>
  </>,
  teacher: <>
    <path d="M14 63 80 41l48 18v13L62 95 14 76Z"/>
    <path d="m16 64 46 17 64-21v9L62 91 16 74Z" fill="var(--paper)"/>
    <path d="m62 81 64-21v9L62 91Z" fill="var(--mid)"/>
    <path d="m14 62 66-22 48 18-66 24Z" fill="var(--mid)"/>
    <path d="M27 47 83 29l39 15v13L66 76 27 61Z"/>
    <path d="m31 50 35 13 53-17v8L66 72 31 59Z" fill="var(--paper)"/>
    <path d="m31 50 35 13v9L31 59Z" fill="var(--mid)"/>
    <path d="M27 48 83 29l40 15-57 20Z" fill="var(--mid)"/>
    <path d="m78 59 9-3v16l-5-2-4 5Z"/>
    <g transform="rotate(-39 83 32)">
      <path d="M43 25h67v14H43l-19-7Z" fill="var(--paper)"/>
      <path d="M43 25h57v14H43Z"/><path d="M43 25h57v6H43Z" fill="var(--mid)"/>
      <path d="M24 32 32 29v6Zm81-7h7q5 0 5 7t-5 7h-7Z"/>
    </g>
  </>,
  student: <>
    <path d="M35 48h74v27q-40 31-74 1Z" fill="var(--mid)"/>
    <path d="M35 48h74v18L72 82 35 65Z" opacity=".5"/>
    <path d="m8 43 64-29 63 29v6L72 78 8 49Z"/>
    <path d="m8 43 64-29 63 29-63 29Z" fill="var(--mid)"/>
    <path d="m8 43 64-29 63 29-63-16Z" fill="var(--paper)" opacity=".45"/>
    <path d="M72 43 23 52v22" fill="none" stroke="currentColor" strokeWidth="3"/>
    <ellipse cx="72" cy="43" rx="7" ry="4"/>
    <circle cx="23" cy="74" r="4"/><path d="m23 73-5 16h10Z"/>
  </>,
  parent: <>
    <path d="m29 51 27-29 62 20v36L73 95 29 78Z" fill="var(--paper)"/>
    <path d="m73 56 45-14v36L73 95Z" fill="var(--mid)"/>
    <path d="M18 51 48 18 91 6l37 33-50 18-30-30-23 27Z"/>
    <path d="M48 18 91 6l37 33-50 18Z" fill="var(--mid)"/>
    <path d="m91 29-9-8V8l9 4Z" fill="var(--paper)"/>
    <path d="m91 29 7-3V10l-7 2Z"/>
    <path d="m82 64 9-3v11l-9 3zm15-5 9-3v11l-9 3z"/>
    <path d="M51 75C21 53 43 40 51 56 60 43 79 61 51 75Z"/>
    <path d="m116 82 1-19" stroke="currentColor" strokeWidth="3"/>
    <ellipse cx="117" cy="61" rx="9" ry="14"/>
  </>,
};

export function RoleIllustration({ role }: { role: Role }) {
  return <svg className="role-illustration" viewBox="0 0 144 108" fill="currentColor" aria-hidden="true">
    <ellipse cx="78" cy="85" rx="57" ry="12" opacity=".12" />
    <path d="m23 19 2 6 6 2-6 2-2 6-2-6-6-2 6-2Zm101-7 1.5 4.5L130 18l-4.5 1.5L124 24l-1.5-4.5L118 18l4.5-1.5Z" opacity=".53"/>
    {motifs[role]}
  </svg>;
}
