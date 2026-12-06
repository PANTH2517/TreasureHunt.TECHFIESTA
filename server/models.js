const { Schema, model, Types } = require('mongoose');

const Team = model(
  'Team',
  new Schema(
    {
      name: { type: String, required: true },
      nameKey: { type: String, required: true, unique: true },
      passwordHash: { type: String, required: true },
      sessionVersion: { type: Number, default: 0 },
      lastActiveAt: Date,
      currentClueIndex: { type: Number, default: 0 },
      completedAt: Date,
      hintsUsed: [{ _id: false, clue: Types.ObjectId, penalty: Number }],
    },
    { timestamps: true }
  )
);

const Clue = model(
  'Clue',
  new Schema(
    {
      sequence: { type: Number, required: true, unique: true },
      title: { type: String, required: true },
      prompt: { type: String, required: true },
      acceptedAnswers: [String],
      points: { type: Number, default: 10 },
      hintText: { type: String, default: '' },
      hintPenalty: { type: Number, default: 0 },
      photoMode: { type: String, enum: ['compulsory', 'optional'], default: 'optional' },
      active: { type: Boolean, default: true },
    },
    { timestamps: true }
  )
);

const submissionSchema = new Schema(
  {
    team: { type: Types.ObjectId, ref: 'Team', required: true },
    teamName: { type: String, required: true },
    clue: { type: Types.ObjectId, ref: 'Clue', required: true },
    clueSequence: Number,
    answerText: { type: String, required: true },
    textCheck: { type: String, enum: ['match', 'no_match'] },
    photoUrl: String,
    submittedAt: { type: Date, default: Date.now },
    locked: { type: Boolean, default: false },
    reviewStatus: { type: String, enum: ['pending', 'approved', 'partial', 'rejected'], default: 'pending' },
    awardedPoints: { type: Number, default: 0 },
    reviewerName: String,
    reviewedAt: Date,
  },
  { timestamps: true }
);
submissionSchema.index({ team: 1, clue: 1 }, { unique: true });
submissionSchema.index({ clueSequence: 1, reviewStatus: 1 });
const Submission = model('Submission', submissionSchema);

const Evaluation = model(
  'Evaluation',
  new Schema(
    {
      submission: { type: Types.ObjectId, ref: 'Submission', required: true },
      reviewerName: String,
      verdict: { type: String, enum: ['approved', 'partial', 'rejected'] },
      awardedPoints: Number,
      notes: String,
    },
    { timestamps: true }
  )
);

const Settings = model(
  'Settings',
  new Schema({
    key: { type: String, default: 'event', unique: true },
    state: { type: String, enum: ['waiting', 'live', 'paused', 'ended'], default: 'waiting' },
    startedAt: Date,
    endedAt: Date,
    broadcast: { type: String, default: '' },
    leaderboardPublished: { type: Boolean, default: false },
  })
);

const auditSchema = new Schema(
  {
    actorName: String,
    action: String,
    details: Schema.Types.Mixed,
  },
  { timestamps: true }
);
auditSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'deleteOne', 'deleteMany'], () => {
  throw new Error('Audit log is read-only');
});
const AuditLog = model('AuditLog', auditSchema);

const Staff = model(
  'Staff',
  new Schema(
    {
      username: { type: String, required: true, unique: true },
      passwordHash: { type: String, required: true },
      role: { type: String, enum: ['admin', 'judge'], required: true },
    },
    { timestamps: true }
  )
);

module.exports = { Team, Clue, Submission, Evaluation, Settings, AuditLog, Staff };
