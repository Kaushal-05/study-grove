import { useEffect, useMemo, useState } from 'react';
import { syllabus, syllabusSubjects } from './syllabus.js';

const storageKey = userId => `mocks-arena-syllabus:${userId || 'guest'}`;
const readLocal = key => {
  try { return JSON.parse(localStorage.getItem(key) || '{"completed":[],"excludeGeneralTest":true}'); }
  catch { return { completed: [], excludeGeneralTest: true }; }
};

export default function SyllabusTracker({ user }) {
  const [subject, setSubject] = useState('Accountancy');
  const [progress, setProgress] = useState(() => readLocal(storageKey(user?.id)));

  useEffect(() => {
    const key = storageKey(user?.id);
    setProgress(readLocal(key));
    if (!user) return;
    fetch('/api/study/syllabus', { credentials: 'include' }).then(response => response.ok ? response.json() : null).then(data => {
      if (!data?.progress) return;
      setProgress(data.progress);
      localStorage.setItem(key, JSON.stringify(data.progress));
    }).catch(() => {});
  }, [user?.id]);

  const allChapters = useMemo(() => syllabusSubjects.flatMap(name => Object.values(syllabus[name]).flat().map(chapter => ({ subject: name, chapter }))), []);
  const counted = allChapters.filter(item => !progress.excludeGeneralTest || item.subject !== 'General Test');
  const completedCount = counted.filter(item => progress.completed.includes(`${item.subject}|${item.chapter}`)).length;
  const overallPercent = counted.length ? Math.round(completedCount / counted.length * 100) : 0;
  const subjectChapters = Object.entries(syllabus[subject] || {}).flatMap(([unit, chapters]) => chapters.map(chapter => ({ unit, chapter })));
  const subjectDone = subjectChapters.filter(item => progress.completed.includes(`${subject}|${item.chapter}`)).length;

  function save(next) {
    setProgress(next);
    localStorage.setItem(storageKey(user?.id), JSON.stringify(next));
    if (user) fetch('/api/study/syllabus', { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }).catch(() => {});
  }

  function toggle(chapter) {
    const key = `${subject}|${chapter}`;
    const completed = progress.completed.includes(key) ? progress.completed.filter(item => item !== key) : [...progress.completed, key];
    save({ ...progress, completed });
  }

  return <section className="syllabus-tracker panel">
    <div className="panel-title"><div><h2>Syllabus progress</h2><p>Check off each chapter after you’ve studied it. Your progress saves automatically.</p></div><span className="micro-label">CBSE CLASS XII</span></div>
    <div className="syllabus-overview"><div><small>SYLLABUS COMPLETE</small><b>{overallPercent}%</b><span>{completedCount} of {counted.length} chapters</span></div><div className="result-progress"><span style={{ width: `${overallPercent}%` }} /></div></div>
    <label className="exclude-general"><input type="checkbox" checked={progress.excludeGeneralTest} onChange={event => save({ ...progress, excludeGeneralTest: event.target.checked })} /> Exclude General Test from syllabus percentage</label>
    <div className="filter-row syllabus-subjects">{syllabusSubjects.map(name => <button key={name} className={`filter-chip ${subject === name ? 'active' : ''}`} onClick={() => setSubject(name)}>{name}</button>)}</div>
    <div className="syllabus-unit-list">{Object.entries(syllabus[subject] || {}).map(([unit, chapters]) => <div className="syllabus-unit" key={unit}><div className="syllabus-unit-heading"><h3>{unit}</h3><small>{chapters.filter(chapter => progress.completed.includes(`${subject}|${chapter}`)).length}/{chapters.length} complete</small></div>{chapters.map(chapter => <label className="syllabus-chapter" key={chapter}><input type="checkbox" checked={progress.completed.includes(`${subject}|${chapter}`)} onChange={() => toggle(chapter)} /><span>{chapter}</span></label>)}</div>)}</div>
    <small className="form-hint">{subjectDone} of {subjectChapters.length} chapters complete in {subject} · Sign in to sync progress across devices.</small>
  </section>;
}
