export default function Waveform({ values, progress = 0, decorative = false }: { values: number[]; progress?: number; decorative?: boolean }) {
  return <div className={`waveform ${decorative ? 'waveform-decorative' : ''}`} aria-hidden="true">{values.map((value, index) => <i key={index} className={index / values.length < progress ? 'played' : ''} style={{ height: `${Math.max(5, Math.min(100, value * 100))}%` }} />)}</div>;
}
