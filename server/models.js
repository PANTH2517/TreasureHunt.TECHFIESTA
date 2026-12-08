const mongoose = require('mongoose');

const Team = mongoose.model(
  'Team',
  new mongoose.Schema({
    name: { type: String, required: true },
    nameKey: { type: String, required: true, unique: true },
    leader: { type: String, default: '' },
    mobile: { type: String, default: '' },
    email: { type: String, default: '' },
    passwordHash: String,
    otpCode: String,
    otpExpires: Date,
    otpTries: { type: Number, default: 0 },
    otpSentAt: Date,
    otpSends: { type: Number, default: 0 },
    otpWindowAt: Date,
    order: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Question' }],
    current: { type: mongoose.Schema.Types.ObjectId, ref: 'Question' },
    shownAt: Date,
    currentBonus: { type: Boolean, default: false },
    seed: Number,
    finishedAt: Date,
    draftQuestion: { type: mongoose.Schema.Types.ObjectId, ref: 'Question' },
    draftText: { type: String, default: '' },
    draftPhoto: { type: String, default: '' },
    draftAt: Date,
  })
);

const Question = mongoose.model(
  'Question',
  new mongoose.Schema({
    order: { type: Number, required: true },
    text: { type: String, required: true },
    answer: { type: String, default: '' },
    points: { type: Number, default: 10 },
    answerType: { type: String, enum: ['text', 'photo', 'both', 'any'], default: 'any' },
    image: { type: String, default: '' },
  })
);

const answerSchema = new mongoose.Schema(
  {
    team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true },
    teamName: String,
    question: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
    text: String,
    photo: String,
    bonusEarned: { type: Number, default: 0 },
    bonusMissed: { type: Boolean, default: false },
    auto: { type: Boolean, default: false },
    status: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending' },
  },
  { timestamps: true }
);
answerSchema.index({ team: 1, question: 1 }, { unique: true });
answerSchema.index({ status: 1 });
const Answer = mongoose.model('Answer', answerSchema);

const Settings = mongoose.model(
  'Settings',
  new mongoose.Schema({
    state: { type: String, enum: ['live', 'paused', 'ended'], default: 'live' },
    refreshAt: { type: Number, default: 0 },
    published: { type: Boolean, default: false },
    pausedAt: Date,
    bonusEvery: { type: Number, default: 10 },
    bonusPoints: { type: Number, default: 5 },
    bonusMinutes: { type: Number, default: 5 },
    huntMinutes: { type: Number, default: 120 },
    clockStart: Date,
    endedAt: Date,
  })
);

module.exports = { Team, Question, Answer, Settings };
