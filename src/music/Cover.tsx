const palettes = ['violet', 'citrus', 'rose', 'blue', 'sage', 'orange'];
export default function Cover({ seed, className = '', label }: { seed: string; className?: string; label?: string }) {
  const hash = [...seed].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  const demoIndex = ['demo-midnight','demo-orbit','demo-window','demo-tide','demo-dusk','demo-static'].indexOf(seed);
  const paletteIndex = demoIndex >= 0 ? demoIndex : hash % palettes.length;
  return <div className={`track-cover cover-${palettes[paletteIndex]} cover-form-${paletteIndex % 3} ${className}`} aria-hidden="true"><div className="cover-grain" /><div className="cover-shape one" /><div className="cover-shape two" /><div className="cover-shape three" /><span className="cover-label">{label || 'WORK IN PROGRESS'}</span></div>;
}
