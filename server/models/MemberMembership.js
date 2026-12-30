const mongoose = require('mongoose');
const { populateMemberFields } = require('../services/denormalizeService');

const memberMembershipSchema = new mongoose.Schema({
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
  membershipPlan: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'MembershipPlan',
    required: true,
  },
  packagePlans: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'MembershipPlan',
  }],
  startDate: {
    type: Date,
    required: [true, 'Please provide start date'],
  },
  endDate: {
    type: Date,
    required: [true, 'Please provide end date'],
  },
  startDateEditCount: {
    type: Number,
    default: 0,
    min: 0,
  },
  totalDays: {
    type: Number,
    min: 1,
  },
  usedDays: {
    type: Number,
    default: 0,
    min: 0,
  },
  remainingDays: {
    type: Number,
    min: 0,
  },
  holdExpiresAt: {
    type: Date,
  },
  lastAttendanceCreditDate: {
    type: String,
  },
  action: {
    type: String,
    enum: ['new_membership', 'renewal', 'upgrade', 'downgrade'],
    default: 'new_membership',
  },
  requestedSlot: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'GymTimeSlot',
  },
  requestedTrainer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TrainerProfile',
  },
  frozenAt: { type: Date },
  gatewayOrderId: { type: String },
  checkoutAttempt: { type: String },
  status: {
    type: String,
    enum: ['pending', 'active', 'expired', 'frozen', 'cancelled'],
    default: 'pending',
  },
  paymentStatus: {
    type: String,
    enum: ['paid', 'pending', 'partial', 'overdue'],
    default: 'paid',
  },
  amountPaid: {
    type: Number,
    default: 0,
  },
  admissionFee: {
    type: Number,
    default: 0,
    min: 0,
  },
  discountAmount: {
    type: Number,
    default: 0,
    min: 0,
  },
  discountReason: {
    type: String,
    trim: true,
    maxlength: 200,
  },
  totalAmount: {
    type: Number,
    required: true,
  },
  pendingAmount: {
    type: Number,
    default: 0,
  },
  renewalDate: {
    type: Date,
  },
  lastPaymentDate: {
    type: Date,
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

memberMembershipSchema.pre('validate', function () {
  if (this.startDate && this.endDate && this.endDate <= this.startDate) {
    this.invalidate('endDate', 'Membership end date must be after the start date');
  }
  if (this.amountPaid < 0 || this.pendingAmount < 0 || this.totalAmount < 0) {
    this.invalidate('totalAmount', 'Membership amounts cannot be negative');
  }
});

memberMembershipSchema.pre('save', async function () {
  this.updatedAt = Date.now();
  await populateMemberFields(this);
});

module.exports = mongoose.model('MemberMembership', memberMembershipSchema);
