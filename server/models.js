const mongoose = require('mongoose');

const Team = mongoose.model(
  'Team',
  new mongoose.Schema({
    name: { type: String, required: true },
    nameKey: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true },
    current: { type: Number, default: 0 },
    finishedAt: Date,
  })
);

const Question = mongoose.model(
  'Question',
  new mongoose.Schema({
    order: { type: Number, required: true },
    text: { type: String, required: true },
    answer: { type: String, default: '' },
    points: { type: Number, default: 10 },
    needsPhoto: { type: Boolean, default: false },
  })
);

const answerSchema = new mongoose.Schema(
  {
    team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true },
    teamName: String,
    question: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', required: true },
    questionNumber: Number,
    text: String,
    photo: String,
    correct: { type: Boolean, default: false },
  },
  { timestamps: true }
);
answerSchema.index({ team: 1, question: 1 }, { unique: true });
const Answer = mongoose.model('Answer', answerSchema);

const Settings = mongoose.model(
  'Settings',
  new mongoose.Schema({
    state: { type: String, enum: ['live', 'paused', 'ended'], default: 'live' },
    refreshAt: { type: Number, default: 0 },
    published: { type: Boolean, default: false },
  })
);

module.exports = { Team, Question, Answer, Settings };
