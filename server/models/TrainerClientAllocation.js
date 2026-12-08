const mongoose = require('mongoose');
const { populateMemberFields, populateTrainerFields } = require('../services/denormalizeService');

const trainerClientAllocationSchema = new mongoose.Schema({
  trainer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TrainerProfile',
    required: true,
  },
  trainerName: {
    type: String,
    trim: true,
  },
  trainerCode: {
    type: String,
    trim: true,
  },
  member: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'MemberProfile',
    required: true,
  },
  memberName: {
    type: String,
    trim: true,
  },
  memberCode: {
    type: String,
    trim: true,
  },
  startDate: {
    type: Date,
    required: true,
    default: Date.now,
  },
  endDate: {
    type: Date,
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'completed'],
    default: 'active',
  },
  notes: {
    type: String,
    maxlength: 500,
  },
  assignedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  updatedAt: {
    type: Date,
    default: Date.now,
  },
});

trainerClientAllocationSchema.index(
  { member: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } }
);
trainerClientAllocationSchema.index({ trainer: 1, status: 1 });

trainerClientAllocationSchema.pre('save', async function () {
  this.updatedAt = Date.now();
  await Promise.all([populateMemberFields(this), populateTrainerFields(this)]);
});

module.exports = mongoose.model('TrainerClientAllocation', trainerClientAllocationSchema);
