import mongoose from 'mongoose';

const UserSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, trim: true, lowercase: true, sparse: true, unique: true },
  emailVerified: { type: Boolean, default: false },
  staffRoleApproved: { type: Boolean, default: false },
  passwordHash: String,
  avatar: String,
  role: { type: String, enum: ['student', 'moderator', 'admin', 'superadmin'], default: 'student' },
  providers: [{ provider: String, providerId: String }],
}, { timestamps: true });

const QuestionSchema = new mongoose.Schema({
  subject: { type: String, required: true, index: true },
  unit: { type: String, required: true },
  chapter: { type: String, required: true },
  prompt: { type: String, required: true },
  options: { type: [String], validate: v => v.length === 4 },
  answer: { type: Number, min: 0, max: 3, required: true },
  explanation: { type: String, required: true },
  difficulty: { type: String, enum: ['Medium', 'Hard', 'Expert'], default: 'Hard' },
  year: String,
  source: { type: String, default: 'Mocks Arena original practice question' },
  sourceUrl: String,
  isPyq: { type: Boolean, default: false },
  fingerprint: { type: String, unique: true, sparse: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

const MaterialSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: String,
  subject: String,
  unit: String,
  kind: { type: String, enum: ['notes', 'video', 'link', 'pdf'], default: 'notes' },
  url: String,
  fileName: String,
  fileSize: Number,
  storageKey: String,
  fileData: { type: Buffer, select: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

const RoleInviteSchema = new mongoose.Schema({
  email: { type: String, required: true, lowercase: true, trim: true, unique: true },
  role: { type: String, enum: ['student', 'moderator', 'admin'], required: true },
  assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

const ExamSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  guestSessionKey: { type: String, select: false },
  title: String,
  questionKeys: [String],
  answers: { type: Map, of: Number },
  submittedAt: Date,
  result: mongoose.Schema.Types.Mixed,
}, { timestamps: true });

const StudyDaySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  dateKey: { type: String, required: true },
  targetQuestions: { type: Number, min: 1, max: 500, default: 20 },
  targetMinutes: { type: Number, min: 5, max: 1440, default: 60 },
  questionsDone: { type: Number, min: 0, default: 0 },
  minutesDone: { type: Number, min: 0, default: 0 },
  tasks: [{ taskId: String, text: { type: String, trim: true }, done: { type: Boolean, default: false }, createdAt: { type: Date, default: Date.now }, completedAt: Date }],
}, { timestamps: true });
StudyDaySchema.index({ userId: 1, dateKey: 1 }, { unique: true });

const SyllabusProgressSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  completed: { type: [String], default: [] },
  excludeGeneralTest: { type: Boolean, default: true },
}, { timestamps: true });

const MusicTrackSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  category: { type: String, enum: ['lofi', 'other'], required: true, index: true },
  fileName: { type: String, required: true },
  contentType: { type: String, required: true },
  fileSize: { type: Number, required: true },
  storageKey: { type: String, required: true, unique: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

const QuestionStarSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  questionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
}, { timestamps: true });
QuestionStarSchema.index({ userId: 1, questionId: 1 }, { unique: true });

const RequestCounterSchema = new mongoose.Schema({
  key:{ type:String, required:true, unique:true },
  count:{ type:Number },
  expiresAt:{ type:Date, required:true },
}, { versionKey:false });
RequestCounterSchema.index({ expiresAt:1 }, { expireAfterSeconds:0 });

export const User = mongoose.models.User || mongoose.model('User', UserSchema);
export const Question = mongoose.models.Question || mongoose.model('Question', QuestionSchema);
export const Material = mongoose.models.Material || mongoose.model('Material', MaterialSchema);
export const RoleInvite = mongoose.models.RoleInvite || mongoose.model('RoleInvite', RoleInviteSchema);
export const Exam = mongoose.models.Exam || mongoose.model('Exam', ExamSchema);
export const StudyDay = mongoose.models.StudyDay || mongoose.model('StudyDay', StudyDaySchema);
export const SyllabusProgress = mongoose.models.SyllabusProgress || mongoose.model('SyllabusProgress', SyllabusProgressSchema);
export const MusicTrack = mongoose.models.MusicTrack || mongoose.model('MusicTrack', MusicTrackSchema);
export const QuestionStar = mongoose.models.QuestionStar || mongoose.model('QuestionStar', QuestionStarSchema);
export const RequestCounter = mongoose.models.RequestCounter || mongoose.model('RequestCounter', RequestCounterSchema);
