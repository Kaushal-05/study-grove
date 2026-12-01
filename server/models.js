import mongoose from 'mongoose';

const UserSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, trim: true, lowercase: true, sparse: true, unique: true },
  passwordHash: String,
  avatar: String,
  role: { type: String, enum: ['student', 'admin'], default: 'student' },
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
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

const ExamSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  title: String,
  questionKeys: [String],
  answers: { type: Map, of: Number },
  submittedAt: Date,
  result: mongoose.Schema.Types.Mixed,
}, { timestamps: true });

export const User = mongoose.models.User || mongoose.model('User', UserSchema);
export const Question = mongoose.models.Question || mongoose.model('Question', QuestionSchema);
export const Material = mongoose.models.Material || mongoose.model('Material', MaterialSchema);
export const Exam = mongoose.models.Exam || mongoose.model('Exam', ExamSchema);
