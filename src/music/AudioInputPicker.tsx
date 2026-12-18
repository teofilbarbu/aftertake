import { useEffect, useRef, useState } from 'react';
import { Cable, RefreshCw } from 'lucide-react';
import { INPUT_LOST, listAudioInputs, type AudioInput, type InputChannel, type InputSelection } from './audio-input';
import { recordingError } from './recording-browser';
import './audio-input.css';

type Props = {
  selection: InputSelection;
  onChange: (selection: InputSelection) => void;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onError: (message: string) => void;
  locked: boolean;
  onMissing: (missing: boolean) => void;
};

export default function AudioInputPicker({ selection, onChange, busy, onBusy, onError, locked, onMissing }: Props) {
  const [inputs, setInputs] = useState<AudioInput[] | null>(null);
  const pending = useRef<AbortController | null>(null);
  const { deviceId, channel } = selection;
  const devices = navigator.mediaDevices;
  const canList = typeof devices?.enumerateDevices === 'function';
  const missing = !!deviceId && !inputs?.some(input => input.deviceId === deviceId);

  useEffect(() => { onMissing(missing); }, [missing, onMissing]);
  useEffect(() => {
    const cancel = () => { pending.current?.abort(); pending.current = null; };
    const hide = () => { if (document.hidden) { cancel(); onBusy(false); } };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); cancel(); };
  }, [onBusy]);

  const detected = inputs !== null;
  useEffect(() => {
    if (!canList || !detected || !devices.addEventListener) return;
    const update = () => {
      if (busy || document.hidden) return;
      pending.current?.abort();
      const request = new AbortController();
      pending.current = request;
      void listAudioInputs(devices, request.signal).then(result => {
        if (request.signal.aborted) return;
        setInputs(result);
      }).catch(() => { /* Keep the last list. Manual refresh reports permission errors. */ });
    };
    devices.addEventListener('devicechange', update);
    return () => { devices.removeEventListener('devicechange', update); };
  }, [canList, detected, devices, busy]);

  async function findInputs() {
    if (busy || locked) return;
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    onError('');
    onBusy(true);
    try {
      const result = await listAudioInputs(devices, request.signal, true);
      if (!request.signal.aborted) setInputs(result);
    } catch (error) {
      if (!request.signal.aborted) onError(recordingError(error));
    } finally {
      if (!request.signal.aborted) onBusy(false);
    }
  }

  return <div className="input-picker" hidden={locked} role="group" aria-label="Recording input">
    <div className="input-picker__header">
      <span><Cable size={17} aria-hidden="true" />Audio input</span>
      {canList && <button type="button" className="input-picker__find" disabled={busy || locked} onClick={findInputs}>
        <RefreshCw size={14} aria-hidden="true" className={busy ? 'spinning' : undefined} />
        {busy ? 'Finding inputs…' : detected ? 'Refresh inputs' : 'Find inputs'}
      </button>}
    </div>
    <div className="input-picker__controls">
      <select aria-label="Audio input" disabled={busy || locked || !canList} value={deviceId}
        onChange={event => onChange({ deviceId: event.target.value, channel: 'auto' })}>
        <option value="">System default</option>
        {missing && <option value={deviceId} disabled>Disconnected input</option>}
        {inputs?.map(input => <option value={input.deviceId} key={input.deviceId}>{input.label}</option>)}
      </select>
      <select aria-label="Input channels" disabled={busy || locked} value={channel}
        onChange={event => onChange({ deviceId, channel: event.target.value as InputChannel })}>
        <option value="auto">Auto</option>
        <option value="left">1 · Left mono</option>
        <option value="right">2 · Right mono</option>
        <option value="stereo">1 + 2 · Stereo</option>
      </select>
    </div>
    <p role="status" className={missing ? 'input-picker__warning' : undefined}>
      {missing ? INPUT_LOST : !canList ? 'Choose your input in system settings. This browser only offers the default device.'
        : busy ? 'Allow microphone access to list inputs. No audio is saved.'
        : !inputs ? 'Find inputs to choose a mic or audio interface. This may briefly activate your mic.'
        : !inputs.length ? 'No separate inputs found. Check your system settings, then refresh.'
        : channel === 'auto' ? 'Auto uses the channels your browser provides. For a single instrument, select its side.'
        : 'Channel numbers refer to the pair your browser receives from the interface.'}
    </p>
  </div>;
}
