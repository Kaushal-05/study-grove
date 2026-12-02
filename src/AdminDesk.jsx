import { useEffect, useState } from 'react';
import MusicAdmin from './MusicAdmin.jsx';
import { uploadWithProgress } from './upload.js';

const subjects = ['Economics', 'Accountancy', 'Business Studies', 'English', 'General Test'];
const units = ['Micro Economics', 'Macro Economics', 'Indian Economic Development'];
const emptyQuestion = { subject: 'Economics', unit: units[0], chapter: '', prompt: '', options: ['', '', '', ''], answer: 'A', explanation: '', difficulty: 'Hard', year: '', source: 'Mocks Arena original practice question', sourceUrl: '', isPyq: false };
const emptyMaterial = { title: '', description: '', subject: 'Economics', unit: units[0], kind: 'pdf', url: '' };

async function api(path, options = {}) {
  const response = await fetch(path, { credentials: 'include', ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}

function formatBytes(size = 0) { return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / (1024 * 1024)).toFixed(1)} MB`; }

function parseCsv(text) {
  const rows = []; let row = [], value = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted && char === '"' && text[i + 1] === '"') { value += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { row.push(value); value = ''; }
    else if ((char === '\n' || char === '\r') && !quoted) { if (char === '\r' && text[i + 1] === '\n') i++; row.push(value); if (row.some(cell => cell.trim())) rows.push(row); row = []; value = ''; }
    else value += char;
  }
  row.push(value); if (row.some(cell => cell.trim())) rows.push(row);
  if (rows.length < 2) throw new Error('The CSV needs a header row and at least one question.');
  const headers = rows.shift().map(header => header.trim());
  return rows.map(cells => Object.fromEntries(headers.map((header, index) => [header, cells[index] || ''])));
}

async function parseQuestionFile(file) {
  const text = await file.text();
  let rows = file.name.toLowerCase().endsWith('.csv') ? parseCsv(text) : JSON.parse(text);
  rows = Array.isArray(rows) ? rows : rows?.questions;
  if (!Array.isArray(rows) || !rows.length) throw new Error('Upload a JSON array or CSV containing questions.');
  return rows.map(row => {
    let options = row.options;
    if (typeof options === 'string') { try { options = JSON.parse(options); } catch { options = options.split('|').map(item => item.trim()); } }
    options ||= ['A', 'B', 'C', 'D'].map(letter => row[`option${letter}`] ?? row[`Option ${letter}`] ?? row[`option_${letter.toLowerCase()}`]);
    const rawAnswer = row.answer ?? row.correctAnswer;
    const answer = typeof rawAnswer === 'string' && /^[A-D]$/i.test(rawAnswer.trim()) ? rawAnswer.trim().toUpperCase().charCodeAt(0) - 65 : Number(rawAnswer);
    return {
      ...row,
      prompt: row.prompt ?? row.q ?? row.question,
      unit: row.unit ?? row.subject,
      options,
      answer,
      isPyq: typeof row.isPyq === 'boolean' ? row.isPyq : ['true','yes','1'].includes(String(row.isPyq || '').toLowerCase()),
    };
  });
}

export default function AdminDesk({ user, onQuestionAdded, onQuestionUpdated, onQuestionRemoved, onMaterialAdded, onMaterialRemoved }) {
  const canManageQuestions = ['admin', 'superadmin'].includes(user?.role);
  const canManageMaterials = ['moderator', 'admin', 'superadmin'].includes(user?.role);
  const isSuperAdmin = user?.role === 'superadmin';
  const [questions, setQuestions] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [question, setQuestion] = useState(emptyQuestion);
  const [bulkFile, setBulkFile] = useState(null);
  const [editingQuestionId, setEditingQuestionId] = useState('');
  const [questionSubjectFilter, setQuestionSubjectFilter] = useState('All');
  const [questionChapterFilter, setQuestionChapterFilter] = useState('All');
  const [material, setMaterial] = useState(emptyMaterial);
  const [materialFile, setMaterialFile] = useState(null);
  const [users, setUsers] = useState([]);
  const [pending, setPending] = useState([]);
  const [userQuery, setUserQuery] = useState('');
  const [assignment, setAssignment] = useState({ email: '', role: 'moderator' });
  const [userDetails, setUserDetails] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [contentLoading, setContentLoading] = useState(true);
  const [uploadProgress, setUploadProgress] = useState(null);

  async function loadContent() {
    setContentLoading(true);
    const jobs=[];
    if (canManageQuestions) jobs.push(api('/api/admin/questions').then(data=>setQuestions(data.questions||[])));
    if (canManageMaterials) jobs.push(api('/api/admin/materials').then(data=>setMaterials(data.materials||[])));
    const results=await Promise.allSettled(jobs);
    results.filter(result=>result.status==='rejected').forEach(result=>setError(result.reason.message));
    setContentLoading(false);
  }
  async function loadUsers(query = userQuery) {
    const data = await api('/api/admin/users' + (query ? '?q=' + encodeURIComponent(query) : ''));
    setUsers(data.users || []); setPending(data.pending || []);
  }
  useEffect(() => { loadContent(); if (isSuperAdmin) loadUsers('').catch(cause => setError(cause.message)); }, [user?.role]);

  async function saveQuestion(event) {
    event.preventDefault(); setError(''); setMessage(''); setBusy(true);
    try {
      const body = { ...question, answer: 'ABCD'.indexOf(question.answer), sourceUrl: question.sourceUrl || undefined, year: question.year || undefined };
      const editing = Boolean(editingQuestionId);
      const { question: saved } = await api('/api/admin/questions' + (editing ? '/' + editingQuestionId : ''), { method: editing ? 'PUT' : 'POST', body: JSON.stringify(body) });
      if (editing) { setQuestions(current => current.map(item => item._id === saved._id ? saved : item)); onQuestionUpdated?.(saved); }
      else { setQuestions(current => [saved, ...current]); onQuestionAdded?.(saved); }
      setQuestion(emptyQuestion); setEditingQuestionId(''); setMessage(editing ? 'Question changes saved.' : 'Question added to the shared bank.');
    } catch (cause) { setError(cause.message); } finally { setBusy(false); }
  }

  async function importQuestions(event) {
    event.preventDefault(); setError(''); setMessage('');
    if (!bulkFile) { setError('Choose a .json or .csv question file first.'); return; }
    setBusy(true);
    setUploadProgress({ label:'Preparing question import', percent:0 });
    try {
      const rows = await parseQuestionFile(bulkFile);
      if (rows.length > 5000) throw new Error('A file can contain up to 5,000 questions at a time.');
      let added = 0, skipped = 0;
      for (let index = 0; index < rows.length; index += 25) {
        const data = await api('/api/admin/questions/bulk', { method: 'POST', body: JSON.stringify({ questions: rows.slice(index, index + 25) }) });
        added += data.added; skipped += data.skipped;
        setQuestions(current => [...data.questions, ...current]); data.questions.forEach(item => onQuestionAdded?.(item));
        const percent = Math.round((Math.min(index + 25, rows.length) / rows.length) * 100);
        setUploadProgress({ label:`Importing questions · ${Math.min(index + 25, rows.length)} / ${rows.length}`, percent });
      }
      setBulkFile(null); const input = document.getElementById('question-import-file'); if (input) input.value = '';
      setMessage(`Added ${added} question${added === 1 ? '' : 's'}; skipped ${skipped} duplicate${skipped === 1 ? '' : 's'}.`);
    } catch (cause) { setError(cause.message); } finally { setBusy(false); setUploadProgress(null); }
  }

  function editQuestion(item) {
    setEditingQuestionId(item._id);
    setQuestion({ ...emptyQuestion, ...item, options: item.options || ['', '', '', ''], answer: 'ABCD'[item.answer] || 'A', sourceUrl: item.sourceUrl || '', year: item.year || '' });
    document.getElementById('admin-question-editor')?.scrollIntoView({ behavior:'smooth', block:'start' });
  }

  async function saveMaterial(event) {
    event.preventDefault(); setError(''); setMessage(''); setBusy(true); setUploadProgress(null);
    try {
      const body = { ...material };
      if (['pdf','notes'].includes(material.kind) && materialFile) {
        if (materialFile.size > 300 * 1024 * 1024) throw new Error('Files must be 300 MB or smaller.');
        const extension = materialFile.name.split('.').pop()?.toLowerCase();
        const contentType = material.kind === 'pdf' ? 'application/pdf' : extension === 'md' ? 'text/markdown' : extension === 'txt' ? 'text/plain' : '';
        if (!contentType) throw new Error(material.kind === 'pdf' ? 'Choose a PDF file.' : 'Choose a plain text (.txt) or Markdown (.md) notes file.');
        setUploadProgress({ label:`Uploading ${material.kind === 'pdf' ? 'PDF' : 'notes'} to the library`, percent:0 });
        const { uploadUrl, storageKey } = await api('/api/admin/materials/upload-url', { method: 'POST', body: JSON.stringify({ kind:material.kind, fileName:materialFile.name, fileSize:materialFile.size, contentType }) });
        await uploadWithProgress(uploadUrl, materialFile, contentType, percent=>setUploadProgress({label:`Uploading ${material.kind === 'pdf'?'PDF':'notes'} · ${percent}%`,percent}));
        setUploadProgress({ label:'Saving material details', percent:100 });
        body.fileName = materialFile.name; body.fileSize = materialFile.size; body.storageKey = storageKey; body.url = '';
      } else if (['pdf','notes'].includes(material.kind)) {
        throw new Error(material.kind === 'pdf' ? 'Choose a PDF to upload.' : 'Choose a notes file to upload.');
      }
      const { material: saved } = await api('/api/admin/materials', { method: 'POST', body: JSON.stringify(body) });
      setMaterials(current => [saved, ...current]); onMaterialAdded?.(saved); setMaterialFile(null); setMaterial({ ...emptyMaterial, subject: material.subject, unit: material.unit }); setMessage('Study material published under ' + saved.subject + '.');
      for (const id of ['admin-pdf-file','admin-notes-file']) { const input = document.getElementById(id); if (input) input.value = ''; }
    } catch (cause) { setError(cause.message); } finally { setBusy(false); setUploadProgress(null); }
  }

  async function removeQuestion(id) {
    setError('');
    try { await api('/api/admin/questions/' + id, { method: 'DELETE' }); setQuestions(current => current.filter(item => item._id !== id)); onQuestionRemoved?.(id); if (editingQuestionId === id) { setEditingQuestionId(''); setQuestion(emptyQuestion); } setMessage('Question removed.'); }
    catch (cause) { setError(cause.message); }
  }
  async function removeMaterial(item) {
    setError('');
    try { await api('/api/admin/materials/' + item._id, { method: 'DELETE' }); setMaterials(current => current.filter(row => row._id !== item._id)); onMaterialRemoved?.(item._id); setMessage('Study material removed.'); }
    catch (cause) { setError(cause.message); }
  }
  async function assignRole(event) {
    event.preventDefault(); setError(''); setMessage('');
    try {
      const data = await api('/api/admin/users/assign', { method: 'POST', body: JSON.stringify(assignment) });
      setAssignment(current => ({ ...current, email: '' })); await loadUsers('');
      setMessage(data.pending ? `${data.invite.email} will receive ${data.invite.role} access when they register.` : `${data.user.email} is now ${data.user.role}.`);
    } catch (cause) { setError(cause.message); }
  }
  async function showUser(id) {
    setError(''); setUserDetails(null);
    try { setUserDetails(await api('/api/admin/users/' + id)); } catch (cause) { setError(cause.message); }
  }

  const filteredQuestionChapters = [...new Set(questions.filter(item => questionSubjectFilter === 'All' || item.subject === questionSubjectFilter).map(item => item.chapter))].sort((a,b) => a.localeCompare(b));
  const visibleQuestions = questions.filter(item => (questionSubjectFilter === 'All' || item.subject === questionSubjectFilter) && (questionChapterFilter === 'All' || item.chapter === questionChapterFilter));

  return <section>
    <div className="admin-heading"><div><span className="eyebrow">ROLE-BASED COMMUNITY TOOLS</span><h1>Admin desk.</h1><p>Signed in as <b>{user?.name}</b> · <span className={'role-badge role-' + user?.role}>{user?.role}</span></p></div><span className="micro-label">{user?.role === 'superadmin' ? 'OWNER ACCESS' : user?.role === 'admin' ? 'CONTENT ADMIN' : 'MODERATION'}</span></div>
    {error && <p className="form-error admin-feedback">{error}</p>}{message && <p className="admin-success">{message}</p>}

    {isSuperAdmin && <section className="panel admin-form superadmin-panel"><div className="panel-title"><div><h2>People and access</h2><p>Review account-linked study data, assign staff roles, and reserve access for future sign-ups.</p></div><span className="micro-label">SUPER ADMIN</span></div>
      <form className="role-assign" onSubmit={assignRole}><label>Email<input required type="email" value={assignment.email} onChange={event => setAssignment(current => ({ ...current, email: event.target.value }))} placeholder="person@example.com" /></label><label>Role<select value={assignment.role} onChange={event => setAssignment(current => ({ ...current, role: event.target.value }))}><option value="moderator">Moderator</option><option value="admin">Admin</option><option value="student">Student</option></select></label><button className="btn" type="submit">Assign access</button></form>
      <form className="user-search" onSubmit={event => { event.preventDefault(); loadUsers(userQuery).catch(cause => setError(cause.message)); }}><input value={userQuery} onChange={event => setUserQuery(event.target.value)} placeholder="Find a user by name or email"/><button className="btn btn-quiet" type="submit">Search</button><button className="btn btn-quiet" type="button" onClick={() => { setUserQuery(''); loadUsers('').catch(cause => setError(cause.message)); }}>Clear</button></form>
      <div className="admin-user-list">{users.map(person => <button key={person._id} className="admin-user-row" onClick={() => showUser(person._id)}><span><b>{person.name}</b><small>{person.email || 'No email · OAuth account'} · joined {new Date(person.createdAt).toLocaleDateString()}</small></span><span className={'role-badge role-' + person.role}>{person.role}</span></button>)}{!users.length && <p className="body-muted">No users match this search.</p>}</div>
      {pending.length > 0 && <details className="pending-invites"><summary>Pending access ({pending.length})</summary>{pending.map(item => <p key={item.email}>{item.email} <span className={'role-badge role-' + item.role}>{item.role}</span></p>)}</details>}
      {userDetails && <div className="admin-user-details"><div className="panel-title"><div><h3>{userDetails.user.name} · Saved data</h3><p>{userDetails.user.email} · {userDetails.user.providers.join(', ') || 'email/password'}</p></div><button className="text-link" onClick={() => setUserDetails(null)}>Close</button></div><div className="admin-data-metrics"><article><b>{userDetails.exams.length}</b><small>saved mocks</small></article><article><b>{userDetails.studyDays.length}</b><small>study days</small></article><article><b>{userDetails.starred.length}</b><small>starred questions</small></article></div><h4>Mock history · {userDetails.exams.length}</h4><div className="admin-data-list">{userDetails.exams.map(item => <details className="admin-saved-detail" key={item._id}><summary><b>{item.title || item.result?.title || 'Practice mock'}</b><span>{item.result?.score ?? '—'} pts · {item.result?.accuracy ?? 0}% accuracy · {item.submittedAt ? new Date(item.submittedAt).toLocaleDateString() : 'in progress'}</span></summary>{item.result?.review?.length ? <div className="admin-review-data">{item.result.review.map((entry, index) => <article key={entry.questionId || index}><b>{index + 1}. {entry.prompt}</b><small>{entry.status} · Your answer: {entry.chosen === null ? 'Skipped' : entry.options?.[entry.chosen]} · Correct: {entry.options?.[entry.answer]}</small><p>{entry.explanation}</p></article>)}</div> : <p className="form-hint">This mock has no submitted answer report.</p>}</details>)}{!userDetails.exams.length && <p>No saved mocks.</p>}</div><h4>Study days · {userDetails.studyDays.length}</h4><div className="admin-data-list">{userDetails.studyDays.map(day => <details className="admin-saved-detail" key={day._id}><summary><b>{day.dateKey}</b><span>{day.questionsDone} questions · {day.minutesDone} focus min · {(day.tasks || []).filter(task => task.done).length}/{(day.tasks || []).length} tasks done</span></summary><div className="admin-review-data">{(day.tasks || []).map(task => <article key={task.taskId}><b>{task.done ? '✓' : '○'} {task.text}</b><small>{task.completedAt ? new Date(task.completedAt).toLocaleString() : 'Not completed'}</small></article>)}{!(day.tasks || []).length && <small>No daily tasks recorded.</small>}</div></details>)}</div><h4>Starred questions · {userDetails.starred.length}</h4><div className="admin-data-list">{userDetails.starred.map(item => <p key={item._id}><b>{item.prompt}</b><span>{item.subject} · {item.unit} · {item.chapter}</span></p>)}{!userDetails.starred.length && <p>No starred questions.</p>}</div></div>}
    </section>}

    {canManageQuestions && <div className="admin-grid">
      <form id="admin-question-editor" className="panel admin-form" onSubmit={saveQuestion}><div className="panel-title"><div><h2>{editingQuestionId ? 'Edit question' : 'Add one question'}</h2><p>{editingQuestionId ? 'Update this question in the shared bank.' : 'Use this for a single reviewed question.'}</p></div><span className="micro-label">MCQ · 4 OPTIONS</span></div><div className="form-grid"><label>Subject<select value={question.subject} onChange={event => setQuestion(current => ({ ...current, subject: event.target.value, unit: event.target.value === 'Economics' ? units[0] : current.unit }))}>{subjects.map(item => <option key={item}>{item}</option>)}</select></label><label>Unit<input required value={question.unit} onChange={event => setQuestion(current => ({ ...current, unit: event.target.value }))}/></label><label className="span2">Chapter<input required value={question.chapter} onChange={event => setQuestion(current => ({ ...current, chapter: event.target.value }))}/></label><label className="span2">Question<textarea required rows="3" value={question.prompt} onChange={event => setQuestion(current => ({ ...current, prompt: event.target.value }))}/></label>{question.options.map((option, index) => <label key={index}>Option {String.fromCharCode(65 + index)}<input required value={option} onChange={event => setQuestion(current => ({ ...current, options: current.options.map((value, i) => i === index ? event.target.value : value) }))}/></label>)}<label>Correct option<select value={question.answer} onChange={event => setQuestion(current => ({ ...current, answer: event.target.value }))}>{['A','B','C','D'].map(item => <option key={item}>{item}</option>)}</select></label><label>Difficulty<select value={question.difficulty} onChange={event => setQuestion(current => ({ ...current, difficulty: event.target.value }))}><option>Medium</option><option>Hard</option><option>Expert</option></select></label><label>Year<input value={question.year} onChange={event => setQuestion(current => ({ ...current, year: event.target.value }))}/></label><label>Source name<input required value={question.source} onChange={event => setQuestion(current => ({ ...current, source: event.target.value }))}/></label><label className="span2">Source URL<input type="url" value={question.sourceUrl} onChange={event => setQuestion(current => ({ ...current, sourceUrl: event.target.value }))}/></label><label className="span2"><span><input type="checkbox" checked={question.isPyq} onChange={event => setQuestion(current => ({ ...current, isPyq: event.target.checked }))}/> Permission-cleared PYQ</span></label><label className="span2">Explanation<textarea required rows="2" value={question.explanation} onChange={event => setQuestion(current => ({ ...current, explanation: event.target.value }))}/></label></div><div className="bulk-actions"><button className="btn" disabled={busy}>{editingQuestionId ? 'Save changes' : 'Add question'}</button>{editingQuestionId && <button type="button" className="btn btn-quiet" onClick={() => { setEditingQuestionId(''); setQuestion(emptyQuestion); }}>Cancel edit</button>}</div></form>
      <div className="panel admin-form"><div className="panel-title"><div><h2>Bulk question import</h2><p>Upload a JSON or CSV file. Files can contain up to 5,000 questions and import in small batches.</p></div><span className="micro-label">FILE IMPORT</span></div><form onSubmit={importQuestions}><label className="span2">Question file<input id="question-import-file" type="file" accept=".json,.csv,application/json,text/csv" onChange={event => setBulkFile(event.target.files?.[0] || null)}/>{bulkFile && <small className="form-hint">{bulkFile.name} · {formatBytes(bulkFile.size)}</small>}</label><div className="bulk-actions"><button className="btn" disabled={busy || !bulkFile}>{busy ? 'Importing…' : 'Import file'}</button><button className="text-link" type="button" disabled={busy} onClick={() => { setBulkFile(null); const input = document.getElementById('question-import-file'); if (input) input.value = ''; }}>Clear</button></div><UploadProgress progress={uploadProgress}/></form><p className="form-hint">CSV headers: subject, unit, chapter, prompt, optionA, optionB, optionC, optionD, answer, explanation. JSON accepts the same question fields. Duplicate prompts are skipped.</p></div>
    </div>}

      {canManageMaterials && <div className="admin-grid"><form className="panel admin-form" onSubmit={saveMaterial}><div className="panel-title"><div><h2>Publish study material</h2><p>Upload notes and PDFs, or share a learning link.</p></div><span className="micro-label">MATERIALS</span></div><div className="form-grid"><label className="span2">Title<input required value={material.title} onChange={event => setMaterial(current => ({ ...current, title: event.target.value }))}/></label><label>Subject<select value={material.subject} onChange={event => setMaterial(current => ({ ...current, subject: event.target.value }))}>{subjects.map(item => <option key={item}>{item}</option>)}</select></label><label>Type<select value={material.kind} onChange={event => { setMaterial(current => ({ ...current, kind: event.target.value })); setMaterialFile(null); }}>{[['pdf','PDF upload'],['notes','Notes file'],['video','Video link'],['link','Resource link']].map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="span2">Unit / section<input value={material.unit} onChange={event => setMaterial(current => ({ ...current, unit: event.target.value }))} placeholder="e.g. Micro Economics"/></label>{material.kind === 'pdf' ? <label className="span2">PDF file (max 300 MB)<input id="admin-pdf-file" type="file" accept="application/pdf,.pdf" required onChange={event => setMaterialFile(event.target.files?.[0] || null)}/>{materialFile && <small className="form-hint">{materialFile.name} · {formatBytes(materialFile.size)}</small>}</label> : material.kind === 'notes' ? <label className="span2">Notes file (TXT or Markdown · max 300 MB)<input id="admin-notes-file" type="file" accept=".txt,.md,text/plain,text/markdown" required onChange={event => setMaterialFile(event.target.files?.[0] || null)}/>{materialFile && <small className="form-hint">{materialFile.name} · {formatBytes(materialFile.size)}</small>}</label> : <label className="span2">Resource URL<input required type="url" value={material.url} onChange={event => setMaterial(current => ({ ...current, url: event.target.value }))}/></label>}<label className="span2">Description<textarea rows="3" value={material.description} onChange={event => setMaterial(current => ({ ...current, description: event.target.value }))}/></label></div><button className="btn" disabled={busy}>{busy ? 'Publishing…' : 'Publish material'}</button><UploadProgress progress={uploadProgress}/></form>
      <div className="panel admin-form"><div className="panel-title"><div><h2>Published materials</h2><p>Available on the separate Study Materials page.</p></div><span className="micro-label">{materials.length} SHARED</span></div><div className="admin-content-list">{contentLoading ? <div className="admin-loading"><span className="loading-orb"/>Loading the shared library…</div> : materials.map(item => <article key={item._id}><span className="mock-icon">{item.kind === 'pdf' ? 'PDF' : item.kind === 'notes' ? 'TXT' : '↗'}</span><div className="mock-copy"><b>{item.title}</b><small>{item.subject}{item.unit ? ' · ' + item.unit : ''} · {item.kind}{item.fileSize ? ' · ' + formatBytes(item.fileSize) : ''}</small></div><button className="text-link danger" onClick={() => removeMaterial(item)}>Remove</button></article>)}{!contentLoading && !materials.length && <p className="body-muted">No study materials yet.</p>}</div></div></div>}

    {canManageQuestions && <MusicAdmin />}
    {canManageQuestions && <section className="panel admin-form question-bank-panel"><div className="panel-title"><div><h2>Question bank</h2><p>{visibleQuestions.length} questions in this category. Select a subject and chapter to edit or remove entries.</p></div><span className="micro-label">SHARED BANK</span></div><div className="question-bank-filters"><label>Subject<select value={questionSubjectFilter} onChange={event => { setQuestionSubjectFilter(event.target.value); setQuestionChapterFilter('All'); }}><option>All</option>{[...new Set(questions.map(item => item.subject))].sort().map(item => <option key={item}>{item}</option>)}</select></label><label>Chapter<select value={questionChapterFilter} onChange={event => setQuestionChapterFilter(event.target.value)}><option>All</option>{filteredQuestionChapters.map(item => <option key={item}>{item}</option>)}</select></label></div><div className="admin-content-list">{contentLoading ? <div className="admin-loading"><span className="loading-orb"/>Loading the question bank…</div> : visibleQuestions.slice(0, 200).map(item => <article key={item._id}><span className="mock-icon">{item.subject?.slice(0, 2).toUpperCase()}</span><div className="mock-copy"><b>{item.chapter} · {item.prompt}</b><small>{item.subject} · {item.unit}</small></div><div className="question-actions"><button type="button" className="text-link" onClick={() => editQuestion(item)}>Edit</button><button type="button" className="text-link danger" onClick={() => removeQuestion(item._id)}>Remove</button></div></article>)}{!contentLoading && !visibleQuestions.length && <p className="body-muted">No questions match this subject and chapter.</p>}</div>{visibleQuestions.length > 200 && <p className="form-hint">Showing the first 200 matches. Narrow the subject or chapter filters to find a question.</p>}</section>}
  </section>;
}

function UploadProgress({ progress }) {
  if (!progress) return null;
  return <div className="upload-progress" role="status" aria-live="polite"><div><span className="loading-orb"/><b>{progress.label}</b><strong>{progress.percent}%</strong></div><div className="upload-progress-track"><span style={{width:`${progress.percent}%`}}/></div><small>Please keep this page open until it finishes.</small></div>;
}
