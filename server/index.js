import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import passport from 'passport';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { z } from 'zod';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { User, Question, Material, Exam, StudyDay, QuestionStar, RoleInvite, SyllabusProgress, MusicTrack, RequestCounter } from './models.js';
import { legacySampleFingerprints } from './legacySampleFingerprints.js';

const app = express();
const httpUrl = z.string().trim().max(2048).url().refine(value => ['http:','https:'].includes(new URL(value).protocol), 'URL must use HTTP or HTTPS.');
const port = Number(process.env.PORT || 4000);
const mongoUri = process.env.MONGODB_URI;
const origin = process.env.APP_ORIGIN || 'http://localhost:5173';
const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
const sessionSecret = process.env.SESSION_SECRET || 'local-development-secret-change-before-deploying';
if (isProduction && !mongoUri) throw new Error('Set MONGODB_URI before starting Mocks Arena in production.');
if (isProduction && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.trim().length < 32 || /replace-with|change-before-deploying/i.test(process.env.SESSION_SECRET))) throw new Error('Set a unique random SESSION_SECRET of at least 32 characters in production.');
if (isProduction && (!process.env.APP_ORIGIN || new URL(origin).protocol !== 'https:' || new URL(origin).pathname !== '/' || new URL(origin).search || new URL(origin).hash)) throw new Error('Set APP_ORIGIN to the HTTPS origin of the production site.');
const admins = new Set((process.env.ADMIN_EMAILS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
const superAdmins = new Set((process.env.SUPER_ADMIN_EMAILS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
const r2Bucket = process.env.R2_BUCKET_NAME;
const r2Client = process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY
  ? new S3Client({ region: 'auto', endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY } })
  : null;
const r2Ready = () => Boolean(r2Client && r2Bucket);
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options':'nosniff', 'X-Frame-Options':'DENY', 'Referrer-Policy':'strict-origin-when-cross-origin', 'Permissions-Policy':'camera=(), microphone=(), geolocation=()' });
  if(req.path.startsWith('/api/')) res.setHeader('Cache-Control','no-store');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (!['GET','HEAD','OPTIONS'].includes(req.method)) {
    const requestOrigin = req.get('origin');
    const expectedOrigin = `${req.protocol}://${req.get('host')}`;
    let normalizedOrigin = '';
    try { normalizedOrigin = new URL(requestOrigin).origin; } catch {}
    if (!normalizedOrigin || (normalizedOrigin !== new URL(origin).origin && normalizedOrigin !== expectedOrigin)) return res.status(403).json({ error:'This request origin is not allowed.' });
  }
  next();
});
app.use(express.json({ limit: '4.2mb' }));
const rateBuckets = new Map();
let rateCounter = 0;
function rateLimit(key, max, windowMs) {
  return async (req, res, next) => {
    const now = Date.now(), windowId = Math.floor(now / windowMs), ip = req.ip || 'unknown';
    const bucketKeys=[`${key}:${ip}:${windowId}`];
    if(key==='login' && typeof req.body?.email==='string') bucketKeys.push(`login-account:${createHash('sha256').update(req.body.email.trim().toLowerCase()).digest('hex')}:${ip}:${windowId}`);
    try {
      let count, resetAt = (windowId + 1) * windowMs;
      for(const bucketKey of bucketKeys){
        if (mongoose.connection.readyState === 1) {
          const hashedKey = createHash('sha256').update(sessionSecret+bucketKey).digest('hex');
          let counter;
          try { counter = await RequestCounter.findOneAndUpdate({key:hashedKey},{$inc:{count:1},$setOnInsert:{expiresAt:new Date(resetAt+60000)}},{upsert:true,new:true,setDefaultsOnInsert:true}); }
          catch (error) { if(error.code!==11000)throw error; counter=await RequestCounter.findOneAndUpdate({key:hashedKey},{$inc:{count:1}},{new:true}); }
          count=counter.count;
        } else {
          let bucket=rateBuckets.get(bucketKey);
          if(!bucket){bucket={count:0,resetAt};rateBuckets.set(bucketKey,bucket);}
          count=++bucket.count;
          if(++rateCounter%512===0)for(const[id,value]of rateBuckets)if(value.resetAt<=now)rateBuckets.delete(id);
          if(rateBuckets.size>20000)rateBuckets.delete(rateBuckets.keys().next().value);
        }
        if(count>max){res.setHeader('Retry-After',String(Math.max(1,Math.ceil((resetAt-now)/1000))));return res.status(429).json({error:'Too many attempts. Please wait a little and try again.'});}
      }
      next();
    } catch(error){next(error);}
  };
}
let mongoConnection;
async function connectMongo() {
  if (!mongoUri) throw new Error('MongoDB is not configured. Add MONGODB_URI to the deployment environment.');
  if (mongoose.connection.readyState === 1) return;
  mongoConnection ||= mongoose.connect(mongoUri).then(async () => {
    await RequestCounter.createIndexes();
    await Question.deleteMany({ fingerprint: { $in: legacySampleFingerprints } });
    await User.updateMany({ emailVerified:{ $exists:false }, email:{ $type:'string' }, providers:{ $elemMatch:{ provider:{ $in:['google','discord'] } } } }, { $set:{ emailVerified:true } });
    await User.updateMany({ role:{ $in:['moderator','admin','superadmin'] }, emailVerified:true, staffRoleApproved:{ $ne:true }, providers:{ $elemMatch:{ provider:{ $in:['google','discord'] } } } }, { $set:{ staffRoleApproved:true } });
    await User.updateMany({ role:{ $in:['moderator','admin','superadmin'] }, staffRoleApproved:{ $ne:true } }, { $set:{ role:'student' } });
    const bootstrapEmails=[...new Set([...admins,...superAdmins])];
    if(bootstrapEmails.length) await User.updateMany({email:{$in:bootstrapEmails},emailVerified:{$ne:true},role:{$in:['admin','superadmin']}},{$set:{role:'student'}});
    if (admins.size) await User.updateMany({ email: { $in: [...admins], $nin: [...superAdmins] }, emailVerified:true }, { $set: { role: 'admin', staffRoleApproved:true } });
    if (superAdmins.size) await User.updateMany({ email: { $in: [...superAdmins] }, emailVerified:true }, { $set: { role: 'superadmin', staffRoleApproved:true } });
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
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  store: mongoUri ? MongoStore.create({ mongoUrl: mongoUri, collectionName: 'sessions', ttl: 60 * 60 * 24 * 14 }) : undefined,
  cookie: { httpOnly: true, sameSite: 'lax', secure: isProduction, maxAge: 1000 * 60 * 60 * 24 * 14, path:'/' },
}));
app.use(passport.initialize());
app.use(passport.session());
function forwardAsync(handler) {
  if (handler.length === 4) return handler;
  return function wrappedRouteHandler(req,res,next) {
    try { const result=handler(req,res,next); if(result && typeof result.then==='function') result.catch(next); return result; }
    catch(error){ next(error); }
  };
}
for (const method of ['get','post','put','patch','delete']) {
  const register=app[method].bind(app);
  app[method]=function registerSafeRoute(path,...handlers) { return register(path,...handlers.map(handler=>Array.isArray(handler)?handler.map(forwardAsync):forwardAsync(handler))); };
}
passport.serializeUser((user, done) => done(null, user.id));
passport.deserializeUser(async (id, done) => { try { done(null, await User.findById(id)); } catch (e) { done(e); } });

const ready = (req, res, next) => mongoose.connection.readyState === 1 ? next() : res.status(503).json({ error: 'MongoDB is not connected. Add MONGODB_URI to .env and restart the server.' });
const safeUser = user => ({ id: user.id, name: user.name, email: user.email || '', avatar: user.avatar || '', role: user.role });
const hasRole = (...roles) => (req, res, next) => req.isAuthenticated?.() && roles.includes(req.user?.role) ? next() : res.status(403).json({ error: 'You do not have permission to perform this action.' });
const isAdmin = hasRole('admin', 'superadmin');
const canManageMaterials = hasRole('moderator', 'admin', 'superadmin');
const isSuperAdmin = hasRole('superadmin');
const requireUser = (req, res, next) => req.isAuthenticated?.() && req.user ? next() : res.status(401).json({ error: 'Sign in to sync your study progress.' });
async function roleForEmail(email) {
  if (superAdmins.has(email)) return 'superadmin';
  if (admins.has(email)) return 'admin';
  const invite = await RoleInvite.findOne({ email });
  if (!invite) return 'student';
  const { role } = invite;
  await invite.deleteOne();
  return role;
}
const isDateKey = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0,10) === value;
const getStudyDay = (userId, dateKey) => StudyDay.findOneAndUpdate({ userId, dateKey }, { $setOnInsert: { targetQuestions: 20, targetMinutes: 60, questionsDone: 0, minutesDone: 0, tasks: [] } }, { upsert: true, new: true, setDefaultsOnInsert: true });
function guestExamKey(req) {
  if (req.isAuthenticated?.()) return undefined;
  req.session.guestExamKey ||= randomBytes(32).toString('hex');
  return req.session.guestExamKey;
}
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
    if (!user) {
      const assignedRole=await roleForEmail(email);
      user = new User({ name: profile.displayName || profile.username || provider, email: email || undefined, emailVerified:Boolean(email), staffRoleApproved:assignedRole!=='student', avatar: profile.photos?.[0]?.value || '', role:assignedRole });
    }
    if (!user.providers.some(x => x.provider === provider && x.providerId === providerId)) user.providers.push({ provider, providerId });
    if (email) {
      if (!user.email) user.email = email;
      user.emailVerified = true;
      if (user.role === 'student') { const assignedRole = await roleForEmail(email); if (assignedRole !== 'student') { user.role = assignedRole; user.staffRoleApproved = true; } }
    }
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
app.post('/api/auth/register', ready, rateLimit('register', 8, 60 * 60 * 1000), async (req, res, next) => {
  try {
    const body = z.object({ name: z.string().trim().min(2).max(60), email: z.string().trim().email().max(254), password: z.string().min(8).max(128) }).parse(req.body);
    const email = body.email.toLowerCase();
    if (await User.exists({ email })) return res.status(409).json({ error: 'An account with that email already exists.' });
    const user = await User.create({ name: body.name, email, emailVerified:false, staffRoleApproved:false, passwordHash: await bcrypt.hash(body.password, 12), role:'student' });
    req.login(user, { keepSessionInfo:true }, error => error ? next(error) : res.status(201).json({ user: safeUser(user) }));
  } catch (error) { error.name === 'ZodError' ? res.status(400).json({ error: error.issues[0].message }) : next(error); }
});
app.post('/api/auth/login', ready, rateLimit('login', 10, 15 * 60 * 1000), async (req, res, next) => {
  try {
    const body = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(128) }).parse(req.body);
    const user = await User.findOne({ email: body.email.toLowerCase() });
    if (!user?.passwordHash || !await bcrypt.compare(body.password, user.passwordHash)) return res.status(401).json({ error: 'Email or password is incorrect.' });
    req.login(user, { keepSessionInfo:true }, error => error ? next(error) : res.json({ user: safeUser(user) }));
  } catch (error) { error.name === 'ZodError' ? res.status(400).json({ error: error.issues[0].message }) : next(error); }
});
app.post('/api/auth/logout', (req, res, next) => req.logout(error => {
  if (error) return next(error);
  req.session.destroy(destroyError => {
    if (destroyError) return next(destroyError);
    res.clearCookie('mocksarena.sid', { path:'/', httpOnly:true, sameSite:'lax', secure:isProduction }).json({ ok:true });
  });
}));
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
  app.get('/api/auth/' + provider, rateLimit('oauth-'+provider, 25, 15 * 60 * 1000), async (req, res) => {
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
      req.login(user, { keepSessionInfo:true }, error => error ? next(error) : res.redirect(origin + '/?auth=success'));
    } catch (error) {
      console.error(provider + ' OAuth failed:', error.message);
      res.redirect(origin + '/?auth=error&provider=' + encodeURIComponent(provider));
    }
  });
}

app.get('/api/questions', ready, rateLimit('questions-read', 180, 60 * 1000), async (req, res) => {
  const query = {};
  if (req.query.subject) query.subject = req.query.subject;
  if (req.query.unit) query.unit = req.query.unit;
  if (req.query.chapter) query.chapter = req.query.chapter;
  const questions = await Question.find(query).select('subject unit chapter prompt options difficulty year source sourceUrl isPyq').sort({ subject: 1, unit: 1, chapter: 1 }).limit(Math.min(Number(req.query.limit) || 200, 5000)).lean();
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
app.get('/api/materials', ready, rateLimit('materials-read', 120, 60 * 1000), async (req, res) => {
  const filter = {};
  if (req.query.subject) filter.subject = req.query.subject;
  const materials = await Material.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ materials: materials.map(item => ({ ...item, fileUrl: item.fileName ? `/api/materials/${item._id}/file` : undefined })) });
});
app.get('/api/materials/:id/file', ready, rateLimit('material-file', 120, 60 * 1000), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Material file not found.' });
  const material = await Material.findById(req.params.id).select('+fileData fileName fileSize kind storageKey');
  if (!material || !['pdf','notes'].includes(material.kind) || !material.fileName) return res.status(404).json({ error: 'Material file not found.' });
  const contentType = material.kind === 'pdf' ? 'application/pdf' : material.fileName.toLowerCase().endsWith('.md') ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8';
  if (material.storageKey) {
    if (!r2Ready()) return res.status(503).json({ error: 'Study material storage is not configured.' });
    const command = new GetObjectCommand({ Bucket: r2Bucket, Key: material.storageKey, ResponseContentType: contentType, ResponseContentDisposition: `inline; filename="${String(material.fileName || 'study-material').replace(/[\r\n"\\]/g, '_')}"` });
    return res.redirect(302, await getSignedUrl(r2Client, command, { expiresIn: 300 }));
  }
  if (!material.fileData) return res.status(404).json({ error: 'Material file not found.' });
  const safeName = String(material.fileName || 'study-material').replace(/[\r\n"\\]/g, '_');
  res.set({ 'Content-Type': contentType, 'Content-Disposition': `inline; filename="${safeName}"`, 'Content-Length': material.fileData.length, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=3600' });
  res.send(material.fileData);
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
app.get('/api/study/syllabus', ready, requireUser, async (req, res) => {
  const progress = await SyllabusProgress.findOneAndUpdate({ userId:req.user._id }, { $setOnInsert:{ completed:[], excludeGeneralTest:true } }, { upsert:true, new:true, setDefaultsOnInsert:true }).select('completed excludeGeneralTest');
  res.json({ progress });
});
app.put('/api/study/syllabus', ready, requireUser, async (req, res) => {
  const parsed = z.object({ completed:z.array(z.string().trim().min(3).max(240)).max(250).transform(items => [...new Set(items)]), excludeGeneralTest:z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error:parsed.error.issues[0].message });
  const progress = await SyllabusProgress.findOneAndUpdate({ userId:req.user._id }, { $set:parsed.data }, { upsert:true, new:true, runValidators:true });
  res.json({ progress });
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

app.post('/api/exams/revision', ready, rateLimit('exam-revision', 30, 15 * 60 * 1000), async (req, res) => {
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
  const exam = await Exam.create({ userId:req.user?._id, guestSessionKey:guestExamKey(req), title, questionKeys:questions.map(q=>String(q._id)), answers:{} });
  res.status(201).json({ examId:exam.id, title, durationMinutes:Math.max(10,Math.round(questions.length*1.2)), questions:questions.map(q=>({ id:String(q._id),subject:q.subject,unit:q.unit,chapter:q.chapter,prompt:q.prompt,options:q.options,difficulty:q.difficulty,year:q.year,source:q.source,sourceUrl:q.sourceUrl,isPyq:q.isPyq })) });
});

app.post('/api/exams/build', ready, rateLimit('exam-build', 30, 15 * 60 * 1000), async (req, res) => {
  const schema = z.object({ subjects: z.array(z.string().min(1)).min(1).max(8), units: z.array(z.string()).default([]), count: z.number().int().min(5).max(100).default(50), durationMinutes: z.number().int().min(10).max(180).default(60) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const { subjects, units, count, durationMinutes } = parsed.data;
  const query = { subject: { $in: subjects } };
  if (units.length) query.$or = units.map(value => { const [subject, unit] = value.split('|'); return { subject, unit }; });
  const available = await Question.countDocuments(query);
  if (available < count) return res.status(409).json({ error: 'This selection has ' + available + ' unique questions. Add more questions in the admin bank or choose a smaller paper.', availableCount: available });
  const questions = await Question.aggregate([{ $match: query }, { $sample: { size: count } }]);
  const exam = await Exam.create({ userId: req.user?._id, guestSessionKey:guestExamKey(req), title: subjects.length === 1 ? subjects[0] + ' CUET mock' : subjects.join(' + ') + ' combination mock', questionKeys: questions.map(q => String(q._id)), answers: {} });
  res.status(201).json({ examId: exam.id, title: exam.title, durationMinutes, questions: questions.map(q => ({ id: String(q._id), subject: q.subject, unit: q.unit, chapter: q.chapter, prompt: q.prompt, options: q.options, difficulty: q.difficulty, year: q.year, source: q.source, sourceUrl: q.sourceUrl, isPyq: q.isPyq })) });
});
app.post('/api/exams/:id/submit', ready, rateLimit('exam-submit', 60, 15 * 60 * 1000), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error:'Exam session not found.' });
  const exam = await Exam.findById(req.params.id).select('+guestSessionKey');
  if (!exam || (exam.userId ? String(exam.userId) !== String(req.user?._id) : !exam.guestSessionKey || exam.guestSessionKey !== req.session.guestExamKey)) return res.status(404).json({ error: 'Exam session not found.' });
  if (exam.result) return res.json({ result: exam.result });
  const answerParse = z.record(z.string().regex(/^(0|[1-9]\d*)$/), z.number().int().min(0).max(3)).safeParse(req.body?.answers ?? {});
  if (!answerParse.success || Object.keys(answerParse.data || {}).some(index => Number(index) >= exam.questionKeys.length)) return res.status(400).json({ error:'Answers must contain valid option numbers for this exam.' });
  const answers = answerParse.data;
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

app.get('/api/admin/users', ready, isSuperAdmin, async (req, res) => {
  const filter = {};
  if (req.query.q) {
    const escaped = String(req.query.q).slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ name: new RegExp(escaped, 'i') }, { email: new RegExp(escaped, 'i') }];
  }
  const users = await User.find(filter).sort({ createdAt: -1 }).limit(200).select('name email avatar role createdAt').lean();
  res.json({ users, pending: await RoleInvite.find().sort({ createdAt: -1 }).limit(100).select('email role createdAt').lean() });
});
app.get('/api/admin/users/:id', ready, isSuperAdmin, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'User not found.' });
  const user = await User.findById(req.params.id).select('name email avatar role createdAt providers').lean();
  if (!user) return res.status(404).json({ error: 'User not found.' });
  const [exams, studyDays, stars] = await Promise.all([
    Exam.find({ userId: user._id }).sort({ createdAt: -1 }).select('title result submittedAt createdAt').lean(),
    StudyDay.find({ userId: user._id }).sort({ dateKey: -1 }).lean(),
    QuestionStar.find({ userId: user._id }).sort({ createdAt: -1 }).populate({ path: 'questionId', select: 'subject unit chapter prompt' }).lean(),
  ]);
  res.json({ user: { ...safeUser({ ...user, id: String(user._id) }), createdAt: user.createdAt, providers: (user.providers || []).map(link => link.provider) }, exams, studyDays, starred: stars.filter(item => item.questionId).map(item => item.questionId) });
});
app.post('/api/admin/users/assign', ready, isSuperAdmin, async (req, res) => {
  const parsed = z.object({ email: z.string().trim().email().max(254), role: z.enum(['student', 'moderator', 'admin']) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const email = parsed.data.email.toLowerCase();
  if (superAdmins.has(email)) return res.status(400).json({ error: 'Super Admin accounts are managed through SUPER_ADMIN_EMAILS.' });
  const user = await User.findOne({ email });
  if (user?.role === 'superadmin') return res.status(400).json({ error: 'A Super Admin role cannot be changed here.' });
  if (user) {
    user.role = parsed.data.role;
    user.staffRoleApproved = parsed.data.role !== 'student';
    await user.save();
    await RoleInvite.deleteOne({ email });
    return res.json({ user: safeUser(user), pending: false });
  }
  const invite = await RoleInvite.findOneAndUpdate({ email }, { $set: { role: parsed.data.role, assignedBy: req.user._id } }, { upsert: true, new: true, setDefaultsOnInsert: true });
  res.status(202).json({ invite: { email: invite.email, role: invite.role }, pending: true });
});
app.get('/api/admin/materials', ready, canManageMaterials, async (_req, res) => {
  const materials = await Material.find().sort({ createdAt: -1 }).limit(300).lean();
  res.json({ materials: materials.map(item => ({ ...item, fileUrl: item.fileName ? `/api/materials/${item._id}/file` : undefined })) });
});

app.post('/api/admin/materials/upload-url', ready, canManageMaterials, async (req, res) => {
  if (!r2Ready()) return res.status(503).json({ error: 'Cloudflare R2 is not configured. Add the R2 environment variables and redeploy.' });
  const parsed = z.object({ kind:z.enum(['pdf','notes']), fileName: z.string().trim().min(1).max(255), fileSize: z.number().int().positive().max(300 * 1024 * 1024), contentType: z.enum(['application/pdf','text/plain','text/markdown']) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const extension = path.extname(parsed.data.fileName).toLowerCase();
  const allowed = parsed.data.kind === 'pdf' ? extension === '.pdf' && parsed.data.contentType === 'application/pdf' : ['.txt','.md'].includes(extension) && (extension === '.md' ? parsed.data.contentType === 'text/markdown' : parsed.data.contentType === 'text/plain');
  if (!allowed) return res.status(400).json({ error: parsed.data.kind === 'pdf' ? 'Choose a PDF file.' : 'Choose a plain text (.txt) or Markdown (.md) notes file.' });
  const key = `materials/${randomBytes(24).toString('hex')}${extension}`;
  const command = new PutObjectCommand({ Bucket: r2Bucket, Key: key, ContentType: parsed.data.contentType, ContentLength: parsed.data.fileSize });
  const uploadUrl = await getSignedUrl(r2Client, command, { expiresIn: 600 });
  res.json({ uploadUrl, storageKey: key, expiresIn: 600 });
});

app.get('/api/admin/questions', ready, isAdmin, async (_req, res) => res.json({ questions: await Question.find().sort({ updatedAt: -1 }).limit(5000).lean() }));
app.post('/api/admin/questions', ready, isAdmin, async (req, res) => {
  const schema = z.object({ subject:z.string().min(2),unit:z.string().min(2),chapter:z.string().min(2),prompt:z.string().min(10),options:z.array(z.string().min(1)).length(4),answer:z.number().int().min(0).max(3),explanation:z.string().min(5),difficulty:z.enum(['Medium','Hard','Expert']).default('Hard'),year:z.string().optional(),source:z.string().max(160).default('Mocks Arena original practice question'),sourceUrl:httpUrl.optional(),isPyq:z.boolean().default(false) });
  const p = schema.safeParse(req.body); if (!p.success) return res.status(400).json({ error:p.error.issues[0].message });
  const fingerprint = createHash('sha256').update(p.data.prompt.trim().toLowerCase()).digest('hex');
  try { res.status(201).json({ question: await Question.create({ ...p.data, fingerprint, createdBy:req.user._id }) }); }
  catch (e) { if (e.code === 11000) return res.status(409).json({ error:'A question with the same prompt already exists.' }); throw e; }
});
app.get('/api/music/tracks', ready, async (req, res) => {
  const filter = {};
  if (['lofi','other'].includes(req.query.category)) filter.category = req.query.category;
  const tracks = await MusicTrack.find(filter).sort({ category:1, title:1 }).select('title category fileName fileSize contentType').lean();
  res.json({ tracks:tracks.map(track => ({ ...track, streamUrl:`/api/music/tracks/${track._id}/stream` })) });
});
app.get('/api/music/tracks/:id/stream', ready, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error:'Track not found.' });
  const track = await MusicTrack.findById(req.params.id).select('storageKey contentType fileName');
  if (!track) return res.status(404).json({ error:'Track not found.' });
  if (!r2Ready()) return res.status(503).json({ error:'Music storage is not configured.' });
  const command = new GetObjectCommand({ Bucket:r2Bucket, Key:track.storageKey, ResponseContentType:track.contentType, ResponseContentDisposition:`inline; filename="${String(track.fileName).replace(/[\r\n"\\]/g,'_')}"` });
  res.redirect(302, await getSignedUrl(r2Client, command, { expiresIn:3600 }));
});
app.post('/api/admin/music/upload-url', ready, isAdmin, async (req, res) => {
  if (!r2Ready()) return res.status(503).json({ error:'Cloudflare R2 is not configured. Add the R2 environment variables and redeploy.' });
  const mimeTypes = ['audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg','audio/webm'];
  const parsed = z.object({ fileName:z.string().trim().min(1).max(255), fileSize:z.number().int().positive().max(100*1024*1024), contentType:z.enum(mimeTypes) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error:parsed.error.issues[0].message });
  const extension = path.extname(parsed.data.fileName).toLowerCase();
  if (!['.mp3','.m4a','.aac','.wav','.ogg','.webm'].includes(extension)) return res.status(400).json({ error:'Use MP3, M4A, AAC, WAV, OGG, or WebM audio.' });
  const key = `music/${randomBytes(24).toString('hex')}${extension}`;
  const command = new PutObjectCommand({ Bucket:r2Bucket, Key:key, ContentType:parsed.data.contentType, ContentLength:parsed.data.fileSize });
  res.json({ uploadUrl:await getSignedUrl(r2Client, command, { expiresIn:600 }), storageKey:key });
});
app.post('/api/admin/music/tracks', ready, isAdmin, async (req, res) => {
  if (!r2Ready()) return res.status(503).json({ error:'Cloudflare R2 is not configured.' });
  const parsed = z.object({ title:z.string().trim().min(2).max(120),category:z.enum(['lofi','other']),fileName:z.string().trim().min(1).max(255),fileSize:z.number().int().positive().max(100*1024*1024),contentType:z.enum(['audio/mpeg','audio/mp4','audio/aac','audio/wav','audio/x-wav','audio/ogg','audio/webm']),storageKey:z.string().regex(/^music\/[a-f0-9]{48}\.(mp3|m4a|aac|wav|ogg|webm)$/) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error:parsed.error.issues[0].message });
  const uploaded = await r2Client.send(new HeadObjectCommand({ Bucket:r2Bucket, Key:parsed.data.storageKey }));
  if (uploaded.ContentLength !== parsed.data.fileSize || uploaded.ContentType !== parsed.data.contentType) return res.status(400).json({ error:'The uploaded audio file could not be verified.' });
  const track = await MusicTrack.create({ ...parsed.data, createdBy:req.user._id });
  res.status(201).json({ track:{ ...track.toObject(), streamUrl:`/api/music/tracks/${track.id}/stream` } });
});
app.delete('/api/admin/music/tracks/:id', ready, isAdmin, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error:'Track not found.' });
  const track = await MusicTrack.findByIdAndDelete(req.params.id).select('storageKey');
  if (!track) return res.status(404).json({ error:'Track not found.' });
  if (r2Ready()) await r2Client.send(new DeleteObjectCommand({ Bucket:r2Bucket, Key:track.storageKey }));
  res.json({ ok:true });
});
app.put('/api/admin/questions/:id', ready, isAdmin, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error:'Question not found.' });
  const schema = z.object({ subject:z.string().trim().min(2).max(80),unit:z.string().trim().min(2).max(100),chapter:z.string().trim().min(2).max(120),prompt:z.string().trim().min(10).max(5000),options:z.array(z.string().trim().min(1).max(1000)).length(4),answer:z.number().int().min(0).max(3),explanation:z.string().trim().min(5).max(5000),difficulty:z.enum(['Medium','Hard','Expert']).default('Hard'),year:z.string().max(20).optional(),source:z.string().trim().max(160).default('Mocks Arena original practice question'),sourceUrl:z.preprocess(value => value === '' ? undefined : value,httpUrl.optional()),isPyq:z.boolean().default(false) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error:parsed.error.issues[0].message });
  const fingerprint = createHash('sha256').update(parsed.data.prompt.toLowerCase()).digest('hex');
  if (await Question.exists({ fingerprint, _id:{ $ne:req.params.id } })) return res.status(409).json({ error:'Another question already uses that prompt.' });
  const question = await Question.findByIdAndUpdate(req.params.id, { $set:{ ...parsed.data, fingerprint } }, { new:true, runValidators:true });
  if (!question) return res.status(404).json({ error:'Question not found.' });
  res.json({ question });
});
app.post('/api/admin/questions/bulk', ready, isAdmin, async (req, res) => {
  const questionSchema = z.object({
    subject: z.string().trim().min(2).max(80), unit: z.string().trim().min(2).max(100), chapter: z.string().trim().min(2).max(120),
    prompt: z.string().trim().min(10).max(5000), options: z.array(z.string().trim().min(1).max(1000)).length(4),
    answer: z.preprocess(value => typeof value === 'string' && /^[A-D]$/i.test(value) ? value.toUpperCase().charCodeAt(0) - 65 : value, z.number().int().min(0).max(3)),
    explanation: z.string().trim().min(5).max(5000), difficulty: z.enum(['Medium', 'Hard', 'Expert']).default('Hard'), year: z.string().max(20).optional(),
    source: z.string().trim().max(160).default('Mocks Arena original practice question'), sourceUrl: z.preprocess(value => value === '' ? undefined : value, httpUrl.optional()), isPyq: z.boolean().default(false),
  });
  const parsed = z.object({ questions: z.array(questionSchema).min(1).max(100) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const seen = new Set();
  const entries = [];
  for (const question of parsed.data.questions) {
    const fingerprint = createHash('sha256').update(question.prompt.trim().toLowerCase()).digest('hex');
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    entries.push({ ...question, fingerprint, createdBy: req.user._id });
  }
  const operations = entries.map(question => ({ updateOne: { filter: { fingerprint: question.fingerprint }, update: { $setOnInsert: question }, upsert: true } }));
  const result = await Question.bulkWrite(operations, { ordered: false });
  const ids = Object.values(result.upsertedIds || {}).map(item => item._id || item);
  const questions = ids.length ? await Question.find({ _id: { $in: ids } }).lean() : [];
  res.status(201).json({ added: result.upsertedCount, skipped: parsed.data.questions.length - result.upsertedCount, questions });
});
app.delete('/api/admin/questions/:id', ready, isAdmin, async (req, res) => { await Question.findByIdAndDelete(req.params.id); res.json({ ok:true }); });
app.delete('/api/admin/materials/:id', ready, canManageMaterials, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Material not found.' });
  const material = await Material.findByIdAndDelete(req.params.id).select('storageKey');
  if (material?.storageKey && r2Ready()) await r2Client.send(new DeleteObjectCommand({ Bucket: r2Bucket, Key: material.storageKey }));
  res.json({ ok: true });
});
app.post('/api/admin/materials', ready, canManageMaterials, async (req, res) => {
  const p = z.object({ title:z.string().trim().min(3).max(160),description:z.string().max(1000).optional(),subject:z.string().trim().min(2).max(80),unit:z.string().max(100).optional(),kind:z.enum(['notes','video','link','pdf']).default('notes'),url:z.preprocess(value => value === '' ? undefined : value, httpUrl.optional()),fileName:z.string().max(255).optional(),fileSize:z.number().int().positive().max(300 * 1024 * 1024).optional(),storageKey:z.string().regex(/^materials\/[a-f0-9]{48}\.(pdf|txt|md)$/).optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error:p.error.issues[0].message });
  let fileName, fileSize, storageKey;
  if (['pdf','notes'].includes(p.data.kind) && p.data.storageKey) {
    if (!r2Ready()) return res.status(503).json({ error: 'Cloudflare R2 is not configured. Add the R2 environment variables and redeploy.' });
    const extension = path.extname(p.data.fileName || '').toLowerCase();
    const validFile = p.data.kind === 'pdf' ? extension === '.pdf' && p.data.storageKey.endsWith('.pdf') : ['.txt','.md'].includes(extension) && p.data.storageKey.endsWith(extension);
    if (!validFile || !p.data.fileSize) return res.status(400).json({ error: p.data.kind === 'pdf' ? 'Upload the PDF before publishing it.' : 'Upload a TXT or Markdown notes file before publishing it.' });
    if (!p.data.storageKey.startsWith('materials/')) return res.status(400).json({ error: 'Invalid study material upload key.' });
    const uploaded = await r2Client.send(new HeadObjectCommand({ Bucket: r2Bucket, Key: p.data.storageKey }));
    const expectedType = p.data.kind === 'pdf' ? 'application/pdf' : extension === '.md' ? 'text/markdown' : 'text/plain';
    if (uploaded.ContentLength !== p.data.fileSize || uploaded.ContentType !== expectedType) return res.status(400).json({ error: 'The uploaded study material could not be verified.' });
    if (p.data.kind === 'pdf') {
      const firstBytes = await r2Client.send(new GetObjectCommand({ Bucket: r2Bucket, Key: p.data.storageKey, Range: 'bytes=0-4' }));
      const signature = await firstBytes.Body.transformToByteArray();
      if (Buffer.from(signature).toString() !== '%PDF-') {
        await r2Client.send(new DeleteObjectCommand({ Bucket: r2Bucket, Key: p.data.storageKey }));
        return res.status(400).json({ error: 'The selected file is not a valid PDF.' });
      }
    }
    fileName = path.basename(p.data.fileName).replace(/[\r\n"\\]/g, '_');
    fileSize = p.data.fileSize;
    storageKey = p.data.storageKey;
  } else if (p.data.kind === 'pdf') return res.status(400).json({ error: 'Upload the PDF before publishing it.' });
  else if (p.data.kind === 'notes' && !p.data.storageKey && !p.data.url) return res.status(400).json({ error: 'Upload a notes file or add a resource URL.' });
  else if (!['notes'].includes(p.data.kind) && !p.data.url) return res.status(400).json({ error: 'Add a resource URL.' });
  const material = await Material.create({ ...p.data, url: p.data.kind === 'pdf' ? undefined : p.data.url, fileName, fileSize, storageKey, createdBy:req.user._id });
  const response = material.toObject();
  delete response.fileData;
  if (fileName) response.fileUrl = `/api/materials/${material.id}/file`;
  res.status(201).json({ material: response });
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
