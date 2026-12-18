import { useId } from 'react';

type VectorBackdropProps = {
  variant?: 'page' | 'hero' | 'recording';
  className?: string;
};

/** Original vector sound studies. Decorative only; each instance owns its SVG IDs. */
export default function VectorBackdrop({ variant = 'page', className = '' }: VectorBackdropProps) {
  const instance = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const dots = `${instance}-dots`;
  const grid = `${instance}-grid`;
  const clip = `${instance}-clip`;
  const viewBox = variant === 'page' ? '0 0 1600 1800' : variant === 'hero' ? '0 0 1200 560' : '0 0 800 500';

  return <svg
    className={`vector-backdrop vector-backdrop--${variant} ${className}`.trim()}
    viewBox={viewBox}
    preserveAspectRatio={variant === 'page' ? 'xMidYMin slice' : 'xMidYMid slice'}
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    focusable="false"
  >
    <defs>
      <pattern id={dots} width="16" height="16" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r=".9" fill="#b7bca9" />
      </pattern>
      <pattern id={grid} width="44" height="44" patternUnits="userSpaceOnUse">
        <path d="M22 18v8m-4-4h8" fill="none" stroke="#b4c5b0" strokeWidth=".7" />
      </pattern>
      <clipPath id={clip}>
        <path d="M755 55c154-80 373 4 409 151s-61 282-232 290-271-68-295-186 18-203 118-255Z" />
      </clipPath>
    </defs>

    {variant === 'hero' && <>
      <path d="M650-35c-75 146 54 201 155 170s184-16 184 68-135 107-137 214 186 162 383 95V-35Z" fill="#a99be8" opacity=".035" />
      <g fill="none" stroke="#c1a7f5" strokeWidth="1.2" opacity=".2">
        {Array.from({ length: 15 }, (_, i) => <path key={i} d="M684-98C543 98 742 205 873 148s238 17 182 146-233 98-198 240 224 146 394 87" transform={`translate(${i * 9} ${i * 6})`} />)}
      </g>
      <g clipPath={`url(#${clip})`} opacity=".11">
        <rect x="640" y="30" width="560" height="500" fill={`url(#${dots})`} />
      </g>
      <g fill="none" stroke="#9fe0ce" strokeWidth="1" opacity=".19">
        {Array.from({ length: 8 }, (_, i) => <path key={i} d="M-90 484c155-125 244 112 437 18s273-189 424-120 191 38 272-38" transform={`translate(0 ${i * 11})`} />)}
      </g>
      <g transform="translate(1060 110) rotate(-18)" fill="none" stroke="#eead98" strokeWidth="1.2" opacity=".25">
        {Array.from({ length: 14 }, (_, i) => <path key={i} d="M0-97C46-127 55-55 0 0c-55-55-46-127 0-97Z" transform={`rotate(${i * (360 / 14)})`} />)}
      </g>
      <g stroke="#d0f58b" fill="none" opacity=".25">
        <path d="M565 91v18m-9-9h18M1110 437v22m-11-11h22" strokeWidth="1.5" />
        <circle cx="597" cy="395" r="18" strokeDasharray="1 6" strokeLinecap="round" />
        <circle cx="597" cy="395" r="4" />
      </g>
      <path d="M532 312c22-12 41-10 47 6s-2 36-20 40-34-10-26-24 24-17 31-8" fill="none" stroke="#a6ded0" strokeWidth="2" opacity=".28" />
      <rect x="25" y="8" width="520" height="500" fill={`url(#${grid})`} opacity=".055" />
    </>}

    {variant === 'page' && <>
      <rect width="1600" height="1800" fill={`url(#${grid})`} opacity=".07" />
      <g fill="none" stroke="#bba2ef" strokeWidth="1" opacity=".12">
        {Array.from({ length: 19 }, (_, i) => <path key={i} d="M1710 85c-329 25-209 422-470 491s-522-97-621 168 53 392-171 537-425-37-587 184" transform={`translate(${i * 13} ${i * 10})`} />)}
      </g>
      <g fill="none" stroke="#a6ddcd" strokeWidth=".9" opacity=".1">
        {Array.from({ length: 13 }, (_, i) => <path key={i} d="M-140 322c182-60 119-284 355-206s157 240 97 375 26 287 172 327" transform={`translate(${i * 11} ${i * 8})`} />)}
      </g>
      <g transform="translate(1460 1170) rotate(-18)" stroke="#e9a48f" fill="none" opacity=".13">
        {Array.from({ length: 13 }, (_, i) => <ellipse key={i} rx={90 + i * 14} ry={165 + i * 9} />)}
      </g>
      <g opacity=".06" fill="#b9a0ed">
        <path d="M-72 927c91-96 207-75 234 21s-70 163-131 108-72-88-103-129Z" />
        <path d="M1508 310c41-85 133-86 176-9s-4 149-83 124-122-55-93-115Z" fill="#96d5c6" />
      </g>
      <rect x="45" y="930" width="210" height="380" fill={`url(#${dots})`} opacity=".09" transform="rotate(-14 150 1120)" />
      <rect x="1320" y="330" width="200" height="280" fill={`url(#${dots})`} opacity=".1" transform="rotate(17 1420 470)" />
      <g stroke="#d0f58b" strokeWidth="1.5" opacity=".2">
        <path d="M1450 720h20m-10-10v20M130 1470h16m-8-8v16" />
        <circle cx="1380" cy="1610" r="5" fill="none" />
      </g>
    </>}

    {variant === 'recording' && <>
      <rect width="800" height="500" fill={`url(#${grid})`} opacity=".12" />
      <g fill="none" stroke="#b5a0ee" strokeWidth="1.1" opacity=".2">
        {Array.from({ length: 16 }, (_, i) => <path key={i} d="M-100 430c187-6 167-317 365-217s174 146 263-39S793-20 910 83" transform={`translate(${i * 3} ${i * 9})`} />)}
      </g>
      <g fill="none" stroke="#94dcca" opacity=".22">
        {Array.from({ length: 9 }, (_, i) => <ellipse key={i} cx="710" cy="99" rx={55 + i * 12} ry={35 + i * 9} transform="rotate(-27 710 99)" />)}
      </g>
      <path d="M65 75h24m-12-12v24M728 393h18m-9-9v18" stroke="#ecaa96" strokeWidth="2" opacity=".6" />
    </>}
  </svg>;
}
