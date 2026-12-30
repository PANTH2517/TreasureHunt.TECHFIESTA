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
    otpTriedAt: Date,
    otpSentAt: Date,
    otpSends: { type: Number, default: 0 },
    otpWindowAt: Date,
    wrongTries: { type: Number, default: 0 },
    finalAt: Date,
    finalSeconds: Number,
    mainSeconds: Number,
    disqualified: { type: Boolean, default: false },
    dqReason: String,
    dqAt: Date,
    location: Number,
    path: Number,
    group: Number,
    scores: mongoose.Schema.Types.Mixed,
    bonus: [{ drop: String, points: Number, _id: false }],
    place: Number,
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
    role: { type: String, enum: ['main', 'task', 'final', 'off'], default: 'off' },
    location: { type: Number, default: 0 },
    path: { type: Number, default: 0 },
    step: { type: Number, default: 0 },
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
    status: { type: String, enum: ['pending', 'accepted', 'rejected', 'timedout', 'skipped'], default: 'pending' },
    tries: { type: Number, default: 0 },
    final: { type: Boolean, default: false },
    task: { type: Boolean, default: false },
    video: { type: Boolean, default: false },
    note: { type: String, default: '' },
    sentAt: Date,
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
    huntMinutes: { type: Number, default: 90 },
    questionMinutes: { type: Number, default: 15 },
    audit: [{ at: Date, action: String, team: String, reason: String, _id: false }],
    clockStart: Date,
    endedAt: Date,
    mainClosedAt: Date,
    finalStartedAt: Date,
    phase: { type: String, default: 'waiting' },
    locations: [String],
    stations: [{ name: String, about: String, _id: false }],
    perLocation: { type: Number, default: 10 },
    finalists: { type: Number, default: 10 },
    stationMinutes: { type: Number, default: 7 },
    rotation: { type: Number, default: 0 },
    rotationAt: Date,
    mystery: { type: String, default: '' },
    treasure: { type: String, default: '' },
  })
);

const Drop = mongoose.model(
  'Drop',
  new mongoose.Schema(
    {
      kind: { type: String, enum: ['hint', 'bonus'], default: 'hint' },
      text: { type: String, required: true },
      answer: { type: String, default: '' },
      points: { type: Number, default: 0 },
      releaseAt: Date,
    },
    { timestamps: true }
  )
);

module.exports = { Team, Question, Answer, Settings, Drop };
