import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import passport from 'passport';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { z } from 'zod';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { User, Question, Material, Exam, StudyDay, QuestionStar } from './models.js';
import { legacySampleFingerprints } from './legacySampleFingerprints.js';

const app = express();
const port = Number(process.env.PORT || 4000);
const mongoUri = process.env.MONGODB_URI;
const origin = process.env.APP_ORIGIN || 'http://localhost:5173';
if (process.env.NODE_ENV === 'production' && mongoUri && !process.env.SESSION_SECRET) throw new Error('Set SESSION_SECRET before starting Mocks Arena in production.');
const admins = new Set((process.env.ADMIN_EMAILS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
let mongoConnection;
async function connectMongo() {
  if (!mongoUri) throw new Error('MongoDB is not configured. Add MONGODB_URI to the deployment environment.');
  if (mongoose.connection.readyState === 1) return;
  mongoConnection ||= mongoose.connect(mongoUri).then(async () => {
    await Question.deleteMany({ fingerprint: { $in: legacySampleFingerprints } });
    if (admins.size) await User.updateMany({ email: { $in: [...admins] } }, { $set: { role: 'admin' } });
  }).catch(error => { mongoConnection = undefined; throw error; });
  await mongoConnection;
}
app.use(async (_req, res, next) => {
  if (!mongoUri || mongoose.connection.readyState === 1) return next();
  try { await connectMongo(); next(); }
  catch (error) { console.error('MongoDB connection failed:', error.message); res.status(503).json({ error:'Database is unavailable. Check MONGODB_URI and database network access.' }); }
});
app.use(session({
  name: 'mocksarena.sid',
  secret: process.env.SESSION_SECRET || 'local-development-secret-change-before-deploying',
  resave: false,
  saveUninitialized: false,
  store: mongoUri ? MongoStore.create({ mongoUrl: mongoUri, collectionName: 'sessions', ttl: 60 * 60 * 24 * 14 }) : undefined,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 1000 * 60 * 60 * 24 * 14 },
}));
app.use(passport.initialize());
app.use(passport.session());
passport.serializeUser((user, done) => done(null, user.id));
passport.deserializeUser(async (id, done) => { try { done(null, await User.findById(id)); } catch (e) { done(e); } });

const ready = (req, res, next) => mongoose.connection.readyState === 1 ? next() : res.status(503).json({ error: 'MongoDB is not connected. Add MONGODB_URI to .env and restart the server.' });
const safeUser = user => ({ id: user.id, name: user.name, email: user.email || '', avatar: user.avatar || '', role: user.role });
const isAdmin = (req, res, next) => req.isAuthenticated?.() && req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Admin access required.' });
const requireUser = (req, res, next) => req.isAuthenticated?.() && req.user ? next() : res.status(401).json({ error: 'Sign in to sync your study progress.' });
const isDateKey = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0,10) === value;
const getStudyDay = (userId, dateKey) => StudyDay.findOneAndUpdate({ userId, dateKey }, { $setOnInsert: { targetQuestions: 20, targetMinutes: 60, questionsDone: 0, minutesDone: 0, tasks: [] } }, { upsert: true, new: true, setDefaultsOnInsert: true });
function previousDateKey(dateKey) { const date = new Date(dateKey + 'T00:00:00Z'); date.setUTCDate(date.getUTCDate() - 1); return date.toISOString().slice(0, 10); }
async function getStreak(userId, dateKey) {
  const days = await StudyDay.find({ userId, dateKey:{ $lte:dateKey }, $or: [{ questionsDone: { $gt: 0 } }, { minutesDone: { $gt: 0 } }, { tasks: { $elemMatch: { done: true } } }] }).sort({ dateKey: -1 }).limit(500).select('dateKey').lean();
  const active = new Set(days.map(day => day.dateKey));
  let cursor = active.has(dateKey) ? dateKey : previousDateKey(dateKey), streak = 0;
  while (active.has(cursor) && streak < 500) { streak++; cursor = previousDateKey(cursor); }
  return streak;
}

async function oauthUser(provider, profile, done) {
  try {
    const providerId = String(profile.id);
    // Only use provider-verified email addresses for account matching. Reddit
    // does not return an email for the identity scope, so it always gets its
    // own provider-linked account unless the provider ID already exists.
    const email = profile.emailVerified ? (profile.emails?.[0]?.value || '').trim().toLowerCase() : '';
    let user = await User.findOne({ providers: { $elemMatch: { provider, providerId } } });
    if (!user && email) user = await User.findOne({ email });
    if (!user) user = new User({ name: profile.displayName || profile.username || provider, email: email || undefined, avatar: profile.photos?.[0]?.value || '' });
    if (!user.providers.some(x => x.provider === provider && x.providerId === providerId)) user.providers.push({ provider, providerId });
    if (email && !user.email) user.email = email;
    if (user.email && admins.has(user.email)) user.role = 'admin';
    await user.save();
    done(null, user);
  } catch (error) { done(error); }
}

const oauthConfigured = {
  google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_CALLBACK_URL),
  discord: Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET && process.env.DISCORD_CALLBACK_URL),
  reddit: Boolean(process.env.REDDIT_CLIENT_ID && process.env.REDDIT_CLIENT_SECRET && process.env.REDDIT_CALLBACK_URL),
};

app.get('/api/health', (_req, res) => res.json({ ok: true, database: mongoose.connection.readyState === 1 ? 'connected' : 'offline', oauth: oauthConfigured }));
app.get('/api/auth/me', (req, res) => res.json({ user: req.isAuthenticated?.() ? safeUser(req.user) : null }));
app.post('/api/auth/register', ready, async (req, res, next) => {
  try {
    const body = z.object({ name: z.string().trim().min(2).max(60), email: z.string().trim().email().max(254), password: z.string().min(8).max(128) }).parse(req.body);
    const email = body.email.toLowerCase();
    if (await User.exists({ email })) return res.status(409).json({ error: 'An account with that email already exists.' });
    const user = await User.create({ name: body.name, email, passwordHash: await bcrypt.hash(body.password, 12), role: admins.has(email) ? 'admin' : 'student' });
    req.login(user, error => error ? next(error) : res.status(201).json({ user: safeUser(user) }));
  } catch (error) { error.name === 'ZodError' ? res.status(400).json({ error: error.issues[0].message }) : next(error); }
});
app.post('/api/auth/login', ready, async (req, res, next) => {
  try {
    const body = z.object({ email: z.string().email(), password: z.string().min(1) }).parse(req.body);
    const user = await User.findOne({ email: body.email.toLowerCase() });
    if (!user?.passwordHash || !await bcrypt.compare(body.password, user.passwordHash)) return res.status(401).json({ error: 'Email or password is incorrect.' });
    req.login(user, error => error ? next(error) : res.json({ user: safeUser(user) }));
  } catch (error) { error.name === 'ZodError' ? res.status(400).json({ error: error.issues[0].message }) : next(error); }
});
app.post('/api/auth/logout', (req, res, next) => req.logout(error => error ? next(error) : req.session.destroy(() => res.clearCookie('mocksarena.sid').json({ ok: true }))));
const providers = {
  google: { authorize:'https://accounts.google.com/o/oauth2/v2/auth', token:'https://oauth2.googleapis.com/token', user:'https://openidconnect.googleapis.com/v1/userinfo', scope:'openid profile email' },
  discord: { authorize:'https://discord.com/oauth2/authorize', token:'https://discord.com/api/oauth2/token', user:'https://discord.com/api/users/@me', scope:'identify email' },
  reddit: { authorize:'https://www.reddit.com/api/v1/authorize', token:'https://www.reddit.com/api/v1/access_token', user:'https://oauth.reddit.com/api/v1/me', scope:'identity' },
};
const envPrefix = { google:'GOOGLE', discord:'DISCORD', reddit:'REDDIT' };
function oauthCredentials(provider) {
  const prefix = envPrefix[provider];
  return { id:process.env[prefix+'_CLIENT_ID'], secret:process.env[prefix+'_CLIENT_SECRET'], callback:process.env[prefix+'_CALLBACK_URL'] };
}
for (const provider of Object.keys(providers)) {
  app.get('/api/auth/' + provider, async (req, res) => {
    const config = oauthCredentials(provider);
    if (!oauthConfigured[provider] || !config.callback) return res.status(501).json({ error:provider+' sign-in is not configured. Add its OAuth credentials to .env.' });
    const state = randomBytes(24).toString('hex');
    req.session.oauthStates ||= {};
    req.session.oauthStates[provider] = state;
    await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
    const url = new URL(providers[provider].authorize);
    url.searchParams.set('client_id', config.id);
    url.searchParams.set('redirect_uri', config.callback);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', providers[provider].scope);
    url.searchParams.set('state', state);
    if (provider === 'reddit') url.searchParams.set('duration', 'temporary');
    res.redirect(url.toString());
  });
  app.get('/api/auth/' + provider + '/callback', async (req, res, next) => {
    try {
      if (req.query.error) return res.redirect(origin + '/?auth=error&provider=' + encodeURIComponent(provider));
      const expected = req.session.oauthStates?.[provider];
      delete req.session.oauthStates?.[provider];
      if (!expected || req.query.state !== expected || typeof req.query.code !== 'string') return res.status(400).send('OAuth state validation failed. Please try signing in again.');
      if (provider === 'discord' && req.query.iss !== 'https://discord.com') return res.status(400).send('OAuth issuer validation failed. Please try signing in again.');
      const config = oauthCredentials(provider), form = new URLSearchParams({ grant_type:'authorization_code', code:req.query.code, redirect_uri:config.callback });
      if (provider !== 'reddit') { form.set('client_id',config.id); form.set('client_secret',config.secret); }
      const tokenResponse = await fetch(providers[provider].token, { method:'POST', headers:{ 'Content-Type':'application/x-www-form-urlencoded', ...(provider === 'reddit' ? { Authorization:'Basic '+Buffer.from(config.id+':'+config.secret).toString('base64'), 'User-Agent':'MocksArena/1.0' } : {}) }, body:form });
      const token = await tokenResponse.json();
      if (!tokenResponse.ok || !token.access_token) throw new Error('The '+provider+' token exchange failed. Check its callback URL and client credentials.');
      const profileResponse = await fetch(providers[provider].user, { headers:{ Authorization:'Bearer '+token.access_token, ...(provider === 'reddit' ? { 'User-Agent':'MocksArena/1.0' } : {}) } });
      const raw = await profileResponse.json();
      if (!profileResponse.ok) throw new Error('Could not read your '+provider+' account profile.');
      const profile = provider === 'google'
        ? { id:raw.sub, displayName:raw.name, emailVerified:raw.email_verified === true, emails:raw.email?[{value:raw.email}]:[], photos:raw.picture?[{value:raw.picture}]:[] }
        : provider === 'discord'
          ? { id:raw.id, displayName:raw.global_name||raw.username, emailVerified:raw.verified === true, emails:raw.email?[{value:raw.email}]:[], photos:raw.avatar?[{value:'https://cdn.discordapp.com/avatars/'+raw.id+'/'+raw.avatar+'.png'}]:[] }
          : { id:raw.id, username:raw.name, displayName:raw.name, emailVerified:false, emails:[], photos:[] };
      const user = await new Promise((resolve, reject) => oauthUser(provider, profile, (error, value) => error ? reject(error) : resolve(value)));
      req.login(user, error => error ? next(error) : res.redirect(origin + '/?auth=success'));
    } catch (error) {
      console.error(provider + ' OAuth failed:', error.message);
      res.redirect(origin + '/?auth=error&provider=' + encodeURIComponent(provider));
    }
  });
}

app.get('/api/questions', ready, async (req, res) => {
  const query = {};
  if (req.query.subject) query.subject = req.query.subject;
  if (req.query.unit) query.unit = req.query.unit;
  if (req.query.chapter) query.chapter = req.query.chapter;
  const questions = await Question.find(query).select('subject unit chapter prompt options difficulty year source sourceUrl isPyq').sort({ subject: 1, unit: 1, chapter: 1 }).limit(Math.min(Number(req.query.limit) || 200, 500)).lean();
  res.json({ questions });
});
app.get('/api/community', ready, async (_req, res) => {
  const [exams, materials] = await Promise.all([
    Exam.find({ submittedAt: { $ne: null } }).sort({ submittedAt: -1 }).limit(20).populate('userId', 'name').select('title result submittedAt userId').lean(),
    Material.find().sort({ createdAt: -1 }).limit(20).populate('createdBy', 'name').select('title subject createdAt createdBy').lean(),
  ]);
  const activity = [
    ...exams.map(x => ({ kind: 'mock', name: x.userId?.name || 'A learner', message: `finished ${x.title || 'a mock'} · ${x.result?.accuracy ?? 0}% accuracy`, date: x.submittedAt })),
    ...materials.map(x => ({ kind: 'material', name: x.createdBy?.name || 'A learner', message: `shared ${x.title}${x.subject ? ` for ${x.subject}` : ''}`, date: x.createdAt })),
  ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 12);
  res.json({ activity });
});
app.get('/api/materials', ready, async (req, res) => {
  const filter = {};
  if (req.query.subject) filter.subject = req.query.subject;
  res.json({ materials: await Material.find(filter).sort({ createdAt: -1 }).limit(100).lean() });
});
app.get('/api/exams/mine', ready, async (req, res) => {
  if (!req.isAuthenticated?.()) return res.status(401).json({ error:'Sign in to view account-linked sessions.' });
  const sessions = await Exam.find({ userId:req.user._id, submittedAt:{ $ne:null } }).sort({ submittedAt:-1 }).limit(100).select('title result submittedAt').lean();
  res.json({ reports:sessions.map(session => ({ ...session.result, date:session.submittedAt?.getTime?.() || Date.now() })) });
});

app.get('/api/study/today', ready, requireUser, async (req, res) => {
  const dateKey = req.query.dateKey;
  if (!isDateKey(dateKey)) return res.status(400).json({ error: 'Send today as a YYYY-MM-DD date.' });
  const day = await getStudyDay(req.user._id, dateKey);
  res.json({ day, streak: await getStreak(req.user._id, dateKey) });
});
app.put('/api/study/today', ready, requireUser, async (req, res) => {
  const parsed = z.object({ dateKey:z.string().regex(/^\d{4}-\d{2}-\d{2}$/), targetQuestions:z.number().int().min(1).max(500), targetMinutes:z.number().int().min(5).max(1440) }).safeParse(req.body);
  if (!parsed.success || !isDateKey(parsed.data?.dateKey)) return res.status(400).json({ error: parsed.success ? 'Invalid study date.' : parsed.error.issues[0].message });
  const { dateKey, targetQuestions, targetMinutes } = parsed.data;
  const day = await StudyDay.findOneAndUpdate({ userId:req.user._id, dateKey }, { $set:{ targetQuestions, targetMinutes }, $setOnInsert:{ questionsDone:0, minutesDone:0, tasks:[] } }, { upsert:true, new:true, setDefaultsOnInsert:true });
  res.json({ day, streak:await getStreak(req.user._id, dateKey) });
});
app.post('/api/study/tasks', ready, requireUser, async (req, res) => {
  const parsed = z.object({ dateKey:z.string().regex(/^\d{4}-\d{2}-\d{2}$/), text:z.string().trim().min(2).max(120) }).safeParse(req.body);
  if (!parsed.success || !isDateKey(parsed.data?.dateKey)) return res.status(400).json({ error: parsed.success ? 'Invalid study date.' : parsed.error.issues[0].message });
  const day = await getStudyDay(req.user._id, parsed.data.dateKey);
  day.tasks.push({ taskId:randomBytes(12).toString('hex'), text:parsed.data.text });
  await day.save();
  res.status(201).json({ day, streak:await getStreak(req.user._id, parsed.data.dateKey) });
});
app.post('/api/study/focus', ready, requireUser, async (req, res) => {
  const parsed = z.object({ dateKey:z.string().regex(/^\d{4}-\d{2}-\d{2}$/), minutes:z.number().int().min(1).max(180) }).safeParse(req.body);
  if (!parsed.success || !isDateKey(parsed.data?.dateKey)) return res.status(400).json({ error: parsed.success ? 'Invalid study date.' : parsed.error.issues[0].message });
  const { dateKey, minutes }=parsed.data;
  const day=await StudyDay.findOneAndUpdate({ userId:req.user._id,dateKey },{ $inc:{minutesDone:minutes},$setOnInsert:{targetQuestions:20,targetMinutes:60,questionsDone:0,tasks:[]} },{upsert:true,new:true,setDefaultsOnInsert:true});
  res.json({day,streak:await getStreak(req.user._id,dateKey)});
});
app.patch('/api/study/tasks/:taskId', ready, requireUser, async (req, res) => {
  const parsed = z.object({ dateKey:z.string().regex(/^\d{4}-\d{2}-\d{2}$/), done:z.boolean() }).safeParse(req.body);
  if (!parsed.success || !isDateKey(parsed.data?.dateKey)) return res.status(400).json({ error: parsed.success ? 'Invalid study date.' : parsed.error.issues[0].message });
  const { dateKey, done } = parsed.data;
  const update = await StudyDay.updateOne({ userId:req.user._id, dateKey, 'tasks.taskId':req.params.taskId }, { $set:{ 'tasks.$.done':done, 'tasks.$.completedAt':done ? new Date() : null } });
  if (!update.matchedCount) return res.status(404).json({ error:'That task is no longer on today’s plan.' });
  const day = await StudyDay.findOne({ userId:req.user._id, dateKey });
  res.json({ day, streak:await getStreak(req.user._id, dateKey) });
});

app.get('/api/questions/starred', ready, requireUser, async (req, res) => {
  const stars = await QuestionStar.find({ userId:req.user._id }).sort({ createdAt:-1 }).populate({ path:'questionId', select:'subject unit chapter prompt options difficulty year source sourceUrl isPyq' }).lean();
  res.json({ questions:stars.filter(x=>x.questionId).map(x=>({ ...x.questionId, id:String(x.questionId._id), starredAt:x.createdAt })) });
});
app.post('/api/questions/:id/star', ready, requireUser, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id) || !await Question.exists({ _id:req.params.id })) return res.status(404).json({ error:'Question not found.' });
  await QuestionStar.updateOne({ userId:req.user._id, questionId:req.params.id }, { $setOnInsert:{ userId:req.user._id, questionId:req.params.id } }, { upsert:true });
  res.status(201).json({ starred:true });
});
app.delete('/api/questions/:id/star', ready, requireUser, async (req, res) => {
  await QuestionStar.deleteOne({ userId:req.user._id, questionId:req.params.id });
  res.json({ starred:false });
});

app.post('/api/exams/revision', ready, async (req, res) => {
  const parsed = z.object({ mode:z.enum(['mistakes','starred']), questionIds:z.array(z.string()).max(10000).optional() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error:parsed.error.issues[0].message });
  const { mode } = parsed.data;
  let questionIds = [];
  if (mode === 'mistakes' && req.isAuthenticated?.()) {
    const rows = await Exam.aggregate([
      { $match:{ userId:req.user._id, submittedAt:{ $ne:null } } },
      { $unwind:'$result.review' },
      { $match:{ 'result.review.status':{ $in:['wrong','skipped'] }, 'result.review.questionId':{ $type:'string' } } },
      { $group:{ _id:'$result.review.questionId' } },
    ]);
    questionIds = rows.map(row=>row._id);
  } else if (mode === 'starred' && req.isAuthenticated?.()) {
    questionIds = (await QuestionStar.find({ userId:req.user._id }).distinct('questionId')).map(String);
  }
  questionIds = [...new Set([...questionIds,...(parsed.data.questionIds || [])])];
  if (!questionIds.length) return res.status(404).json({ error:mode==='mistakes'?'No wrong or skipped questions are saved yet.':'You have no starred questions yet.' });
  const questions = await Question.find({ _id:{ $in:questionIds } }).lean();
  if (!questions.length) return res.status(404).json({ error:'Those questions are no longer available in the bank.' });
  const title = mode==='mistakes' ? 'Mistakes-only revision' : 'Starred questions revision';
  const exam = await Exam.create({ userId:req.user?._id, title, questionKeys:questions.map(q=>String(q._id)), answers:{} });
  res.status(201).json({ examId:exam.id, title, durationMinutes:Math.max(10,Math.round(questions.length*1.2)), questions:questions.map(q=>({ id:String(q._id),subject:q.subject,unit:q.unit,chapter:q.chapter,prompt:q.prompt,options:q.options,difficulty:q.difficulty,year:q.year,source:q.source,sourceUrl:q.sourceUrl,isPyq:q.isPyq })) });
});

app.post('/api/exams/build', ready, async (req, res) => {
  const schema = z.object({ subjects: z.array(z.string().min(1)).min(1).max(8), units: z.array(z.string()).default([]), count: z.number().int().min(5).max(100).default(50), durationMinutes: z.number().int().min(10).max(180).default(60) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const { subjects, units, count, durationMinutes } = parsed.data;
  const query = { subject: { $in: subjects } };
  if (units.length) query.$or = units.map(value => { const [subject, unit] = value.split('|'); return { subject, unit }; });
  const available = await Question.countDocuments(query);
  if (available < count) return res.status(409).json({ error: 'This selection has ' + available + ' unique questions. Add more questions in the admin bank or choose a smaller paper.', availableCount: available });
  const questions = await Question.aggregate([{ $match: query }, { $sample: { size: count } }]);
  const exam = await Exam.create({ userId: req.user?._id, title: subjects.length === 1 ? subjects[0] + ' CUET mock' : subjects.join(' + ') + ' combination mock', questionKeys: questions.map(q => String(q._id)), answers: {} });
  res.status(201).json({ examId: exam.id, title: exam.title, durationMinutes, questions: questions.map(q => ({ id: String(q._id), subject: q.subject, unit: q.unit, chapter: q.chapter, prompt: q.prompt, options: q.options, difficulty: q.difficulty, year: q.year, source: q.source, sourceUrl: q.sourceUrl, isPyq: q.isPyq })) });
});
app.post('/api/exams/:id/submit', ready, async (req, res) => {
  const exam = await Exam.findById(req.params.id);
  if (!exam || (exam.userId && String(exam.userId) !== String(req.user?._id))) return res.status(404).json({ error: 'Exam session not found.' });
  if (exam.result) return res.json({ result: exam.result });
  const answers = req.body.answers || {};
  const questions = await Question.find({ _id: { $in: exam.questionKeys } }).lean();
  const byId = new Map(questions.map(q => [String(q._id), q]));
  const review = exam.questionKeys.map((id, index) => {
    const q = byId.get(id), chosen = Number.isInteger(answers[index]) ? answers[index] : null;
    const status = chosen === null ? 'skipped' : chosen === q.answer ? 'correct' : 'wrong';
    return { index, questionId: id, prompt: q.prompt, options: q.options, chosen, answer: q.answer, explanation: q.explanation, subject: q.subject, unit: q.unit, chapter: q.chapter, source: q.source, sourceUrl: q.sourceUrl, year: q.year, isPyq: q.isPyq, status, points: status === 'correct' ? 5 : status === 'wrong' ? -1 : 0 };
  });
  const correct = review.filter(x => x.status === 'correct').length, wrong = review.filter(x => x.status === 'wrong').length, skipped = review.length - correct - wrong, attempted = correct + wrong;
  const subjects = {};
  for (const item of review) { const row = subjects[item.subject] ||= { correct: 0, wrong: 0, skipped: 0 }; row[item.status]++; }
  const result = { title: exam.title, total: review.length, correct, wrong, skipped, attempted, accuracy: attempted ? Math.round(correct / attempted * 100) : 0, score: correct * 5 - wrong, maxScore: review.length * 5, subjects, review };
  exam.answers = answers; exam.result = result; exam.submittedAt = new Date(); await exam.save();
  if (exam.userId && req.user?._id && String(exam.userId) === String(req.user._id) && isDateKey(req.body.studyDateKey)) {
    const minutes = Math.max(0, Math.min(180, Math.floor((Number(req.body.elapsedSeconds) || 0) / 60)));
    await StudyDay.findOneAndUpdate({ userId:exam.userId, dateKey:req.body.studyDateKey }, { $inc:{ questionsDone:attempted, minutesDone:minutes }, $setOnInsert:{ targetQuestions:20, targetMinutes:60, tasks:[] } }, { upsert:true, new:true, setDefaultsOnInsert:true });
  }
  res.json({ result });
});

app.get('/api/admin/questions', ready, isAdmin, async (_req, res) => res.json({ questions: await Question.find().sort({ updatedAt: -1 }).limit(500).lean() }));
app.post('/api/admin/questions', ready, isAdmin, async (req, res) => {
  const schema = z.object({ subject:z.string().min(2),unit:z.string().min(2),chapter:z.string().min(2),prompt:z.string().min(10),options:z.array(z.string().min(1)).length(4),answer:z.number().int().min(0).max(3),explanation:z.string().min(5),difficulty:z.enum(['Medium','Hard','Expert']).default('Hard'),year:z.string().optional(),source:z.string().max(160).default('Mocks Arena original practice question'),sourceUrl:z.string().url().optional(),isPyq:z.boolean().default(false) });
  const p = schema.safeParse(req.body); if (!p.success) return res.status(400).json({ error:p.error.issues[0].message });
  const fingerprint = createHash('sha256').update(p.data.prompt.trim().toLowerCase()).digest('hex');
  try { res.status(201).json({ question: await Question.create({ ...p.data, fingerprint, createdBy:req.user._id }) }); }
  catch (e) { if (e.code === 11000) return res.status(409).json({ error:'A question with the same prompt already exists.' }); throw e; }
});
app.delete('/api/admin/questions/:id', ready, isAdmin, async (req, res) => { await Question.findByIdAndDelete(req.params.id); res.json({ ok:true }); });
app.post('/api/admin/materials', ready, isAdmin, async (req, res) => {
  const p = z.object({ title:z.string().min(3),description:z.string().max(1000).optional(),subject:z.string().optional(),unit:z.string().optional(),kind:z.enum(['notes','video','link','pdf']).default('notes'),url:z.string().url() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error:p.error.issues[0].message });
  res.status(201).json({ material:await Material.create({ ...p.data,createdBy:req.user._id }) });
});

const dirname = path.dirname(fileURLToPath(import.meta.url));
if (!process.env.VERCEL) {
  app.use(express.static(path.resolve(dirname, '../dist')));
  app.get('*', (req, res, next) => req.path.startsWith('/api/') ? next() : res.sendFile(path.resolve(dirname, '../dist/index.html')));
}
app.use((err, _req, res, _next) => { console.error(err); res.status(500).json({ error: process.env.NODE_ENV === 'production' ? 'Server error.' : err.message }); });

if (!process.env.VERCEL) app.listen(port, async () => {
  console.log('Mocks Arena API listening on :' + port);
  if (!mongoUri) return console.warn('MongoDB is not configured. Copy .env.example to .env to enable accounts and the shared question bank.');
});

export default app;
