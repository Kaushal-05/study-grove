import { useEffect, useState } from 'react';

const subjects = ['Economics', 'Accountancy', 'Business Studies', 'English', 'General Test'];
export default function StudyMaterials() {
  const [subject, setSubject] = useState('Economics');
  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    fetch('/api/materials?subject=' + encodeURIComponent(subject), { credentials:'include' }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not load study materials.');
      return data;
    }).then(data => { if (live) setMaterials(data.materials || []); }).catch(cause => { if (live) setError(cause.message); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [subject]);

  return <section><div className="page-heading"><div><div className="eyebrow">SUBJECT LIBRARY</div><h1>Study materials.</h1><p>Notes, PDFs, and learning links shared by the community.</p></div></div><div className="filter-row">{subjects.map(item => <button key={item} className={`filter-chip ${subject === item ? 'active' : ''}`} onClick={() => setSubject(item)}>{item}</button>)}</div>{loading ? <div className="empty-state">Loading study materials…</div> : error ? <div className="empty-state">{error}</div> : materials.length ? <div className="mock-list material-library">{materials.map(item => <a className="mock-card material-card" href={item.fileUrl || item.url} target="_blank" rel="noreferrer" key={item._id}><span className="mock-icon">{item.kind === 'pdf' ? 'PDF' : '↗'}</span><div className="mock-copy"><b>{item.title}</b><small>{item.unit || item.subject}{item.fileSize ? ` · ${(item.fileSize / 1048576).toFixed(1)} MB` : ''} · {item.kind}</small>{item.description && <small>{item.description}</small>}</div><span className="text-link">Open resource →</span></a>)}</div> : <div className="empty-state">No study materials have been shared for {subject} yet.</div>}</section>;
}
