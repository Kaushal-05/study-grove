import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
const AdminDesk = lazy(() => import('./AdminDesk.jsx'));
const SyllabusTracker = lazy(() => import('./SyllabusTracker.jsx'));
const StudyMaterials = lazy(() => import('./StudyMaterials.jsx'));
const subjects = ['Economics', 'Accountancy', 'Business Studies', 'English', 'General Test'];
const economicsUnits = ['Micro Economics', 'Macro Economics', 'Indian Economic Development'];
const subjectIcon = { Economics: '↗', Accountancy: '▤', 'Business Studies': '▧', English: 'Aa', 'General Test': '◎' };
const localDateKey = () => { const d=new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-'); };
const starredStorageKey = userId => userId ? 'mocks-arena-starred:'+userId : 'mocks-arena-starred';
const safeExternalUrl = value => { try { const url=new URL(value); return ['https:','http:'].includes(url.protocol) ? url.href : null; } catch { return null; } };

async function api(path, options = {}) {
  const response = await fetch(path, { credentials: 'include', ...options, headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The request could not be completed.');
  return data;
}

function App() {
  const [page, setPage] = useState('home');
  const [theme, setTheme] = useState(() => localStorage.getItem('mocks-arena-theme') || localStorage.getItem('grove-theme') || 'dark');
  const [user, setUser] = useState(null);
  const canAccessAdmin = ['moderator', 'admin', 'superadmin'].includes(user?.role);
  const [accountReports, setAccountReports] = useState(null);
  const [authMode, setAuthMode] = useState('login');
  const [authOpen, setAuthOpen] = useState(false);
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });
  const [authError, setAuthError] = useState('');
  const [oauth, setOauth] = useState({ google: false, discord: false, reddit: false });
  const [mongoOnline, setMongoOnline] = useState(false);
  const [bank, setBank] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [community, setCommunity] = useState([]);
  const [dailyPlan, setDailyPlan] = useState({ targetQuestions:20, targetMinutes:60, questionsDone:0, minutesDone:0, tasks:[] });
  const [dailyStreak, setDailyStreak] = useState(0);
  const [taskDraft, setTaskDraft] = useState('');
  const [starredIds, setStarredIds] = useState(() => new Set(JSON.parse(localStorage.getItem('mocks-arena-starred') || '[]')));
  const [starredQuestions, setStarredQuestions] = useState([]);
  const [blackboardOpen, setBlackboardOpen] = useState(false);
  const [blackboardPosition, setBlackboardPosition] = useState({ x:740, y:185 });
  const [selectedSubjects, setSelectedSubjects] = useState(subjects);
  const [selectedUnits, setSelectedUnits] = useState([]);
  const [questionCount, setQuestionCount] = useState(50);
  const [timed, setTimed] = useState(true);
  const [pyqSubject, setPyqSubject] = useState('Economics');
  const [pyqUnit, setPyqUnit] = useState('All units');
  const [exam, setExam] = useState(null);
  const [result, setResult] = useState(null);
  const [filter, setFilter] = useState('All');
  const [reviewFilter, setReviewFilter] = useState('all');
  const [toast, setToast] = useState('');
  const [gameOpen, setGameOpen] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const [musicWidgetEnabled, setMusicWidgetEnabled] = useState(() => localStorage.getItem('mocks-arena-music-widget') !== 'false');
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [musicLoop, setMusicLoop] = useState(false);
  const [musicTracks, setMusicTracks] = useState([]);
  const [selectedMusicTrack, setSelectedMusicTrack] = useState(null);
  const [musicCategory, setMusicCategory] = useState('lofi');
  const [musicTab, setMusicTab] = useState('library');
  const [musicVolume, setMusicVolume] = useState(0.7);
  const audioRef = useRef(null);
  const [gamePosition, setGamePosition] = useState({ x: 260, y: 155 });
  const [musicPosition, setMusicPosition] = useState({ x: 620, y: 120 });
  const [playlist, setPlaylist] = useState(null);
  const [playlistUrl, setPlaylistUrl] = useState('');
  const [savedPlaylists, setSavedPlaylists] = useState(() => JSON.parse(localStorage.getItem('mocks-arena-playlists') || localStorage.getItem('grove-playlists') || '[]').filter(item => playlistEmbed(item.url)));
  const [hitSound, setHitSound] = useState(null);
  const [aim, setAim] = useState({ active: false, time: 20, hits: 0, best: Number(localStorage.getItem('mocks-arena-aim-best') || localStorage.getItem('grove-aim-best') || 0), target: { x: 20, y: 30 } });
  const [focus, setFocus] = useState({ active: false, seconds: 25 * 60, mode: 'focus', durationMinutes: 25 });
  const [customFocusMinutes, setCustomFocusMinutes] = useState(25);
  const [showFocusInNav, setShowFocusInNav] = useState(() => localStorage.getItem('mocks-arena-focus-nav') === 'true');
  const [completedChime, setCompletedChime] = useState(() => localStorage.getItem('mocks-arena-focus-chime') !== 'false');
  const focusBlockLogged = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [dragging, setDragging] = useState(null);
  const [mouse, setMouse] = useState({ x: 0, y: 0 });
  const finishRef = useRef(null);
  const notice = message => { setToast(message); window.clearTimeout(notice.timer); notice.timer = window.setTimeout(() => setToast(''), 2600); };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authResult = params.get('auth');
    if (authResult === 'success') notice('You’re signed in to Mocks Arena.');
    if (authResult === 'error') {
      const provider = params.get('provider');
      setAuthError('Sign-in with ' + (provider ? provider[0].toUpperCase() + provider.slice(1) : 'that provider') + ' did not complete. Check the OAuth setup and try again.');
      setAuthOpen(true);
    }
    if (authResult) {
      params.delete('auth');
      params.delete('provider');
      const query = params.toString();
      window.history.replaceState({}, '', window.location.pathname + (query ? '?' + query : '') + window.location.hash);
    }
  }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('mocks-arena-theme', theme); }, [theme]);
  useEffect(() => { if (window.innerWidth < 760) { setGamePosition({ x: 10, y: 78 }); setMusicPosition({ x: 10, y: 238 }); setBlackboardPosition({ x:10, y:398 }); } else setBlackboardPosition({x:Math.max(12,window.innerWidth-530),y:145}); }, []);
  useEffect(() => {
    Promise.allSettled([api('/api/auth/me'), api('/api/health'), api('/api/questions?limit=5000')]).then(([auth, health, questionData]) => {
      if (auth.status === 'fulfilled') {
        setUser(auth.value.user);
        if (auth.value.user) api('/api/exams/mine').then(x => setAccountReports(x.reports)).catch(() => setAccountReports(null));
      }
      if (health.status === 'fulfilled') { setMongoOnline(health.value.database === 'connected'); setOauth(health.value.oauth || {}); }
      if (questionData.status === 'fulfilled') setBank(questionData.value.questions.map(q => ({ ...q, id: q._id, prompt: q.prompt, o: q.options, a: q.answer, x: q.explanation })));
    });
  }, []);
  useEffect(() => { if (mongoOnline) api('/api/community').then(x => setCommunity(x.activity || [])).catch(() => setCommunity([])); }, [mongoOnline]);
  useEffect(() => { if (musicOpen) api('/api/music/tracks').then(data => setMusicTracks(data.tracks || [])).catch(() => setMusicTracks([])); }, [musicOpen]);
  useEffect(() => { if (audioRef.current) audioRef.current.volume = musicVolume; }, [musicVolume]);
  useEffect(() => { if (audioRef.current) audioRef.current.loop = musicLoop; }, [musicLoop]);
  useEffect(() => { if (!audioRef.current) return; audioRef.current.pause(); setMusicPlaying(false); if (selectedMusicTrack) audioRef.current.play().then(() => setMusicPlaying(true)).catch(() => setMusicPlaying(false)); }, [selectedMusicTrack]);
  useEffect(() => {
    if (!user) { setStarredQuestions([]); setStarredIds(new Set(JSON.parse(localStorage.getItem('mocks-arena-starred')||'[]'))); return; }
    if (!mongoOnline) return;
    setDailyPlan({targetQuestions:20,targetMinutes:60,questionsDone:0,minutesDone:0,tasks:[]}); setDailyStreak(0); setStarredQuestions([]);
    setStarredIds(new Set(JSON.parse(localStorage.getItem(starredStorageKey(user.id))||'[]')));
    api('/api/study/today?dateKey=' + localDateKey()).then(({ day, streak }) => { setDailyPlan(day); setDailyStreak(streak); }).catch(() => {});
    api('/api/questions/starred').then(({ questions }) => { setStarredQuestions(questions); const saved=JSON.parse(localStorage.getItem(starredStorageKey(user.id))||'[]'); const next=new Set([...saved,...questions.map(q=>q.id)]); setStarredIds(next); localStorage.setItem(starredStorageKey(user.id),JSON.stringify([...next])); }).catch(() => {});
  }, [mongoOnline, user]);
  useEffect(() => {
    if (!exam || !timed || !exam.timed) return undefined;
    const timer = window.setInterval(() => setExam(current => {
      if (!current || current.remaining <= 1) { window.clearInterval(timer); window.setTimeout(() => finishRef.current?.(), 0); return current ? { ...current, remaining: 0 } : null; }
      return { ...current, remaining: current.remaining - 1 };
    }), 1000);
    return () => window.clearInterval(timer);
  }, [exam?.id, exam?.timed]);
  useEffect(() => {
    if (!aim.active) return undefined;
    const timer = window.setInterval(() => setAim(current => {
      if (current.time <= 1) {
        window.clearInterval(timer);
        const best = Math.max(current.best, current.hits);
        localStorage.setItem('mocks-arena-aim-best', String(best));
        notice('Round complete · ' + current.hits + ' hits');
        return { ...current, active: false, time: 0, best };
      }
      return { ...current, time: current.time - 1 };
    }), 1000);
    return () => window.clearInterval(timer);
  }, [aim.active]);
  useEffect(() => {
    if (!focus.active) return undefined;
    const timer = window.setInterval(() => setFocus(current => {
      if (current.seconds <= 1) {
        window.clearInterval(timer);
        const mode = current.mode === 'focus' ? 'break' : 'focus';
        if (completedChime) playFocusChime();
        if (current.mode === 'focus' && !focusBlockLogged.current) {
          focusBlockLogged.current = true;
          if (user && mongoOnline) api('/api/study/focus', { method:'POST', body:JSON.stringify({ dateKey:localDateKey(), minutes:current.durationMinutes || 25 }) }).then(({day,streak})=>{setDailyPlan(day);setDailyStreak(streak);}).catch(()=>{});
        }
        notice(current.mode === 'focus' ? 'Focus block complete. Take a short break.' : 'Break complete. Ready for another focus block?');
        return { active: false, mode, seconds: mode === 'focus' ? 25 * 60 : 5 * 60 };
      }
      return { ...current, seconds: current.seconds - 1 };
    }), 1000);
    return () => window.clearInterval(timer);
  }, [focus.active, completedChime]);
  useEffect(() => { if(focus.active&&focus.mode==='focus'&&focus.seconds===25*60) focusBlockLogged.current=false; }, [focus.active,focus.mode,focus.seconds]);
  useEffect(() => {
    if (page !== 'exam' || !exam) return undefined;
    const onKeyDown = event => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
      if (event.key === 'Enter' && event.target.closest('button,a')) return;
      const key = event.key.toLowerCase();
      if (/^[1-4]$/.test(key)) { answerQuestion(Number(key)-1); event.preventDefault(); }
      else if (/^[a-d]$/.test(key)) { answerQuestion(key.charCodeAt(0)-97); event.preventDefault(); }
      else if (key === 'n' || key === 'enter') { event.preventDefault(); if (exam.index === exam.questions.length-1) finishRef.current?.(); else setExam(current=>current?{...current,index:current.index+1}:current); }
      else if (key === 'p' && exam.index > 0) { event.preventDefault(); setExam(current=>current?{...current,index:current.index-1}:current); }
      else if (key === 'r') { event.preventDefault(); setExam(current=>current?{...current,marked:current.marked.includes(current.index)?current.marked.filter(i=>i!==current.index):[...current.marked,current.index]}:current); }
    };
    window.addEventListener('keydown',onKeyDown);
    return () => window.removeEventListener('keydown',onKeyDown);
  }, [page, exam?.id, exam?.index, exam?.questions.length]);
  useEffect(() => {
    if (!dragging) return undefined;
    const move = event => {
      const width=dragging.kind==='board'?510:350, height=dragging.kind==='board'?430:310;
      const next = { x: Math.max(8, Math.min(window.innerWidth - width, event.clientX - dragging.dx)), y: Math.max(8, Math.min(window.innerHeight - height, event.clientY - dragging.dy)) };
      dragging.kind === 'game' ? setGamePosition(next) : dragging.kind === 'music' ? setMusicPosition(next) : setBlackboardPosition(next);
    };
    const up = () => setDragging(null);
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  }, [dragging]);

  const unitsForSubject = subject => [...new Set(bank.filter(q => q.subject === subject).map(q => q.unit).filter(Boolean))];
  const unitsForBuilder = selectedSubjects.flatMap(s => (s === 'Economics' ? economicsUnits : unitsForSubject(s)).map(unit => ({ subject: s, unit })));
  const filteredBank = useMemo(() => bank.filter(q => (filter === 'All' || q.subject === filter)), [bank, filter]);
  const uniqueQuestionCount = useMemo(() => bank.filter(q => selectedSubjects.includes(q.subject) && (!selectedUnits.length || selectedUnits.includes(q.subject + '|' + q.unit))).length, [bank, selectedSubjects, selectedUnits]);
  const localReports = JSON.parse(localStorage.getItem('mocks-arena-reports') || localStorage.getItem('grove-reports') || '[]');
  const reportHistory = accountReports ? [...localReports,...accountReports] : localReports;
  const allAttempted = reportHistory.reduce((n, r) => n + r.attempted, 0);
  const allCorrect = reportHistory.reduce((n, r) => n + r.correct, 0);
  const overallAccuracy = allAttempted ? Math.round(100 * allCorrect / allAttempted) : null;

  function navigate(next) { setPage(next); window.scrollTo({ top: 0, behavior: 'smooth' }); if (next === 'targets' && user && mongoOnline) loadDailyPlan(); }
  function loadMaterials() { if (mongoOnline) api('/api/materials?subject=' + encodeURIComponent(pyqSubject)).then(x => setMaterials(x.materials)).catch(() => {}); }
  function loadDailyPlan() { api('/api/study/today?dateKey='+localDateKey()).then(({day,streak})=>{setDailyPlan(day);setDailyStreak(streak);}).catch(()=>{}); }
  function setAuthField(event) { setAuthForm(current => ({ ...current, [event.target.name]: event.target.value })); }
  async function submitAuth(event) {
    event.preventDefault(); setAuthError('');
    try {
      const response = await api('/api/auth/' + (authMode === 'register' ? 'register' : 'login'), { method: 'POST', body: JSON.stringify(authForm) });
      setUser(response.user); setAuthOpen(false); setAuthForm({ name: '', email: '', password: '' }); api('/api/exams/mine').then(x => setAccountReports(x.reports)).catch(() => setAccountReports(null)); notice('Welcome to Mocks Arena, ' + response.user.name.split(' ')[0] + '.');
    } catch (error) { setAuthError(error.message); }
  }
  async function signOut() { try { await api('/api/auth/logout', { method: 'POST' }); } finally { setUser(null); setAccountReports(null); setPage('home'); } }
  function toggleSubject(subject) { setSelectedSubjects(current => current.includes(subject) ? current.filter(x => x !== subject) : [...current, subject]); setSelectedUnits([]); }
  function toggleUnit(key) { setSelectedUnits(current => { const all=unitsForBuilder.map(x=>x.subject+'|'+x.unit); if (!current.length) return all.filter(x=>x!==key); return current.includes(key) ? current.filter(x=>x!==key) : [...current,key]; }); }

  async function startExam({ title, subjects: examSubjects, units = [], count = questionCount, isTimed = timed }) {
    if (!examSubjects.length) return notice('Choose at least one subject.');
    if (!mongoOnline) return notice('The shared question bank is unavailable. Try again when the database is connected.');
    setSubmitting(true);
    let questions = null, examId = null, duration = Math.max(10, Math.round(count * 1.2));
    if (mongoOnline) {
      try {
        const response = await api('/api/exams/build', { method: 'POST', body: JSON.stringify({ subjects: examSubjects, units, count, durationMinutes: duration }) });
        examId = response.examId; questions = response.questions; duration = response.durationMinutes;
      } catch (error) {
        if (error.message.includes('unique questions')) { setSubmitting(false); return notice(error.message); }
        setSubmitting(false); return notice('Could not load the shared question bank: ' + error.message);
      }
    }
    setExam({ id: examId, title, questions, answers: {}, marked: [], index: 0, timed: isTimed, durationMinutes: duration, remaining: isTimed ? duration * 60 : 0, startedAt: Date.now() });
    setResult(null); setSubmitting(false); navigate('exam');
  }
  function startSubjectMock(subject) {
    const total = bank.filter(q => q.subject === subject).length;
    const desired = Math.min(50, total);
    startExam({ title: subject + ' · CUET subject mock', subjects: [subject], count: desired, isTimed: true });
  }
  function beginCustom() { startExam({ title: selectedSubjects.join(' + ') + ' · custom CUET mock', subjects: selectedSubjects, units: selectedUnits, count: questionCount, isTimed: timed }); }
  function answerQuestion(answer) { setExam(current => ({ ...current, answers: { ...current.answers, [current.index]: answer } })); }
  function jumpQuestion(index) { setExam(current => ({ ...current, index })); }
  function markQuestion() { setExam(current => ({ ...current, marked: current.marked.includes(current.index) ? current.marked.filter(x => x !== current.index) : [...current.marked, current.index] })); }
  function toggleStar(question) {
    const id=String(question?.id||question?._id||''); if(!id)return;
    const next=new Set(starredIds), removing=next.has(id); removing?next.delete(id):next.add(id);
    setStarredIds(next); localStorage.setItem(starredStorageKey(user?.id),JSON.stringify([...next]));
    setStarredQuestions(current=>removing?current.filter(q=>q.id!==id):current.some(q=>q.id===id)?current:[{...question,id},...current]);
    if(user&&mongoOnline) api('/api/questions/'+id+'/star',{method:removing?'DELETE':'POST'}).catch(error=>notice(error.message));
    else if(!removing) notice('Star saved on this device. Sign in to sync it.');
  }
  async function startRevision(mode) {
    const questionIds=mode==='mistakes'?mistakeQuestionIds:[...starredIds];
    if(!user&&!questionIds.length)return notice(mode==='mistakes'?'Finish a mock to build your mistakes drill.':'Star a question to save it here.');
    setSubmitting(true);
    try {
      const data=await api('/api/exams/revision',{method:'POST',body:JSON.stringify({mode,questionIds})});
      setExam({id:data.examId,title:data.title,questions:data.questions,answers:{},marked:[],index:0,timed:true,durationMinutes:data.durationMinutes,remaining:data.durationMinutes*60,startedAt:Date.now()});
      setResult(null); setSubmitting(false); navigate('exam');
    } catch(error) { setSubmitting(false); notice(error.message); }
  }
  async function saveDailyTargets(event) {
    event.preventDefault();
    try { const data=await api('/api/study/today',{method:'PUT',body:JSON.stringify({dateKey:localDateKey(),targetQuestions:Number(dailyPlan.targetQuestions),targetMinutes:Number(dailyPlan.targetMinutes)})}); setDailyPlan(data.day); setDailyStreak(data.streak); notice('Daily targets saved.'); }
    catch(error) { notice(error.message); }
  }
  async function addDailyTask(event) {
    event.preventDefault(); if(!taskDraft.trim())return;
    const text=taskDraft.trim(), tempId='local-'+Date.now(), previous=dailyPlan;
    setDailyPlan(current=>({...current,tasks:[...current.tasks,{taskId:tempId,text,done:false}]})); setTaskDraft('');
    try { const data=await api('/api/study/tasks',{method:'POST',body:JSON.stringify({dateKey:localDateKey(),text})}); setDailyPlan(current=>({...data.day,tasks:data.day.tasks.map(task=>task.text===text&&task.taskId!==tempId?task:task)})); setDailyStreak(data.streak); }
    catch(error) { setDailyPlan(current=>({...current,tasks:current.tasks.filter(task=>task.taskId!==tempId)})); setTaskDraft(text); notice(error.message); }
  }
  async function toggleDailyTask(task) {
    const previousDone=task.done, nextDone=!previousDone;
    setDailyPlan(current=>({...current,tasks:current.tasks.map(item=>item.taskId===task.taskId?{...item,done:nextDone}:item)}));
    try { const data=await api('/api/study/tasks/'+task.taskId,{method:'PATCH',body:JSON.stringify({dateKey:localDateKey(),done:nextDone})}); setDailyPlan(data.day); setDailyStreak(data.streak); }
    catch(error) { setDailyPlan(current=>({...current,tasks:current.tasks.map(item=>item.taskId===task.taskId?{...item,done:previousDone}:item)})); notice(error.message); }
  }
  async function finishExam() {
    if (!exam || submitting) return;
    setSubmitting(true);
    let review;
    if (exam.id) {
      try {
        const response = await api('/api/exams/' + exam.id + '/submit', { method: 'POST', body: JSON.stringify({ answers: exam.answers, studyDateKey:localDateKey(), elapsedSeconds:Math.max(0,Math.round((Date.now()-exam.startedAt)/1000)) }) });
        review = response.result.review.map(item => ({ ...item, options: item.options, answer: item.answer, chosen: item.chosen }));
      } catch (error) { notice('Could not save this report to MongoDB: ' + error.message); setSubmitting(false); return; }
    } else {
      review = exam.questions.map((q, index) => { const chosen = exam.answers[index] ?? null, status = chosen === null ? 'skipped' : chosen === q.answer ? 'correct' : 'wrong'; return { index, prompt: q.prompt, options: q.options, chosen, answer: q.answer, explanation: q.explanation, subject: q.subject, unit: q.unit, chapter: q.chapter, status, points: status === 'correct' ? 5 : status === 'wrong' ? -1 : 0 }; });
    }
    const correct = review.filter(q => q.status === 'correct').length, wrong = review.filter(q => q.status === 'wrong').length, skipped = review.length - correct - wrong, attempted = correct + wrong;
    const bySubject = {};
    review.forEach(q => { bySubject[q.subject] ||= { correct: 0, wrong: 0, skipped: 0 }; bySubject[q.subject][q.status]++; });
    const summary = { title: exam.title, total: review.length, correct, wrong, skipped, attempted, accuracy: attempted ? Math.round(correct / attempted * 100) : 0, score: correct * 5 - wrong, maxScore: review.length * 5, bySubject, review, elapsed: Math.max(0, Math.round((Date.now() - exam.startedAt) / 1000)), date: Date.now() };
    if (exam.id) { setAccountReports(current => [summary, ...(current || [])].slice(0, 100)); api('/api/community').then(x => setCommunity(x.activity || [])).catch(() => {}); }
    else { const old = JSON.parse(localStorage.getItem('mocks-arena-reports') || '[]'); localStorage.setItem('mocks-arena-reports', JSON.stringify([summary, ...old].slice(0, 50))); }
    setResult(summary); setExam(null); setReviewFilter('all'); setSubmitting(false); navigate('results');
  }
  finishRef.current = finishExam;
  function formatTime(seconds) { return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0'); }
  function playHitSound() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      const context = hitSound || new AudioContextClass();
      if (!hitSound) setHitSound(context);
      if (context.state === 'suspended') context.resume();
      const oscillator = context.createOscillator(), gain = context.createGain();
      oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(720, context.currentTime); oscillator.frequency.exponentialRampToValueAtTime(380, context.currentTime + 0.075);
      gain.gain.setValueAtTime(0.12, context.currentTime); gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + 0.085);
      oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.09);
    } catch { /* Audio is optional when the browser has no Web Audio support. */ }
  }

  function playFocusChime() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      const context = new AudioContextClass();
      [660, 880, 1100].forEach((frequency, index) => {
        const oscillator = context.createOscillator(), gain = context.createGain(), start = context.currentTime + index * 0.18;
        oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(frequency, start);
        gain.gain.setValueAtTime(0.001, start); gain.gain.exponentialRampToValueAtTime(0.15, start + 0.03); gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
        oscillator.connect(gain); gain.connect(context.destination); oscillator.start(start); oscillator.stop(start + 0.46);
      });
      window.setTimeout(() => context.close(), 1200);
    } catch { /* Keep the timer usable if the browser blocks audio. */ }
  }

  const navItems = [['home', '⌂', 'Overview'], ['practice', '▤', 'Mock practice'], ['pyq', '▦', 'Chapter PYQs'], ['materials', '▧', 'Study materials'], ['builder', '⊞', 'Mock studio'], ['progress', '⌁', 'My progress'], ['targets', '◎', 'Daily plan'], ['review', '☆', 'Revision loop'], ['chill', '☾', 'Quiet corner']];
  const pageLabel = { home: 'Overview', practice: 'Mock practice', pyq: 'Chapter PYQs', materials:'Study materials', builder: 'Mock studio', progress: 'My progress', targets:'Daily plan', review:'Revision loop', admin: 'Admin desk', exam: 'Exam session', results: 'Performance report', chill: 'Quiet corner' };
  const reports = reportHistory;
  const questionsForPyq = bank.filter(q => q.subject === pyqSubject && (pyqUnit === 'All units' || q.unit === pyqUnit));
  const pyqChapters = [...new Set(questionsForPyq.map(q => q.chapter))];
  const currentQuestion = exam?.questions[exam.index];
  const mistakeQuestions = reports.flatMap(report=>(report.review||[]).filter(q=>q.status==='wrong'||q.status==='skipped').map(q=>({...q,reportTitle:report.title,reportDate:report.date})));
  const mistakeQuestionIds = [...new Set(mistakeQuestions.map(q=>q.questionId).filter(Boolean))];
  const starredList = [...new Map([...starredQuestions,...bank.filter(q=>starredIds.has(String(q.id||q._id)))].map(q=>[String(q.id||q._id),q])).values()];
  const chapterAccuracy = {};
  for (const report of reports) for (const q of report.review||[]) {
    if (!q.chapter || (q.status!=='correct'&&q.status!=='wrong')) continue;
    const key=q.subject+'|'+q.chapter, row=chapterAccuracy[key]||={subject:q.subject,chapter:q.chapter,correct:0,wrong:0}; row[q.status]++;
  }
  function weakestChapter(subject) { const row=Object.values(chapterAccuracy).filter(item=>item.subject===subject&&(item.correct+item.wrong)>=2).sort((a,b)=>a.correct/(a.correct+a.wrong)-b.correct/(b.correct+b.wrong))[0]; return row?{...row,accuracy:Math.round(row.correct/(row.correct+row.wrong)*100)}:null; }

  function renderReview(report) {
    const shown = report.review.filter(q => reviewFilter === 'all' || q.status === reviewFilter);
    return shown.length ? shown.map(q => <article className="review-card" key={q.questionId || q.index}>
      <div className="review-top"><span className={'result-status ' + q.status}>{q.status === 'wrong' ? 'INCORRECT' : q.status.toUpperCase()}</span><span className="review-number">QUESTION {String(q.index + 1).padStart(2, '0')}</span><b className={'points ' + q.status}>{q.points > 0 ? '+' : ''}{q.points}</b></div>
      <h3 className="review-question">{q.prompt}</h3>
      <div className="review-meta">{q.subject} <span>·</span> {q.unit} <span>·</span> {q.chapter}</div>
      <div className="review-answers"><div><small>YOUR ANSWER</small><p>{q.chosen === null ? 'Not answered' : q.options[q.chosen]}</p></div><div><small>CORRECT ANSWER</small><p>{q.options[q.answer]}</p></div></div>
      <p className="explanation"><b>Why:</b> {q.explanation}</p>{q.source && <small className="review-source">{q.isPyq && 'PYQ · '}Source: {q.source}{q.year && <> · {q.year}</>}{safeExternalUrl(q.sourceUrl) && <> · <a href={safeExternalUrl(q.sourceUrl)} target="_blank" rel="noreferrer">Open source ↗</a></>}</small>}
    </article>) : <div className="empty-state">No questions in this filter.</div>;
  }

  return <div className="app-shell">
    <aside className="sidebar"><a className="brand" href="#home" onClick={e => { e.preventDefault(); navigate('home'); }}><span className="brand-mark">M</span><span>Mocks<span className="brand-accent">Arena</span><small>COMMUNITY MOCK PLATFORM</small></span></a><div className="side-label">YOUR WORKSPACE</div><nav className="side-nav">{navItems.map(([id, icon, title]) => <button key={id} className={page === id ? 'selected' : ''} onClick={() => navigate(id)}><span>{icon}</span>{title}</button>)}{['moderator', 'admin', 'superadmin'].includes(user?.role) && <button className={page === 'admin' ? 'selected' : ''} onClick={() => navigate('admin')}><span>⚙</span>Admin desk</button>}</nav><div className="sidebar-foot"><div className="side-quote"><span>ARENA NOTE</span><p>Make room for focus. Leave room to grow.</p></div>{user ? <button className="user-chip" onClick={signOut}><span className="user-avatar">{user.name?.[0]?.toUpperCase() || 'S'}</span><span><b>{user.name}</b><small>{user.role === 'superadmin' ? 'Super Admin · sign out' : user.role === 'admin' ? 'Administrator · sign out' : user.role === 'moderator' ? 'Moderator · sign out' : 'Student · sign out'}</small></span><span className="signout">↗</span></button> : <button className="user-chip" onClick={() => setAuthOpen(true)}><span className="user-avatar">✳</span><span><b>Join Mocks Arena</b><small>Sign in or create an account</small></span><span className="signout">→</span></button>}</div></aside>
    <main className="main-area"><header className="topbar"><div className="breadcrumbs">MOCKS ARENA <span>/</span> <b>{pageLabel[page] || page}</b></div><div className="top-actions"><span className="db-status"><i className={mongoOnline ? 'online' : ''}></i>{mongoOnline ? 'SYNCED' : 'LOCAL PREVIEW'}</span>{showFocusInNav && focus.active && <button className="nav-focus-timer" title="Open Quiet Corner" onClick={() => navigate('chill')}>◷ {formatTime(focus.seconds)}</button>}<button className="tool-launch" title="Open aim trainer" onClick={() => setGameOpen(true)}>◎</button><button className="tool-launch" title="Open mini blackboard" onClick={() => setBlackboardOpen(true)}>▱</button><button className="tool-launch" title="Open music player" onClick={() => setMusicOpen(true)}>♫</button><button className="tool-launch" title="Toggle light and dark theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? '◐' : '◑'}</button>{!user && <button className="btn btn-quiet" onClick={() => setAuthOpen(true)}>Sign in</button>}</div></header>
      {page === 'home' && <section>
        <div className="hero"><div><div className="eyebrow">A PLACE TO PRACTISE, TOGETHER</div><h1>Your study space,<br />your pace.</h1><p>Past questions, focused mock papers and a quiet corner to reset. All in one place.</p><button className="btn" onClick={() => navigate('practice')}>Explore practice <span>↗</span></button></div><div className="hero-art"><span className="sun-disc"></span><span className="hero-sprout">✳</span><span className="hero-caption">GROW AT YOUR PACE</span></div></div>
        <div className="metric-grid"><Metric label="QUESTIONS ATTEMPTED" value={allAttempted} glyph="⌁" /><Metric label="OVERALL ACCURACY" value={overallAccuracy === null ? '—' : overallAccuracy + '%'} glyph="◎" /><Metric label="MOCKS COMPLETED" value={reports.length} glyph="▤" /><Metric label="QUESTION BANK" value={bank.length} glyph="▦" /></div>
        <div className="section-heading"><div><h2>Pick up a subject</h2><p>One useful question is a good place to start.</p></div><button className="text-link" onClick={() => navigate('pyq')}>Browse chapters →</button></div>
        <div className="subject-cards">{subjects.slice(0, 4).map(s => <button className="subject-card" key={s} onClick={() => { setPyqSubject(s); setPyqUnit('All units'); navigate('pyq'); }}><span className="subject-symbol">{subjectIcon[s]}</span><b>{s}</b><small>{bank.filter(q => q.subject === s).length} questions</small><span className="subject-arrow">↗</span></button>)}</div>
        <div className="section-heading"><div><h2>Community activity</h2><p>Real mock completions and resources shared by learners.</p></div><span className="micro-label">LIVE FROM DATABASE</span></div><div className="panel"><div className="panel-title"><h3>Recent activity</h3><span className="micro-label">LATEST</span></div>{!mongoOnline?<div className="empty-state">Connect the shared database to load community activity.</div>:community.length?community.map((item,index)=><Activity key={index} name={item.name} note={item.message} avatar={item.kind==='mock'?'◎':'↗'} time={new Date(item.date).toLocaleString()} />):<div className="empty-state">No community activity yet. Finish a mock or share a study resource to get things started.</div>}</div>
      </section>}
      {page === 'practice' && <section><PageHeading eyebrow="PRACTICE LIBRARY" title="Choose a mock." text="CUET-style timing, optional subject combinations and a detailed report." action={<button className="btn" onClick={() => navigate('builder')}>Build a combination ↗</button>} /><div className="filter-row"><button className={'filter-chip '+(filter==='All'?'active':'')} onClick={() => setFilter('All')}>All subjects</button>{subjects.map(s => <button key={s} className={'filter-chip '+(filter===s?'active':'')} onClick={() => setFilter(s)}>{s}</button>)}</div><div className="mock-list">{subjects.filter(s => filter==='All' || filter===s).map(s => <article className="mock-card" key={s}><span className="mock-icon">{subjectIcon[s]}</span><div className="mock-copy"><b>{s} · CUET subject practice</b><small>{bank.filter(q => q.subject===s).length} unique questions <span>·</span> +5 / −1 marking</small>{weakestChapter(s)&&<small className="weak-chapter">Weakest chapter · {weakestChapter(s).chapter} ({weakestChapter(s).accuracy}%)</small>}</div><span className="difficulty-pill">ADVANCED</span><button className="btn btn-outline" disabled={submitting || bank.filter(q => q.subject===s).length < 5} onClick={() => startSubjectMock(s)}>{submitting?'Preparing…':'Start mock →'}</button></article>)}</div><div className="notice-card"><span>✳</span><p><b>CUET-style paper setup</b><br />Select optional subjects in Mock studio. Papers use 50 questions and a 60-minute timer when the bank has enough unique questions. Questions never repeat inside one paper.</p><button className="text-link" onClick={() => navigate('builder')}>Open studio →</button></div></section>}
      {page === 'pyq' && <section><PageHeading eyebrow="CHAPTER-WISE PRACTICE" title="Past question library." text="Choose a subject, a unit, and a chapter to begin." /><div className="filter-row">{subjects.map(s => <button key={s} className={'filter-chip '+(pyqSubject===s?'active':'')} onClick={() => { setPyqSubject(s); setPyqUnit('All units'); }}>{s}</button>)}</div><div className="filter-row unit-filter">{(pyqSubject==='Economics' ? economicsUnits : unitsForSubject(pyqSubject)).length ? ['All units', ...(pyqSubject==='Economics' ? economicsUnits : unitsForSubject(pyqSubject))].map(u => <button key={u} className={'filter-chip '+(pyqUnit===u?'active':'')} onClick={() => setPyqUnit(u)}>{u}</button>) : <span className="micro-label">Unit list expands as questions are added</span>}</div><div className="chapter-grid">{pyqChapters.map(ch => { const q=questionsForPyq.find(x => x.chapter===ch); return <article className="chapter-card" key={ch}><div className="chapter-top"><span className="mock-icon">{subjectIcon[pyqSubject]}</span><span className="difficulty-pill">{q?.difficulty || 'HARD'}</span></div><h3>{ch}</h3><p>{q?.unit} <span>·</span> {questionsForPyq.filter(x => x.chapter===ch).length} questions</p><button className="text-link" onClick={() => startExam({ title: ch+' · chapter practice', subjects:[pyqSubject], units:[pyqSubject+'|'+q.unit], count:Math.min(10,bank.filter(x => x.subject===pyqSubject&&x.unit===q.unit).length), isTimed:false })}>Practice chapter →</button></article>; })}</div>{!pyqChapters.length&&<div className="empty-state">No questions are in this chapter yet. Ask an admin to add some.</div>}{false&&materials.length>0&&<><div className="section-heading"><div><h2>Study materials</h2><p>Shared notes and resources for {pyqSubject}.</p></div></div><div className="mock-list">{materials.map(m=><a className="mock-card material-card" href={m.fileUrl || m.url} target="_blank" rel="noreferrer" key={m._id}><span className="mock-icon">↗</span><div className="mock-copy"><b>{m.title}</b><small>{m.unit} · {m.kind}</small></div><span className="text-link">Open resource →</span></a>)}</div></>}</section>}
      {page === 'materials' && <Suspense fallback={<PageLoading label="Opening the materials library"/>}><StudyMaterials /></Suspense>}
      {page === 'builder' && <section><PageHeading eyebrow="YOUR PAPER, YOUR MIX" title="Mock studio." text="Select optional subjects, choose units, then set a paper length." /><div className="builder-layout"><div className="panel builder-panel"><div className="panel-title"><div><h3>Subject combination</h3><p>Select any subjects you want in this paper.</p></div><span className="micro-label">OPTIONAL COMBO</span></div><div className="subject-selector">{subjects.map(s=><label key={s} className={'subject-choice '+(selectedSubjects.includes(s)?'checked':'')}><input type="checkbox" checked={selectedSubjects.includes(s)} onChange={()=>toggleSubject(s)} /><span>{subjectIcon[s]}</span>{s}</label>)}</div><div className="section-heading compact"><div><h3>Units to include</h3><p>Leave all checked to include every selected unit.</p></div><button className="text-link" onClick={() => setSelectedUnits([])}>Use all</button></div><div className="unit-selector">{unitsForBuilder.map(({subject:s,unit})=>{const key=s+'|'+unit;return <label key={key}><input type="checkbox" checked={!selectedUnits.length||selectedUnits.includes(key)} onChange={()=>toggleUnit(key)} />{s} <span>·</span> {unit}</label>})}</div><div className="builder-settings"><label>QUESTIONS<select value={questionCount} onChange={e=>setQuestionCount(Number(e.target.value))}>{[10,20,30,40,50,75,100].map(n=><option key={n} value={n}>{n} questions</option>)}</select></label><label>TIME LIMIT<select value={timed?'60':'0'} onChange={e=>setTimed(e.target.value!=='0')}><option value="60">60 minutes · CUET style</option><option value="0">Untimed practice</option></select></label></div><p className={'bank-hint '+(uniqueQuestionCount<questionCount?'warning':'')}>{uniqueQuestionCount} unique questions match these selections. {uniqueQuestionCount<questionCount?'Add questions in Admin desk or lower the question count.':'No question will appear twice in this paper.'}</p></div><aside className="panel preview-panel"><div className="eyebrow">PAPER PREVIEW</div><h2>{selectedSubjects.length?selectedSubjects.join(' + '):'Choose subjects'}</h2><div className="preview-number">{questionCount}<small>questions</small></div><div className="preview-line"><span>Available unique questions</span><b>{uniqueQuestionCount}</b></div><div className="preview-line"><span>Duration</span><b>{timed?'60 min':'Untimed'}</b></div><div className="preview-line"><span>Scoring</span><b>+5 / −1</b></div><div className="preview-line"><span>Question level</span><b>Hard / advanced</b></div><button className="btn full" disabled={submitting||uniqueQuestionCount<questionCount||!selectedSubjects.length} onClick={beginCustom}>{submitting?'Preparing paper…':'Start CUET mock →'}</button><small className="preview-foot">Mock starts only when enough unique questions exist.</small></aside></div></section>}
      {page === 'progress' && <section><PageHeading eyebrow="YOUR PRACTICE, MADE VISIBLE" title="Progress & history." text="Reports are saved to this browser. Sign in to attach future sessions to your account." action={<button className="btn btn-outline" onClick={() => { const a=document.createElement('a'),blob=new Blob([JSON.stringify(reports,null,2)],{type:'application/json'});a.href=URL.createObjectURL(blob);a.download='study-mocks-arena-reports.json';a.click();URL.revokeObjectURL(a.href); }}>Export results</button>} /><div className="metric-grid"><Metric label="QUESTIONS ATTEMPTED" value={allAttempted} glyph="⌁" /><Metric label="OVERALL ACCURACY" value={overallAccuracy===null?'—':overallAccuracy+'%'} glyph="◎" /><Metric label="CORRECT ANSWERS" value={allCorrect} glyph="✓" /><Metric label="SESSIONS FINISHED" value={reports.length} glyph="▤" /></div><Suspense fallback={<PageLoading label="Loading your syllabus progress"/>}><SyllabusTracker user={user} /></Suspense><div className="section-heading"><div><h2>Recent reports</h2><p>Open a mock to review each answer and explanation.</p></div></div><div className="mock-list">{reports.length?reports.map((r,i)=><article className="mock-card" key={r.date+'-'+i}><span className="mock-icon">◎</span><div className="mock-copy"><b>{r.title}</b><small>{new Date(r.date).toLocaleString()} <span>·</span> {r.total} questions</small></div><strong>{r.accuracy}%</strong><span className="tag-score">{r.score}/{r.maxScore}</span></article>):<div className="empty-state">Your mock reports will appear here.</div>}</div></section>}
      {page === 'targets' && <section><PageHeading eyebrow="YOUR DAILY RHYTHM" title="A plan you can keep." text="Set small targets, check off the day, and keep your streak moving." />{!user?<div className="panel goal-login"><h2>Save your plan across devices.</h2><p className="body-muted">Sign in to sync goals, tasks, and your study streak with your account.</p><button className="btn" onClick={()=>setAuthOpen(true)}>Sign in or register</button></div>:<><div className="goal-summary-grid"><article className="panel streak-card"><span className="streak-flame">✦</span><div><small>CURRENT STREAK</small><b>{dailyStreak} {dailyStreak===1?'day':'days'}</b><p>Complete a study session or a daily task to keep it going.</p></div></article><article className="panel goal-progress-card"><div><small>QUESTIONS</small><b>{dailyPlan.questionsDone} / {dailyPlan.targetQuestions}</b></div><div className="result-progress"><span style={{width:Math.min(100,Math.round(dailyPlan.questionsDone/Math.max(1,dailyPlan.targetQuestions)*100))+'%'}} /></div></article><article className="panel goal-progress-card"><div><small>FOCUS TIME</small><b>{dailyPlan.minutesDone} / {dailyPlan.targetMinutes} min</b></div><div className="result-progress"><span style={{width:Math.min(100,Math.round(dailyPlan.minutesDone/Math.max(1,dailyPlan.targetMinutes)*100))+'%'}} /></div></article></div><div className="daily-layout"><form className="panel daily-target-form" onSubmit={saveDailyTargets}><div className="panel-title"><div><h3>Daily targets</h3><p>Keep them realistic. You can adjust them any day.</p></div><span className="micro-label">TODAY</span></div><label>Questions to attempt<input type="number" min="1" max="500" value={dailyPlan.targetQuestions} onChange={e=>setDailyPlan(current=>({...current,targetQuestions:e.target.value}))} /></label><label>Focus minutes<input type="number" min="5" max="1440" value={dailyPlan.targetMinutes} onChange={e=>setDailyPlan(current=>({...current,targetMinutes:e.target.value}))} /></label><button className="btn">Save targets</button></form><div className="panel today-tasks"><div className="panel-title"><div><h3>Things you’ve done today</h3><p>Mock attempts update question and focus totals automatically.</p></div><span className="micro-label">{dailyPlan.tasks.filter(task=>task.done).length} DONE</span></div><div className="task-list">{dailyPlan.tasks.map(task=><label className={task.done?'task-done':''} key={task.taskId}><input type="checkbox" checked={task.done} onChange={()=>toggleDailyTask(task)} /><span>{task.text}</span></label>)}</div><form className="task-add-form" onSubmit={addDailyTask}><input value={taskDraft} maxLength="120" onChange={e=>setTaskDraft(e.target.value)} placeholder="Add a study task for today" /><button className="btn btn-small">Add</button></form>{!dailyPlan.tasks.length&&<p className="empty-note">Add a task, then check it off when you’ve done it.</p>}</div></div></>}</section>}
      {page === 'review' && <section><PageHeading eyebrow="SMART REVISION LOOP" title="Turn misses into momentum." text="Mistakes, skips, and tricky questions stay in one place for focused review." /><div className="revision-actions"><article className="panel revision-action"><span className="revision-icon">↻</span><h2>Mistakes-only drill</h2><p>Every wrong or skipped question from your saved mock sessions, deduplicated into one focused paper.</p><button className="btn" disabled={submitting||(!user&&!mistakeQuestionIds.length)} onClick={()=>startRevision('mistakes')}>Drill {user?'all saved mistakes':mistakeQuestionIds.length+' saved'} →</button></article><article className="panel revision-action"><span className="revision-icon">★</span><h2>Starred questions</h2><p>Keep tricky numericals and concepts at hand, then run them as a practice set.</p><button className="btn btn-outline" disabled={submitting||(!user&&!starredIds.size)} onClick={()=>startRevision('starred')}>Practice {starredList.length||starredIds.size} starred →</button></article></div><div className="section-heading"><div><h2>Questions to revisit</h2><p>Wrong and skipped answers from recent sessions.</p></div></div><div className="mock-list">{mistakeQuestions.length?mistakeQuestions.map((q,i)=><article className="mock-card revision-row" key={(q.questionId||q.index)+'-'+q.reportDate+'-'+i}><span className={'result-status '+q.status}>{q.status==='wrong'?'WRONG':'SKIPPED'}</span><div className="mock-copy"><b>{q.prompt}</b><small>{q.subject} · {q.chapter} · {q.reportTitle}</small></div><button className="text-link" onClick={()=>navigate('progress')}>Review report ↗</button></article>):<div className="empty-state">No mistakes saved yet. Finish a mock and your misses will collect here.</div>}</div><div className="section-heading"><div><h2>Starred questions</h2><p>Save any question with the star while you’re in a mock.</p></div></div><div className="mock-list">{starredList.length?starredList.map(q=><article className="mock-card revision-row" key={q.id||q._id}><span className="mock-icon">★</span><div className="mock-copy"><b>{q.prompt}</b><small>{q.subject} · {q.unit} · {q.chapter}</small></div><button className="text-link" onClick={()=>toggleStar(q)}>Remove star</button></article>):<div className="empty-state">Star a question during a mock to build your personal review list.</div>}</div></section>}      {page === 'exam' && exam && currentQuestion && <section><PageHeading eyebrow="EXAM SESSION" title={exam.title} text={(exam.timed?'Timed CUET-style paper':'Untimed practice')+' · '+exam.questions.length+' questions · '+(exam.timed?exam.durationMinutes+' minutes · ':'')+' +5 / −1'} action={<button className="btn btn-quiet" onClick={() => { if(confirm('Leave this mock? Your answers will not be submitted.')) { setExam(null); navigate('practice'); } }}>Leave mock</button>} /><div className="exam-toolbar"><div className="timer-chip"><small>TIME LEFT</small><b>{exam.timed?formatTime(exam.remaining):'UNTIMED'}</b></div><div className="question-map">{exam.questions.map((q,i)=><button key={q.id||q._id||i} className={(i===exam.index?'current ':'')+(exam.answers[i]!==undefined?'answered ':'')+(exam.marked.includes(i)?'marked':'')} onClick={()=>jumpQuestion(i)}>{i+1}</button>)}</div><button className="btn btn-quiet" onClick={()=>setBlackboardOpen(true)}>▱ Blackboard</button><button className="btn" onClick={finishExam} disabled={submitting}>{submitting?'Submitting…':'Submit mock'}</button></div><article className="exam-question"><div className="exam-meta"><span>QUESTION {String(exam.index+1).padStart(2,'0')} / {exam.questions.length}</span><span>{currentQuestion.subject} <i>·</i> {currentQuestion.unit}</span><span className="difficulty-pill">{currentQuestion.difficulty||'HARD'}</span><button className={'star-toggle '+(starredIds.has(String(currentQuestion.id||currentQuestion._id))?'is-starred':'')} title={starredIds.has(String(currentQuestion.id||currentQuestion._id))?'Remove star':'Star this question'} onClick={()=>toggleStar(currentQuestion)}>{starredIds.has(String(currentQuestion.id||currentQuestion._id))?'★':'☆'}</button></div><h2>{currentQuestion.prompt}</h2><div className="answer-options">{currentQuestion.options.map((option,i)=><button key={i} className={'answer-option '+(exam.answers[exam.index]===i?'selected':'')} onClick={()=>answerQuestion(i)}><span>{String.fromCharCode(65+i)}</span>{option}</button>)}</div><div className="exam-bottom"><button className="btn btn-quiet" disabled={exam.index===0} onClick={()=>jumpQuestion(exam.index-1)}>← Previous</button><button className={'btn '+(exam.marked.includes(exam.index)?'btn-marked':'btn-quiet')} onClick={()=>setExam(e=>({...e,marked:e.marked.includes(e.index)?e.marked.filter(i=>i!==e.index):[...e.marked,e.index]}))}>{exam.marked.includes(exam.index)?'★ Marked for review':'☆ Mark for review'}</button><button className="btn" onClick={()=>exam.index===exam.questions.length-1?finishExam():jumpQuestion(exam.index+1)}>{exam.index===exam.questions.length-1?'Finish paper →':'Save & next →'}</button></div><small className="keyboard-hint">Shortcuts: 1–4 or A–D answer · N / Enter next · P previous · R mark for review</small></article></section>}
      {page === 'results' && result && <section><PageHeading eyebrow="SESSION COMPLETE" title="Performance report." text={new Date(result.date).toLocaleString()} action={<button className="btn btn-outline" onClick={()=>navigate('practice')}>Back to practice</button>} /><div className="result-hero"><div className="score-ring" style={{'--score':Math.max(0,Math.min(100,Math.round(result.score/result.maxScore*100)))+'%'}}><div><b>{Math.max(0,Math.round(result.score/result.maxScore*100))}%</b><small>OF MAX SCORE</small></div></div><div className="result-headline"><div className="eyebrow">{result.accuracy>=85?'EXAM READY':result.accuracy>=65?'BUILDING MOMENTUM':'ROOM TO GROW'}</div><h2>{result.title}</h2><p>{result.correct} correct <span>·</span> {result.wrong} incorrect <span>·</span> {result.skipped} skipped</p><div className="result-progress"><span style={{width:(result.total?result.correct/result.total*100:0)+'%'}}></span></div></div></div><div className="result-metrics"><ResultMetric label="NET SCORE" value={result.score+' / '+result.maxScore}/><ResultMetric label="ACCURACY" value={result.accuracy+'%'}/><ResultMetric label="ATTEMPTED" value={result.attempted+' / '+result.total}/><ResultMetric label="TIME USED" value={Math.floor(result.elapsed/60)+'m '+result.elapsed%60+'s'}/></div><div className="section-heading"><div><h2>Subject breakdown</h2><p>Accuracy uses attempted questions, excluding skips.</p></div></div><div className="subject-breakdown">{Object.entries(result.bySubject).map(([s,totals])=>{const n=totals.correct+totals.wrong,p=n?Math.round(totals.correct/n*100):0;return <article key={s}><small>{s.toUpperCase()}</small><b>{p}%</b><p>{totals.correct} correct · {totals.wrong} wrong · {totals.skipped} skipped</p><div className="result-progress"><span style={{width:p+'%'}}></span></div></article>})}</div><div className="section-heading"><div><h2>Question review</h2><p>Correct choices and explanations are separated below each prompt.</p></div></div><div className="filter-row">{[['all','All questions'],['correct','Correct'],['wrong','Incorrect'],['skipped','Skipped']].map(([id,label])=><button key={id} className={'filter-chip '+(reviewFilter===id?'active':'')} onClick={()=>setReviewFilter(id)}>{label}</button>)}</div><div className="review-list">{renderReview(result)}</div></section>}
      {page === 'admin' && canAccessAdmin && <Suspense fallback={<PageLoading label="Loading Admin Desk"/>}><AdminDesk user={user} onQuestionAdded={q => setBank(current => [{ ...q, id: q._id, o: q.options, a: q.answer, x: q.explanation }, ...current])} onQuestionUpdated={q => setBank(current => current.map(item => item._id === q._id ? { ...q, id:q._id, o:q.options, a:q.answer, x:q.explanation } : item))} onQuestionRemoved={id => setBank(current => current.filter(q => (q.id || q._id) !== id))} onMaterialAdded={m => setMaterials(current => [m, ...current])} onMaterialRemoved={id => setMaterials(current => current.filter(m => m._id !== id))} /></Suspense>}
      {page === 'admin' && !canAccessAdmin && <section><PageHeading eyebrow="RESTRICTED AREA" title="Admin desk." text={user ? 'Your account does not have an admin or moderator role.' : 'Sign in to access the staff workspace.'} /><button className="btn" onClick={() => setAuthOpen(true)}>{user ? 'Switch account' : 'Sign in'}</button></section>}
      {page === 'chill' && <section><PageHeading eyebrow="THE QUIET CORNER" title="Make a little room." text="A flexible focus timer and a calm place to reset." /><div className="chill-hero"><div><span className="eyebrow">A SOFTER STUDY DESK</span><h2>Focus, breathe, repeat.</h2><p>Choose a focus length, start when you’re ready, and let the timer handle the rest.</p></div><div className="moon">☾</div></div><div className="chill-grid"><div className="panel focus-panel"><div className="panel-title"><h3>Focus timer</h3><span className="micro-label">{focus.active ? 'IN SESSION' : 'READY WHEN YOU ARE'}</span></div><div className="focus-display"><b>{formatTime(focus.seconds)}</b><small>{focus.mode === 'focus' ? 'FOCUS SESSION' : 'SHORT BREAK'}</small></div><div className="focus-presets">{[15,25,45,60].map(minutes => <button key={minutes} className={'filter-chip ' + (customFocusMinutes === minutes ? 'active' : '')} disabled={focus.active} onClick={() => { setCustomFocusMinutes(minutes); setFocus({ active:false, mode:'focus', seconds:minutes*60, durationMinutes:minutes }); }}>{minutes} min</button>)}<label className="custom-focus">Custom <input aria-label="Custom focus minutes" type="number" min="1" max="180" value={customFocusMinutes} disabled={focus.active} onChange={event => { const value = Math.max(1, Math.min(180, Number(event.target.value) || 1)); setCustomFocusMinutes(value); setFocus(current => current.active ? current : { ...current, mode:'focus', seconds:value*60, durationMinutes:value }); }} /> min</label></div><div className="button-row"><button className="btn" onClick={() => { if (!focus.active) { focusBlockLogged.current = false; setFocus(current => ({ ...current, mode:'focus', durationMinutes:customFocusMinutes, seconds:current.mode === 'focus' && current.seconds > 0 ? current.seconds : customFocusMinutes*60, active:true })); } else setFocus(current => ({ ...current, active:false })); }}>{focus.active ? 'Pause timer' : focus.mode === 'break' ? 'Start focus' : focus.seconds !== customFocusMinutes*60 && focus.seconds > 0 ? 'Resume timer' : 'Start focus'}</button><button className="btn btn-quiet" onClick={() => setFocus({ active:false, mode:'focus', seconds:customFocusMinutes*60, durationMinutes:customFocusMinutes })}>Reset</button></div><div className="focus-preferences"><label><input type="checkbox" checked={showFocusInNav} onChange={event => { setShowFocusInNav(event.target.checked); localStorage.setItem('mocks-arena-focus-nav', String(event.target.checked)); }} /> Show timer in navbar while running</label><label><input type="checkbox" checked={completedChime} onChange={event => { setCompletedChime(event.target.checked); localStorage.setItem('mocks-arena-focus-chime', String(event.target.checked)); }} /> Play a chime when the timer ends</label><label><input type="checkbox" checked={musicWidgetEnabled} onChange={event=>{setMusicWidgetEnabled(event.target.checked);localStorage.setItem('mocks-arena-music-widget',String(event.target.checked));}} /> Show music mini-widget when the player is hidden</label></div></div><div className="panel"><div className="panel-title"><h3>Desk tools</h3><span className="micro-label">FLOATING WINDOWS</span></div><p className="body-muted">Drag the title bar to place these beside your notes.</p><div className="button-row"><button className="btn btn-outline" onClick={() => setGameOpen(true)}>◎ Open aim trainer</button><button className="btn btn-outline" onClick={() => setMusicOpen(true)}>♫ Open music player</button></div></div></div></section>}
    </main>
    {blackboardOpen&&<FloatingWindow title="Mini blackboard · scratchpad" position={blackboardPosition} kind="board" setDragging={setDragging} onClose={()=>setBlackboardOpen(false)}><MiniBlackboard /></FloatingWindow>}{gameOpen&&<FloatingWindow title="Reflex trainer" position={gamePosition} kind="game" setDragging={setDragging} onClose={()=>setGameOpen(false)}><div className="window-stat"><span>20 SECOND ROUND</span><b>{aim.hits} HITS <i>·</i> BEST {aim.best}</b></div><div className="aim-field"><button className="aim-target" style={{left:aim.target.x+'%',top:aim.target.y+'%'}} disabled={!aim.active} onClick={()=>{playHitSound();setAim(a=>({...a,hits:a.hits+1,target:{x:Math.random()*88,y:Math.random()*72}}));}}></button></div><div className="window-foot"><small>{aim.active?aim.time+' seconds left':'A tiny reset for your eyes and hands.'}</small><button className="btn btn-small" disabled={aim.active} onClick={()=>setAim(a=>({...a,active:true,time:20,hits:0}))}>{aim.active?'Playing…':'Start round'}</button></div></FloatingWindow>}
    {selectedMusicTrack&&<audio ref={audioRef} key={selectedMusicTrack._id} src={selectedMusicTrack.streamUrl} loop={musicLoop} onPlay={()=>setMusicPlaying(true)} onPause={()=>setMusicPlaying(false)} onEnded={()=>setMusicPlaying(false)} />}
    {musicOpen&&<FloatingWindow title="Study music" position={musicPosition} kind="music" setDragging={setDragging} onHide={()=>setMusicOpen(false)} onClose={()=>{audioRef.current?.pause();setMusicPlaying(false);setSelectedMusicTrack(null);setMusicOpen(false);}}><div className="music-tabs"><button className={musicTab === 'library' ? 'active' : ''} onClick={() => setMusicTab('library')}>Inbuilt music</button><button className={musicTab === 'youtube' ? 'active' : ''} onClick={() => setMusicTab('youtube')}>YouTube</button></div>{musicTab === 'library' ? <><div className="music-presets">{[['lofi','Lofi'],['other','Other']].map(([key,label])=><button key={key} className={'btn btn-quiet btn-small ' + (musicCategory === key ? 'active' : '')} onClick={() => setMusicCategory(key)}>{label}</button>)}</div><div className="music-track-choices">{musicTracks.filter(track => track.category === musicCategory).map(track=><button key={track._id} className={'music-track-choice ' + (selectedMusicTrack?._id === track._id ? 'selected' : '')} onClick={() => setSelectedMusicTrack(track)}><span className="track-glyph">♫</span><span><b>{track.title}</b><small>{track.category === 'lofi' ? 'Lo-fi focus audio' : 'Ambient study audio'}</small></span></button>)}</div>{selectedMusicTrack ? <div className="music-now-playing"><div className="music-current"><span><b>{selectedMusicTrack.title}</b><small>{musicPlaying ? 'Now playing' : 'Ready to play'}</small></span><button className="btn btn-quiet btn-small" onClick={()=>{if(musicPlaying){audioRef.current?.pause();}else audioRef.current?.play().catch(()=>{});}}>{musicPlaying?'Pause':'Play'}</button></div><div className="music-controls"><label>Volume<input aria-label="Music volume" type="range" min="0" max="1" step="0.01" value={musicVolume} onChange={event => setMusicVolume(Number(event.target.value))}/><b>{Math.round(musicVolume*100)}%</b></label><label className="loop-toggle"><input type="checkbox" checked={musicLoop} onChange={event=>setMusicLoop(event.target.checked)}/> Loop track</label></div></div> : <div className="playlist-frame"><div><span>♫</span><p>{musicTracks.length ? 'Choose a track to listen.' : 'No inbuilt tracks yet. An admin can add music in Admin Desk.'}</p></div></div>}</> : <><form className="playlist-form" onSubmit={e=>{e.preventDefault();const src=playlistEmbed(playlistUrl);if(src)setPlaylist(src);else notice('Paste a valid YouTube or YouTube Music playlist link.');}}><input value={playlistUrl} onChange={e=>setPlaylistUrl(e.target.value)} placeholder="Paste a YouTube or YouTube Music link"/><button className="btn btn-small">Open</button></form><div className="playlist-frame">{playlist?<iframe title="YouTube music playlist" src={playlist} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" loading="lazy" />:<div><span>♫</span><p>Open your YouTube or YouTube Music playlist here.</p><small>Your playlist stays in the YouTube tab.</small></div>}</div><div className="saved-playlists"><button className="text-link" onClick={()=>{if(!playlistUrl)return notice('Add a playlist URL first.');const name=prompt('Name this saved playlist');if(!name)return;const next=[...savedPlaylists,{name,url:playlistUrl}];setSavedPlaylists(next);localStorage.setItem('mocks-arena-playlists',JSON.stringify(next));}}>＋ Save link</button>{savedPlaylists.map((p,i)=><button key={i} onClick={()=>{setPlaylistUrl(p.url);const src=playlistEmbed(p.url);if(src)setPlaylist(src)}}>{p.name}</button>)}</div></>}</FloatingWindow>}
    {!musicOpen&&selectedMusicTrack&&musicWidgetEnabled&&<div className="music-mini-widget"><span className={musicPlaying?'music-pulse':''}>♫</span><div><b>{selectedMusicTrack.title}</b><small>{musicPlaying?'Playing in background':'Paused'}</small></div><button title={musicPlaying?'Pause music':'Resume music'} onClick={()=>musicPlaying?audioRef.current?.pause():audioRef.current?.play().catch(()=>{})}>{musicPlaying?'Ⅱ':'▶'}</button><button title="Open music player" onClick={()=>setMusicOpen(true)}>↗</button><button title="Stop and close music" onClick={()=>{audioRef.current?.pause();setMusicPlaying(false);setSelectedMusicTrack(null);}}>×</button></div>}
    {authOpen&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setAuthOpen(false)}}><section className="auth-modal"><button className="modal-close" onClick={()=>setAuthOpen(false)}>×</button><span className="brand-mark">M</span><div className="eyebrow">WELCOME TO MOCKS ARENA</div><h2>{authMode==='login'?'Sign in to your desk.':'Make a place of your own.'}</h2><p className="body-muted">Your practice history stays with your account.</p><div className="oauth-grid">{[['google','Google'],['reddit','Reddit'],['discord','Discord']].map(([id,label])=><a key={id} className={'oauth-button '+(!oauth[id]?'disabled':'')} href={oauth[id]?'/api/auth/'+id:undefined} onClick={e=>{if(!oauth[id]){e.preventDefault();setAuthError('Ask the site admin to configure '+label+' OAuth credentials.');}}}>{label}</a>)}</div><div className="or-divider"><span>OR WITH EMAIL</span></div><form onSubmit={submitAuth} className="auth-form">{authMode==='register'&&<label>Your name<input name="name" autoComplete="name" value={authForm.name} onChange={setAuthField} required minLength="2" /></label>}<label>Email<input name="email" type="email" autoComplete="email" value={authForm.email} onChange={setAuthField} required /></label><label>Password<input name="password" type="password" autoComplete={authMode==='register'?'new-password':'current-password'} minLength="8" value={authForm.password} onChange={setAuthField} required /></label>{authError&&<p className="form-error">{authError}</p>}<button className="btn full">{authMode==='register'?'Create account':'Sign in with email'}</button></form><button className="text-link auth-switch" onClick={()=>{setAuthMode(authMode==='login'?'register':'login');setAuthError('');}}>{authMode==='login'?"New here? Create an account":"Already have an account? Sign in"}</button><small className="auth-note">Email accounts require the MongoDB API to be configured.</small></section></div>}
    {toast&&<div className="toast">{toast}</div>}
  </div>;
}

function Metric({label,value,glyph}) { return <article className="metric-card"><span className="metric-glyph">{glyph}</span><div><b>{value}</b><small>{label}</small></div></article>; }
function ResultMetric({label,value}) { return <article className="result-metric"><small>{label}</small><b>{value}</b></article>; }
function Activity({name,note,avatar,time}) { return <div className="activity"><span>{avatar}</span><p><b>{name}</b> {note}<small>{time}</small></p></div>; }
function PageHeading({eyebrow,title,text,action}) { return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{text}</p></div>{action}</div>; }
function PageLoading({label}) { return <div className="page-load-state" role="status"><span className="loading-orb"/><b>{label}</b><div className="page-load-line"/></div>; }
function FloatingWindow({title,position,kind,setDragging,onClose,onHide=onClose,children}) { return <section className={'floating-window '+kind+'-window'} style={{left:position.x,top:position.y}}><header className="floating-head" onPointerDown={event=>{if(event.target.closest('button'))return;const rect=event.currentTarget.closest('.floating-window').getBoundingClientRect();setDragging({kind,dx:event.clientX-rect.left,dy:event.clientY-rect.top});}}><b>{title}</b><div><button onClick={onHide}>Hide</button><button onClick={onClose}>×</button></div></header><div className="floating-body">{children}</div></section>; }
function MiniBlackboard() {
  const canvasRef=useRef(null), drawing=useRef(false), history=useRef([]), [color,setColor]=useState('#f4f0dc'), [width,setWidth]=useState(5);
  const point=event=>{const canvas=canvasRef.current,rect=canvas.getBoundingClientRect();return{x:(event.clientX-rect.left)*canvas.width/rect.width,y:(event.clientY-rect.top)*canvas.height/rect.height};};
  function start(event){const canvas=canvasRef.current;history.current.push(canvas.toDataURL());if(history.current.length>30)history.current.shift();canvas.setPointerCapture(event.pointerId);const ctx=canvas.getContext('2d'),p=point(event);drawing.current=true;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap='round';ctx.lineJoin='round';}
  function draw(event){if(!drawing.current)return;const p=point(event),ctx=canvasRef.current.getContext('2d');ctx.lineTo(p.x,p.y);ctx.stroke();}
  function finish(){drawing.current=false;}
  function clear(){const canvas=canvasRef.current;history.current.push(canvas.toDataURL());canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);}
  function undo(){const data=history.current.pop();if(!data)return;const image=new Image();image.onload=()=>{const canvas=canvasRef.current;canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);canvas.getContext('2d').drawImage(image,0,0);};image.src=data;}
  return <div className="board-tools"><div className="board-toolbar"><div className="marker-colors">{[['#f4f0dc','Warm white'],['#a7d8ff','Blue'],['#f4a8ae','Rose'],['#f1d27a','Gold']].map(([value,label])=><button key={value} className={color===value?'selected':''} style={{'--marker-color':value}} aria-label={label} title={label} onClick={()=>setColor(value)} />)}</div><label className="marker-size">Marker <input type="range" min="2" max="13" value={width} onChange={e=>setWidth(Number(e.target.value))}/></label><button className="btn btn-quiet btn-small" onClick={undo}>Undo</button><button className="btn btn-quiet btn-small" onClick={clear}>Clear</button></div><div className="slate-frame"><div className="slate-surface"><canvas ref={canvasRef} width="960" height="560" onPointerDown={start} onPointerMove={draw} onPointerUp={finish} onPointerCancel={finish} aria-label="Draw on the mini blackboard" /></div></div><small className="board-caption">The board stays open over your mock. Clear it at any time.</small></div>;
}
function playlistEmbed(raw) { try { const u=new URL(raw),host=u.hostname.toLowerCase(); if(['youtube.com','www.youtube.com','music.youtube.com','m.youtube.com','youtu.be','www.youtu.be'].includes(host)){const short=host.endsWith('youtu.be'),id=u.searchParams.get('v')||(short?u.pathname.slice(1):''),list=u.searchParams.get('list');if(id)return 'https://www.youtube.com/embed/'+encodeURIComponent(id)+(list?'?list='+encodeURIComponent(list):'');if(list)return 'https://www.youtube.com/embed/videoseries?list='+encodeURIComponent(list);if(host==='music.youtube.com')return 'https://www.youtube.com'+u.pathname+u.search;} } catch {} return null; }

export default App;
