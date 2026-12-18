import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioLines, Check, Download, Headphones, Mic, RotateCcw, Square, Volume2, X } from 'lucide-react';
import { formatTime, MAX_AUDIO_SECONDS } from './audio';
import { markLiveTake } from './live-take';
import AudioInputPicker from './AudioInputPicker';
import { DEFAULT_INPUT, INPUT_LOST } from './audio-input';
import LayerPlayer from './LayerPlayer';
import VectorBackdrop from './VectorBackdrop';
import { createRecordingSession, type RecordingSession, type RecordingSnapshot } from './recording';
import { browserRecordingPlatform, recordingError, recordingUnavailable } from './recording-browser';

type AudioRecorderProps = {
  referenceUrl?: string;
  referenceTitle?: string;
  referenceBpm?: number | null;
  onRecorded: (file: File) => void;
  onCancel?: () => void;
};
const INITIAL: RecordingSnapshot = { phase: 'idle', countdown: 3, elapsed: 0, level: 0 };

export default function AudioRecorder({ referenceUrl, referenceTitle, referenceBpm, onRecorded, onCancel }: AudioRecorderProps) {
  const [selection, setSelection] = useState(DEFAULT_INPUT);
  const [finding, setFinding] = useState(false);
  const [missing, setMissing] = useState(false);
  const [activeInput, setActiveInput] = useState('');
  const [snapshot, setSnapshot] = useState<RecordingSnapshot>(INITIAL);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [preview, setPreview] = useState('');
  const [previewMode, setPreviewMode] = useState<'mix' | 'solo'>(referenceUrl ? 'mix' : 'solo');
  const [referenceVolume, setReferenceVolume] = useState(0.7);
  const [recordedFile, setRecordedFile] = useState<File | null>(null);
  const session = useRef<RecordingSession | null>(null);
  const previewUrl = useRef('');
  const previewAudio = useRef<HTMLAudioElement | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const attempt = useRef(0);
  const { phase: status, elapsed, countdown, level } = snapshot;
  const unavailable = recordingUnavailable();
  const monitoring = status === 'countdown' || status === 'recording';

  const handleMissing = useCallback((value: boolean) => {
    setMissing(value);
    if (value) session.current?.interrupt(INPUT_LOST);
  }, []);

  function release() {
    attempt.current++;
    session.current?.dispose(); session.current = null;
    previewAudio.current?.pause();
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = '';
  }
  useEffect(() => {
    const visibility = () => {
      if (document.hidden) {
        previewAudio.current?.pause();
        session.current?.interrupt('Switching apps or locking the screen stopped recording. Check your take before continuing.');
      }
    };
    document.addEventListener('visibilitychange', visibility);
    return () => { document.removeEventListener('visibilitychange', visibility); release(); };
    // Resources are kept in refs so cleanup also covers permission and decode waits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { session.current?.setReferenceVolume(referenceVolume); }, [referenceVolume]);
  useEffect(() => {
    if (status === 'countdown') stage.current?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [status]);

  function reset() {
    release(); setSnapshot(INITIAL); setActiveInput(''); setPreview(''); setRecordedFile(null); setError(''); setNotice('');
    setPreviewMode(referenceUrl ? 'mix' : 'solo');
  }
  function start() {
    if (unavailable || finding || missing || status !== 'idle') return;
    reset();
    const token = attempt.current;
    const next = createRecordingSession(browserRecordingPlatform(referenceUrl, selection, description => {
      if (token === attempt.current) setActiveInput(description);
    }), {
      state: value => { if (token === attempt.current) setSnapshot(value); },
      error: value => { if (token === attempt.current) setError(recordingError(value)); },
      notice: value => { if (token === attempt.current) setNotice(value); },
      complete: blob => {
        if (token !== attempt.current) return;
        const extension = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
        const file = markLiveTake(new File([blob], `aftertake-take-${Date.now()}.${extension}`, { type: blob.type }));
        const url = URL.createObjectURL(blob); previewUrl.current = url;
        setRecordedFile(file); setPreview(url);
      },
    });
    session.current = next;
    next.setReferenceVolume(referenceVolume);
    void next.start();
  }
  function changePreview(mode: 'mix' | 'solo') {
    previewAudio.current?.pause(); setPreviewMode(mode);
  }
  const statusText = status === 'preparing' ? 'Connecting your input…'
    : status === 'countdown' ? 'Get ready. Recording starts after the count-in.'
    : status === 'recording' ? 'REC · Recording your input only'
    : status === 'processing' ? 'Finishing your take…'
    : status === 'ready' ? 'Take ready. Listen before sharing.'
    : 'Ready for your take';

  return <section className={`audio-recorder audio-recorder--${status}`} aria-label="Recording studio">
    <VectorBackdrop variant="recording" />
    <div className="audio-recorder__studio-header"><span className="audio-recorder__studio-icon"><AudioLines size={24} /></span><div><span className="audio-recorder__eyebrow">LIVE TAKE · STUDIO</span><h3 className="audio-recorder__title">{referenceUrl ? 'Record over the idea' : 'Record a new idea'}</h3></div></div>
    {referenceUrl && <div className="audio-recorder__reference"><Headphones size={20} /><div className="audio-recorder__reference-meta"><strong>{referenceTitle || 'Original idea'}</strong><span>{referenceBpm ? `${referenceBpm} BPM · ` : ''}Starts with your take after the count-in.</span></div><span className="audio-recorder__stem-badge">ORIGINAL</span></div>}
    <p className="audio-recorder__headphone-note"><Headphones size={16} />{referenceUrl ? 'Wear headphones. You’ll hear the original while recording only the selected input.' : 'Record your voice or instrument with a microphone or audio interface.'}</p>
    {unavailable ? <div className="audio-recorder__notice" role="status"><strong>Live recording unavailable</strong><p>{unavailable}</p></div> : <>
      <AudioInputPicker selection={selection} locked={status !== 'idle'} busy={finding} onBusy={setFinding}
        onError={setError} onMissing={handleMissing} onChange={value => { setError(''); setSelection(value); }} />
      {status !== 'idle' && activeInput && <p className="audio-recorder__active-input">{activeInput}</p>}
      <div className="audio-recorder__stage" ref={stage}>
        <div className="audio-recorder__stage-label" role="status" aria-live="polite">{statusText}</div>
        {status === 'countdown' ? <div className="audio-recorder__countdown" aria-live="assertive" aria-label={`Recording starts in ${countdown}`}>{countdown}</div> : <div className="audio-recorder__timer"><span className={status === 'recording' ? 'is-recording' : ''} aria-hidden="true" />{formatTime(elapsed)}<small> / {formatTime(MAX_AUDIO_SECONDS)}</small></div>}
        <div className="audio-recorder__level-meter" role="meter" aria-label="Input level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
          {Array.from({ length: 16 }, (_, index) => <i key={index} className={`audio-recorder__level-bar ${monitoring && index / 16 < level ? 'is-active' : ''}`} style={{ height: `${22 + Math.sin((index + 1) * 0.7) ** 2 * 70}%` }} />)}
        </div>
        <span className="audio-recorder__level-caption">{monitoring ? level > 0.88 ? 'Level high · turn down input gain' : level > 0.12 ? 'Signal detected' : 'Input active · play a few notes' : 'Input level appears during recording'}</span>
        <progress className="audio-recorder__progress" max={MAX_AUDIO_SECONDS} value={elapsed} aria-label="Take duration" />
      </div>
      {referenceUrl && status !== 'ready' && <label className="audio-recorder__monitor"><span><Volume2 size={17} />Original in headphones</span><input className="audio-recorder__volume" aria-label="Original volume during recording" type="range" min="0" max="1" step="0.01" value={referenceVolume} onChange={event => setReferenceVolume(Number(event.target.value))} /><output>{Math.round(referenceVolume * 100)}%</output></label>}
      <p className="audio-recorder__latency-note">{referenceUrl ? 'Use wired headphones to reduce latency. Check the timing before sharing.' : 'Keep the app visible and your screen unlocked while recording.'}</p>
    </>}
    {error && <p className="audio-recorder__error" role="alert">{error}</p>}
    {notice && <p className="audio-recorder__notice" role="status">{notice}</p>}
    {status === 'ready' && preview && <div className="audio-recorder__preview">
      {referenceUrl && <div className="audio-recorder__preview-tabs" aria-label="Playback mode"><button type="button" aria-pressed={previewMode === 'mix'} className={previewMode === 'mix' ? 'is-active' : ''} onClick={() => changePreview('mix')}><Headphones size={16} />With original</button><button type="button" aria-pressed={previewMode === 'solo'} className={previewMode === 'solo' ? 'is-active' : ''} onClick={() => changePreview('solo')}><Mic size={16} />Solo take</button></div>}
      {previewMode === 'mix' && referenceUrl ? <LayerPlayer key={preview} baseUrl={referenceUrl} layerUrl={preview} /> : <audio ref={previewAudio} controls src={preview} preload="metadata" aria-label="Play your take" />}
      <p className="audio-recorder__preview-note">Save your own track to mix it elsewhere. The original is separate.</p>
    </div>}
    <div className="audio-recorder__actions">
      {!unavailable && status === 'idle' && <button className="button primary button-primary" type="button" onClick={start} disabled={finding || missing}><Mic size={18} />Start recording <span>3 · 2 · 1</span></button>}
      {status === 'recording' && <button className="button primary button-primary" type="button" onClick={() => session.current?.stop()}><Square size={17} fill="currentColor" />Stop recording</button>}
      {status === 'ready' && <><button className="button primary button-primary" type="button" onClick={() => { if (recordedFile) { previewAudio.current?.pause(); onRecorded(recordedFile); } }}><Check size={18} />Use take</button>{recordedFile && preview && <a className="button secondary button-secondary audio-recorder__save" href={preview} download={recordedFile.name}><Download size={18} />Save take</a>}<button className="button secondary button-secondary" type="button" onClick={reset}><RotateCcw size={17} />Retake</button></>}
      {(onCancel || ['preparing', 'countdown', 'recording', 'processing'].includes(status)) && <button className="button subtle button-ghost" type="button" onClick={() => { reset(); onCancel?.(); }}><X size={17} />{onCancel ? unavailable ? 'Back to upload' : status === 'ready' ? 'Discard take' : 'Back' : 'Cancel take'}</button>}
    </div>
  </section>;
}
