import { useEffect, useMemo, useState } from 'react';

const subjects = ['Economics', 'Accountancy', 'Business Studies', 'English', 'General Test'];
const typeTabs = [['all','All resources'],['notes','Notes'],['pdf','PDFs'],['links','Links']];
const safeMaterialUrl = value => {
  if (typeof value === 'string' && value.startsWith('/api/materials/')) return value;
  try { const url=new URL(value); return ['https:','http:'].includes(url.protocol) ? url.href : undefined; } catch { return undefined; }
};

export default function StudyMaterials() {
  const [subject, setSubject] = useState('Economics');
  const [type, setType] = useState('all');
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

  const visible = useMemo(() => materials.filter(item => type === 'all' || (type === 'links' ? ['link','video'].includes(item.kind) : item.kind === type)), [materials, type]);
  const counts = useMemo(() => materials.reduce((result, item) => { result[item.kind === 'pdf' ? 'pdf' : item.kind === 'notes' ? 'notes' : 'links']++; return result; }, { all:materials.length, notes:0, pdf:0, links:0 }), [materials]);

  return <section><div className="page-heading"><div><div className="eyebrow">SUBJECT LIBRARY</div><h1>Study materials.</h1><p>Browse notes, PDFs, and learning links shared by the community.</p></div></div><div className="filter-row">{subjects.map(item => <button key={item} className={`filter-chip ${subject === item ? 'active' : ''}`} onClick={() => setSubject(item)}>{item}</button>)}</div><div className="filter-row material-type-tabs">{typeTabs.map(([key,label])=><button key={key} className={`filter-chip ${type===key?'active':''}`} onClick={()=>setType(key)}>{label}<span>{counts[key]}</span></button>)}</div>{loading ? <div className="material-skeleton-list" aria-label="Loading study materials">{Array.from({length:4},(_,index)=><article className="material-skeleton" key={index}><i/><div><b/><small/><small/></div><em/></article>)}</div> : error ? <div className="empty-state">{error}</div> : visible.length ? <div className="mock-list material-library">{visible.map(item=>{const isPdf=item.kind==='pdf',isNotes=item.kind==='notes';const label=isPdf?'PDF':isNotes?'NOTES':item.kind.toUpperCase();return <a className={`mock-card material-card material-kind-${isPdf?'pdf':isNotes?'notes':'link'}`} href={safeMaterialUrl(item.fileUrl||item.url)} target="_blank" rel="noreferrer" key={item._id}><span className="material-kind-badge">{label}</span><div className="mock-copy"><b>{item.title}</b><small>{item.subject}{item.unit?' · '+item.unit:''}{item.fileSize?` · ${(item.fileSize/1048576).toFixed(1)} MB`:''}</small>{item.description&&<small>{item.description}</small>}</div><span className="text-link">{isNotes?'Read notes':isPdf?'Open PDF':'Open resource'} →</span></a>})}</div> : <div className="empty-state">No {type==='all'?'materials':type==='links'?'links':type} have been shared for {subject} yet.</div>}</section>;
}
