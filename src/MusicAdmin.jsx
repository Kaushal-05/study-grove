import { useEffect, useState } from 'react';
import { uploadWithProgress } from './upload.js';

async function api(path, options = {}) {
  const response = await fetch(path, { credentials:'include', ...options, headers:{ ...(options.body ? { 'Content-Type':'application/json' } : {}), ...options.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

export default function MusicAdmin() {
  const [tracks, setTracks] = useState([]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('lofi');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState(null);

  async function loadTracks() {
    try { const data = await api('/api/music/tracks'); setTracks(data.tracks || []); } catch (cause) { setError(cause.message); }
  }
  useEffect(() => { loadTracks(); }, []);

  async function upload(event) {
    event.preventDefault(); setError(''); setMessage('');
    if (!file) return setError('Choose an audio file to upload.');
    if (file.size > 100 * 1024 * 1024) return setError('Audio tracks must be 100 MB or smaller.');
    setBusy(true);
    setProgress({ label:'Preparing audio upload', percent:0 });
    try {
      const extension = file.name.split('.').pop()?.toLowerCase();
      const contentType = ({ mp3:'audio/mpeg', m4a:'audio/mp4', aac:'audio/aac', wav:'audio/wav', ogg:'audio/ogg', webm:'audio/webm' })[extension];
      if (!contentType) throw new Error('Use an MP3, M4A, AAC, WAV, OGG, or WebM file.');
      const { uploadUrl, storageKey } = await api('/api/admin/music/upload-url', { method:'POST', body:JSON.stringify({ fileName:file.name, fileSize:file.size, contentType }) });
      await uploadWithProgress(uploadUrl, file, contentType, percent=>setProgress({label:`Uploading audio · ${percent}%`,percent}));
      setProgress({label:'Saving track to the library',percent:100});
      const { track } = await api('/api/admin/music/tracks', { method:'POST', body:JSON.stringify({ title:title.trim() || file.name.replace(/\.[^.]+$/, ''), category, fileName:file.name, fileSize:file.size, contentType, storageKey }) });
      setTracks(current => [...current, track].sort((a,b) => a.category.localeCompare(b.category) || a.title.localeCompare(b.title)));
      setTitle(''); setFile(null); const input = document.getElementById('admin-music-file'); if (input) input.value = '';
      setMessage('Track added to the inbuilt music library.');
    } catch (cause) { setError(cause.message); } finally { setBusy(false); setProgress(null); }
  }

  async function remove(track) {
    if (!confirm(`Remove “${track.title}” from the music library?`)) return;
    try { await api('/api/admin/music/tracks/' + track._id, { method:'DELETE' }); setTracks(current => current.filter(item => item._id !== track._id)); setMessage('Track removed.'); }
    catch (cause) { setError(cause.message); }
  }

  return <section className="panel admin-form music-admin"><div className="panel-title"><div><h2>Inbuilt music library</h2><p>Upload tracks for the player’s Lofi or Other category. MP3, M4A, AAC, WAV, OGG, and WebM · max 100 MB.</p></div><span className="micro-label">R2 AUDIO</span></div>
    {error && <p className="form-error">{error}</p>}{message && <p className="admin-success">{message}</p>}
    <form className="music-admin-form" onSubmit={upload}><label>Track title<input value={title} maxLength="120" onChange={event => setTitle(event.target.value)} placeholder="Use filename if left blank"/></label><label>Category<select value={category} onChange={event => setCategory(event.target.value)}><option value="lofi">Lofi</option><option value="other">Other</option></select></label><label className="music-admin-file">Audio file<input id="admin-music-file" type="file" accept="audio/mpeg,audio/mp4,audio/aac,audio/wav,audio/x-wav,audio/ogg,audio/webm,.mp3,.m4a,.aac,.wav,.ogg,.webm" required onChange={event => setFile(event.target.files?.[0] || null)}/>{file && <small>{file.name} · {(file.size / 1048576).toFixed(1)} MB</small>}</label><button className="btn" disabled={busy}>{busy ? 'Uploading…' : 'Add track'}</button></form>
    <UploadProgress progress={progress}/>
    <div className="admin-content-list music-track-list">{tracks.map(track => <article key={track._id}><span className="mock-icon">♫</span><div className="mock-copy"><b>{track.title}</b><small>{track.category === 'lofi' ? 'Lofi' : 'Other'} · {track.fileName}</small></div><button type="button" className="text-link danger" onClick={() => remove(track)}>Remove</button></article>)}{!tracks.length && <p className="body-muted">No custom tracks uploaded yet.</p>}</div>
  </section>;
}

function UploadProgress({progress}) {
  if (!progress) return null;
  return <div className="upload-progress" role="status" aria-live="polite"><div><span className="loading-orb"/><b>{progress.label}</b><strong>{progress.percent}%</strong></div><div className="upload-progress-track"><span style={{width:`${progress.percent}%`}}/></div><small>Please keep this page open until it finishes.</small></div>;
}
