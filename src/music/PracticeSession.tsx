import { useEffect, useState } from 'react';
import { Download, Mic, ShieldCheck } from 'lucide-react';
import AudioRecorder from './AudioRecorder';
import LayerPlayer from './LayerPlayer';
import { mediaUrl } from './api';
import type { Idea } from './types';

/** Demo practice stays on this device and never sends microphone data to the API. */
export default function PracticeSession({ idea }: { idea: Idea }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <div className="practice-session">
    <p className="form-notice"><ShieldCheck size={18}/><span>Practice over “{idea.title}”. Your recording stays on this device. No account needed.</span></p>
    {!file ? <AudioRecorder referenceUrl={mediaUrl(idea.audioUrl)} referenceTitle={idea.title} referenceBpm={idea.bpm ?? undefined} onRecorded={setFile}/> : <div className="stack-form practice-result">
      <div><h3>Your take is ready.</h3><p>Save your take before closing this window. The download contains only your performance.</p></div>
      {preview && <LayerPlayer baseUrl={mediaUrl(idea.audioUrl)} layerUrl={preview}/>}
      <div className="form-actions"><button type="button" className="button secondary" onClick={() => setFile(null)}><Mic size={18}/> Record again</button><a className="button primary" href={preview || undefined} download={file.name}><Download size={18}/> Save my take</a></div>
      <p className="fine-print">This is a practice session with a demo track. Choose an artist’s idea or post your own to collaborate.</p>
    </div>}
  </div>;
}
