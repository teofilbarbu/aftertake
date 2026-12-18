import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AudioLines, Check, Download, FileAudio, LoaderCircle, Mic, Upload, X } from 'lucide-react';
import AudioRecorder from './AudioRecorder';
import LayerPlayer from './LayerPlayer';
import { audioUpload, prepareAudio, formatTime, MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS } from './audio';
import { musicApi, mediaUrl } from './api';
import { GENRES, ROLES, licenseName, type Idea, type Contribution, type License } from './types';

interface PublishFormProps {
  idea?: Idea;
  initialRecording?: boolean;
  initialMode?: Contribution['mode'];
  onSaved: (value: Idea | Contribution) => void;
  onCancel: () => void;
}

export default function PublishForm({ idea, initialRecording = false, initialMode = 'layer', onSaved, onCancel }: PublishFormProps) {
  const [recording, setRecording] = useState(initialRecording);
  const [audio, setAudio] = useState<Awaited<ReturnType<typeof prepareAudio>> | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  useEffect(() => {
    if (!audio) return;
    const url = URL.createObjectURL(audio.wav);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [audio]);
  const [fileName, setFileName] = useState('');
  const [processing, setProcessing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [roles, setRoles] = useState<string[]>([]);
  const [selectedRole, setSelectedRole] = useState('');
  const [license, setLicense] = useState<License>('restricted');
  const [mode, setMode] = useState<Contribution['mode']>(initialRecording ? 'layer' : initialMode);
  const input = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLAudioElement>(null);
  const processingRef = useRef(false);
  const [offset, setOffset] = useState('0');
  const [showMix, setShowMix] = useState(false);
  const fullMix = !!idea && mode === 'full';

  function changeMode(next: Contribution['mode']) {
    previewRef.current?.pause();
    setShowMix(false);
    setMode(next);
    setOffset('0');
  }

  function startRecording() {
    changeMode('layer');
    setError('');
    setRecording(true);
  }

  function clearAudio() {
    previewRef.current?.pause();
    setShowMix(false);
    setAudio(null);
    setPreviewUrl('');
    setOffset('0');
    setFileName('');
    if (input.current) input.current.value = '';
  }

  async function choose(file?: File) {
    if (!file || busy || processingRef.current) return;
    processingRef.current = true;
    setRecording(false);
    setError('');
    clearAudio();
    setProcessing(true);
    try {
      const result = await prepareAudio(file);
      setAudio(result);
      setFileName(file.name);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      processingRef.current = false;
      setProcessing(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || processingRef.current || recording) return;
    if (!audio) { setError('Add a recording before posting.'); return; }
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    const track = { title: data.get('title'), rightsConfirmed: data.get('rights') === 'on' };
    try {
      if (idea) {
        const payload = {
          ...track, note: data.get('description'), role: data.get('role'), mode,
          offsetMs: mode === 'layer' ? Math.round(Number(offset) * 1000) : 0,
        };
        const result = await musicApi<{ contribution: Contribution }>(`/api/ideas/${idea.id}/contributions`, {
          method: 'POST', body: audioUpload(payload, audio.wav),
        });
        onSaved(result.contribution);
      } else {
        const payload = {
          ...track, description: data.get('description'), genre: data.get('genre'), bpm: data.get('bpm') ? Number(data.get('bpm')) : null,
          key: data.get('key'), mood: data.get('mood'), neededRoles: roles, license,
        };
        const result = await musicApi<{ idea: Idea }>('/api/ideas', { method: 'POST', body: audioUpload(payload, audio.wav) });
        onSaved(result.idea);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    {recording && <AudioRecorder
      referenceUrl={idea ? mediaUrl(idea.audioUrl) : undefined}
      referenceTitle={idea?.title}
      referenceBpm={idea?.bpm ?? undefined}
      onRecorded={file => void choose(file)}
      onCancel={() => setRecording(false)}
    />}
    <form className="stack-form publish-form" onSubmit={submit} hidden={recording} style={recording ? { display: 'none' } : undefined}>
      {idea && <div className="form-grid">
        <label className="field">
          <span>Contribution type</span>
          <select value={mode} disabled={busy || processing} onChange={event => changeMode(event.target.value as Contribution['mode'])}>
            <option value="layer">Separate track</option>
            <option value="full">Full mix</option>
          </select>
        </label>
        <label className="field">
          <span>Your role</span>
          <select name="role" value={selectedRole || (fullMix ? 'Mixing & mastering' : 'Vocals')} onChange={event => setSelectedRole(event.target.value)}>
            {ROLES.map(role => <option key={role}>{role}</option>)}
          </select>
        </label>
      </div>}

      <input ref={input} type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm,.aac,.flac" className="sr-only"
        aria-label="Select audio file" disabled={busy || processing} onChange={event => void choose(event.target.files?.[0])} />
      {idea && !audio && !processing && !fullMix && <div className="contribution-methods">
        <button type="button" className="record-method" onClick={startRecording}>
          <span className="method-icon"><Mic size={25}/></span>
          <span><strong>Record over this idea</strong><small>Use headphones and choose your mic or audio interface.</small></span>
        </button>
        <button type="button" className="upload-method" onClick={() => input.current?.click()}>
          <Upload size={21}/><span><strong>Upload a separate track</strong><small>Send only your part. We’ll play it alongside the original.</small></span>
        </button>
      </div>}
      <div className={`upload-zone ${audio ? 'has-file' : ''}`}
        onDragOver={event => event.preventDefault()}
        onDrop={event => { event.preventDefault(); void choose(event.dataTransfer.files[0]); }}>
        {processing ? <>
          <LoaderCircle className="spinning" size={28} /><strong role="status">Preparing your audio…</strong>
        </> : audio ? <>
          <FileAudio size={28} /><strong>{fileName}</strong>
          <span>{formatTime(audio.duration)} · {audio.channels === 2 ? 'Stereo' : 'Mono'} · {audio.sampleRate / 1000} kHz · 16-bit WAV · {(audio.wav.size / 1048576).toFixed(1)} MiB</span>
          {!showMix && <audio ref={previewRef} controls src={previewUrl || undefined} preload="metadata" aria-label="Preview your audio" />}
          <div className="upload-actions">
            <a className="text-button" href={previewUrl || undefined} download={(fileName.replace(/\.[^.]*$/, '') || 'aftertake') + '-prepared.wav'}>
              <Download size={15} /> Save WAV
            </a>
            <button type="button" className="text-button" disabled={busy} onClick={clearAudio}><X size={14} /> Replace recording</button>
          </div>
        </> : <>
          <AudioLines size={30} />
          <strong>{fullMix ? 'Drop your full mix here' : idea ? 'Or drop your track here' : 'Drop your audio here or record a take'}</strong>
          {fullMix && <span>Export one file from your DAW with the original and your parts together. It will play on its own.</span>}
          <span>Up to {MAX_AUDIO_SECONDS / 60} minutes and {MAX_AUDIO_BYTES / 1024 / 1024} MiB · Mono or stereo</span>
          {(!idea || fullMix) && <div className="upload-actions">
            <button type="button" className="button secondary" onClick={() => input.current?.click()}><Upload size={16} /> {fullMix ? 'Choose mix file' : 'Choose file'}</button>
            {!idea && <button type="button" className="button record-button" onClick={startRecording}><Mic size={16} /> Record live</button>}
          </div>}
        </>}
      </div>
      {idea && audio && !fullMix && <div className="contribution-preview">
        <button type="button" className="button secondary" aria-expanded={showMix} onClick={() => { previewRef.current?.pause(); setShowMix(!showMix); }}>
          <AudioLines size={18}/>{showMix ? 'Listen to my track alone' : 'Preview with the original'}
        </button>
        {showMix && previewUrl && <LayerPlayer baseUrl={mediaUrl(idea.audioUrl)} layerUrl={previewUrl} offsetMs={Math.round(Number(offset) * 1000)}/>}
      </div>}

      <label className="field"><span>{idea ? 'Contribution title' : 'Idea title'}</span>
        <input name="title" placeholder={fullMix ? 'Studio mix, version 1' : idea ? 'Chorus vocals, take 1' : 'Third coffee, first chorus'} minLength={2} maxLength={100} required />
      </label>
      <label className="field"><span>{idea ? 'What did you add? (optional)' : 'What have you started? What does it need?'}</span>
        <textarea name="description"
          placeholder={fullMix ? 'I brought the vocals forward and reworked the drums…' : idea ? 'I added a warm harmony to the second verse…' : 'I’ve got a groove and a bass line. I’d love a wistful vocal…'}
          rows={3} minLength={idea ? undefined : 5} maxLength={idea ? 2000 : 2500} required={!idea} />
      </label>

      {idea ? <>
        {!fullMix && <label className="field"><span>Timing offset (seconds)</span>
          <input type="number" min={audio ? -Math.max(0, Math.floor((audio.duration - 0.1) * 100) / 100) : -(MAX_AUDIO_SECONDS - 0.1)}
            max={Math.floor(idea.duration * 100) / 100} step="0.01" value={offset} onChange={event => setOffset(event.target.value)} />
          <small>Start both tracks together at 0. Use a negative value to move your track earlier or a positive one to move it later. Preview the result before posting.</small>
        </label>}
        <div className="form-notice"><Check size={18} />
          <p>Your {fullMix ? 'mix' : 'track'} will appear publicly on “{idea.title}” with your name and the original license, <strong>{licenseName(idea.license)}</strong>.
            {idea.license === 'restricted' && ' After posting, you can let the idea owner download your track for this collaboration.'}
            {' '}Posting does not assign ownership or revenue shares.</p>
        </div>
      </> : <>
        <div className="form-grid three">
          <label className="field"><span>Genre</span><select name="genre">{GENRES.map(genre => <option key={genre}>{genre}</option>)}</select></label>
          <label className="field"><span>BPM <small>optional</small></span><input name="bpm" type="number" min="30" max="300" placeholder="92" /></label>
          <label className="field"><span>Key <small>optional</small></span><input name="key" maxLength={20} placeholder="F# minor" /></label>
        </div>
        <label className="field"><span>Mood</span><input name="mood" maxLength={40} placeholder="Dreamy, warm, nostalgic…" /></label>
        <fieldset className="role-field"><legend>Who do you want to work with? (up to 6 roles)</legend>
          <div className="choice-pills">{ROLES.map(role => <button type="button" key={role} aria-pressed={roles.includes(role)}
            disabled={!roles.includes(role) && roles.length >= 6} className={roles.includes(role) ? 'selected' : ''}
            onClick={() => setRoles(current => current.includes(role) ? current.filter(value => value !== role) : current.length < 6 ? [...current, role] : current)}>{role}</button>)}</div>
        </fieldset>
        <fieldset className="license-options">
          <legend>How can others use your idea?</legend>
          <label className={license === 'restricted' ? 'chosen' : ''}>
            <input type="radio" name="license" value="restricted" checked={license === 'restricted'} onChange={() => setLicense('restricted')} />
            <span><strong>Restricted collaboration</strong><small>Others can listen and contribute in Aftertake. Publishing elsewhere or releasing commercially requires a separate agreement.</small></span>
          </label>
          <label className={license === 'cc-by-4.0' ? 'chosen' : ''}>
            <input type="radio" name="license" value="cc-by-4.0" checked={license === 'cc-by-4.0'} onChange={() => setLicense('cc-by-4.0')} />
            <span><strong>Open · CC BY 4.0</strong><small>Others can share and adapt your work, even commercially, with attribution. You cannot revoke these permissions while the license terms are met.</small></span>
          </label>
        </fieldset>
        <p className="fine-print">For restricted collaborations, you approve each offline download request separately. CC BY 4.0 already permits downloading and reuse under its terms. Anyone who can stream audio publicly can also capture it.</p>
      </>}

      <label className="check-row"><input name="rights" type="checkbox" required />
        <span>I own or have all necessary rights to the recording, composition, lyrics, samples and performances. I agree to publish and collaborate under the selected license{idea ? ` (${licenseName(idea.license)})` : ''}.</span>
      </label>
      {error && <p className="error-message" role="alert">{error}</p>}
      {busy && <p className="form-notice" role="status"><LoaderCircle className="spinning" size={18} />Uploading your WAV. Keep this window open until the upload finishes.</p>}
      <div className="form-actions">
        <button type="button" className="button subtle" onClick={onCancel} disabled={busy}>Cancel</button>
        <button className="button primary" disabled={busy || processing || !audio}>
          {busy ? 'Posting…' : fullMix ? 'Post full mix' : idea ? 'Post contribution' : 'Post idea'}<AudioLines size={18} />
        </button>
      </div>
    </form>
  </>;
}
