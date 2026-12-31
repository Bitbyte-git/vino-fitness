const MemberMembership = require('../models/MemberMembership');
const MembershipPlan = require('../models/MembershipPlan');
const MemberProfile = require('../models/MemberProfile');
const Payment = require('../models/Payment');
const MemberSlotAllocation = require('../models/MemberSlotAllocation');
const TrainerClientAllocation = require('../models/TrainerClientAllocation');
const GymTimeSlot = require('../models/GymTimeSlot');
const TrainerProfile = require('../models/TrainerProfile');
const TrainerAvailability = require('../models/TrainerAvailability');
const SystemSetting = require('../models/SystemSetting');
const { addMonthsClamped } = require('../utils/date');
const { initializeMembershipCredits } = require('../utils/membershipCredits');

// @desc    Get all memberships
// @route   GET /api/memberships
// @access  Private (Admin, Reception)
exports.getMemberships = async (req, res, next) => {
  try {
    const query = {};
    if (req.query.status && req.query.status !== 'all') {
      query.status = req.query.status;
    }
    if (req.query.paymentStatus && req.query.paymentStatus !== 'all') {
      query.paymentStatus = req.query.paymentStatus;
    }
    if (req.query.planId && req.query.planId !== 'all') {
      query.membershipPlan = req.query.planId;
    }

    const memberships = await MemberMembership.find(query)
      .populate('member', 'memberId fullName mobileNumber')
      .populate('membershipPlan', 'name duration price')
      .sort({ createdAt: -1 });

    res.status(200).json({
      success: true,
      count: memberships.length,
      data: memberships,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single membership
// @route   GET /api/memberships/:id
// @access  Private
exports.getMembership = async (req, res, next) => {
  try {
    const membership = await MemberMembership.findById(req.params.id)
      .populate('member', 'memberId fullName mobileNumber')
      .populate('membershipPlan')
      .populate('slotAllocation');

    if (!membership) {
      return res.status(404).json({
        success: false,
        error: 'Membership not found',
      });
    }

    res.status(200).json({
      success: true,
      data: membership,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get member's active membership
// @route   GET /api/memberships/member/:memberId
// @access  Private
exports.getMemberMembership = async (req, res, next) => {
  try {
    const membership = await MemberMembership.findOne({
      member: req.params.memberId,
      status: 'active',
      paymentStatus: 'paid',
      startDate: { $lte: new Date() },
      endDate: { $gte: new Date() },
    }).sort({ endDate: -1 })
      .populate('membershipPlan')
      .populate('slotAllocation');

    if (!membership) {
      return res.status(404).json({
        success: false,
        error: 'No active membership found',
      });
    }

    res.status(200).json({
      success: true,
      data: membership,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create new membership
// @route   POST /api/memberships
// @access  Private (Admin, Reception)
exports.createMembership = async (req, res, next) => {
  try {
    if (req.user?.role === 'member') {
      const ownMember = await MemberProfile.findOne({ user: req.user.id }).select('_id');
      if (!ownMember) {
        return res.status(404).json({ success: false, error: 'Member profile not found' });
      }
      req.body.memberId = ownMember._id.toString();
    }
    const { memberId, planId, slotId, trainerId, action, startDate: requestedStartDate, discountAmount: rawDiscount, discountReason } = req.body;
    if (action && action !== 'new_membership') {
      return res.status(400).json({ success: false, error: 'Use the renewal or change endpoint for this membership action' });
    }

    // Validate member
    const member = await MemberProfile.findById(memberId);
    if (!member) {
      return res.status(404).json({
        success: false,
        error: 'Member not found',
      });
    }
    if (await MemberMembership.exists({ member: memberId, status: 'pending' })) {
      return res.status(409).json({ success: false, error: 'This member already has an unpaid membership request' });
    }

    // Validate plan
    const plan = await MembershipPlan.findOne({ _id: planId, status: 'active' });
    if (!plan || plan.status !== 'active') {
      return res.status(400).json({
        success: false,
        error: 'Invalid or inactive membership plan',
      });
    }

    // Calculate dates
    if (slotId) {
      const slot = await GymTimeSlot.findOne({
        _id: slotId,
        status: 'active',
        $or: [{ eligiblePlans: { $size: 0 } }, { eligiblePlans: plan._id }],
      });
      if (!slot) return res.status(400).json({ success: false, error: 'Invalid or ineligible time slot' });
      if (slot.maxCapacity > 0 && slot.currentCapacity >= slot.maxCapacity) {
        return res.status(409).json({ success: false, error: 'Selected time slot is full. Please choose another slot.' });
      }
    }
    if (trainerId && (!await TrainerProfile.exists({ _id: trainerId, status: 'active' }) ||
        !await TrainerAvailability.exists({ trainer: trainerId, isActive: true }))) {
      return res.status(400).json({ success: false, error: 'Trainer must be active and have active availability' });
    }

    const startDate = requestedStartDate ? new Date(requestedStartDate) : new Date();
    if (Number.isNaN(startDate.getTime())) {
      return res.status(400).json({ success: false, error: 'Invalid service start date' });
    }
    const endDate = addMonthsClamped(startDate, plan.duration);
    const credits = initializeMembershipCredits(startDate, endDate);

    // Charge one-time admission fee (default ₹500) ONLY on the member's first-ever membership
    const hasPriorMembership = await MemberMembership.exists({ member: memberId });
    let admissionFee = 0;
    if (!hasPriorMembership) {
      const admissionSetting = await SystemSetting.findOne({ key: 'admission_fee' }).lean();
      admissionFee = Number.isFinite(Number(admissionSetting?.value))
        ? Math.max(0, Number(admissionSetting.value))
        : 500;
    }
    const grossTotal = Math.round((Number(plan.price || 0) + admissionFee) * 100) / 100;
    let discountAmount = 0;
    if (['admin', 'reception'].includes(req.user?.role) && rawDiscount !== undefined && rawDiscount !== '') {
      discountAmount = Math.round(Number(rawDiscount) * 100) / 100;
      if (!Number.isFinite(discountAmount) || discountAmount < 0) {
        return res.status(400).json({ success: false, error: 'Invalid discount amount' });
      }
      const maxDiscount = Math.round(grossTotal * 0.8 * 100) / 100;
      if (discountAmount > maxDiscount) {
        return res.status(400).json({ success: false, error: `Discount cannot exceed 80% of bill amount (max ₹${maxDiscount})` });
      }
    }
    const netTotal = Math.max(0, Math.round((grossTotal - discountAmount) * 100) / 100);

    // Create membership
    const membership = await MemberMembership.create({
      member: memberId,
      membershipPlan: planId,
      startDate,
      endDate,
      ...credits,
      status: netTotal === 0 ? 'active' : 'pending',
      paymentStatus: netTotal === 0 ? 'paid' : 'pending',
      admissionFee,
      discountAmount,
      discountReason: discountAmount > 0 && discountReason ? String(discountReason).trim() : undefined,
      totalAmount: netTotal,
      pendingAmount: netTotal,
      action: 'new_membership',
    });

    membership.requestedSlot = slotId;
    membership.requestedTrainer = trainerId;
    await membership.save();

    res.status(201).json({
      success: true,
      data: membership,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Renew membership
// @route   POST /api/memberships/:id/renew
// @access  Private (Admin, Reception)
exports.renewMembership = async (req, res, next) => {
  try {
    const existingMembership = await MemberMembership.findById(req.params.id);
    
    if (!existingMembership) {
      return res.status(404).json({
        success: false,
        error: 'Membership not found',
      });
    }
    if (req.user?.role === 'member') {
      const ownMember = await MemberProfile.findOne({ user: req.user.id }).select('_id');
      if (!ownMember || existingMembership.member.toString() !== ownMember._id.toString()) {
        return res.status(403).json({ success: false, error: 'Not authorized to renew this membership' });
      }
    }
    if (await MemberMembership.exists({ member: existingMembership.member, status: 'pending' })) {
      return res.status(409).json({ success: false, error: 'This member already has an unpaid membership request' });
    }

    const { planId, discountAmount: rawDiscount, discountReason } = req.body;
    const plan = await MembershipPlan.findOne({ _id: planId, status: 'active' });
    
    if (!plan) {
      return res.status(404).json({
        success: false,
        error: 'Plan not found',
      });
    }
    if (req.body.slotId) {
      const slot = await GymTimeSlot.findOne({
        _id: req.body.slotId,
        status: 'active',
        $or: [{ eligiblePlans: { $size: 0 } }, { eligiblePlans: plan._id }],
      });
      if (!slot) return res.status(400).json({ success: false, error: 'Invalid or ineligible time slot' });
      if (slot.maxCapacity > 0 && slot.currentCapacity >= slot.maxCapacity) {
        return res.status(409).json({ success: false, error: 'Selected time slot is full. Please choose another slot.' });
      }
    }
    if (req.body.trainerId &&
        (!await TrainerProfile.exists({ _id: req.body.trainerId, status: 'active' }) ||
         !await TrainerAvailability.exists({ trainer: req.body.trainerId, isActive: true }))) {
      return res.status(400).json({ success: false, error: 'Trainer must be active and have active availability' });
    }

    // Calculate new dates (start from end date of current membership)
    const startDate = existingMembership.endDate > new Date()
      ? new Date(existingMembership.endDate)
      : new Date();
    const endDate = addMonthsClamped(startDate, plan.duration);
    const credits = initializeMembershipCredits(startDate, endDate);

    const grossTotal = Math.round(Number(plan.price || 0) * 100) / 100;
    let discountAmount = 0;
    if (['admin', 'reception'].includes(req.user?.role) && rawDiscount !== undefined && rawDiscount !== '') {
      discountAmount = Math.round(Number(rawDiscount) * 100) / 100;
      if (!Number.isFinite(discountAmount) || discountAmount < 0) {
        return res.status(400).json({ success: false, error: 'Invalid discount amount' });
      }
      const maxDiscount = Math.round(grossTotal * 0.8 * 100) / 100;
      if (discountAmount > maxDiscount) {
        return res.status(400).json({ success: false, error: `Discount cannot exceed 80% of bill amount (max ₹${maxDiscount})` });
      }
    }
    const netTotal = Math.max(0, Math.round((grossTotal - discountAmount) * 100) / 100);

    // Create new membership
    const newMembership = await MemberMembership.create({
      member: existingMembership.member,
      membershipPlan: planId,
      startDate,
      endDate,
      ...credits,
      status: netTotal === 0 ? 'active' : 'pending',
      paymentStatus: netTotal === 0 ? 'paid' : 'pending',
      discountAmount,
      discountReason: discountAmount > 0 && discountReason ? String(discountReason).trim() : undefined,
      totalAmount: netTotal,
      pendingAmount: netTotal,
      action: 'renewal',
      requestedSlot: req.body.slotId,
      requestedTrainer: req.body.trainerId,
    });

    res.status(201).json({
      success: true,
      data: newMembership,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Upgrade/Downgrade membership
// @route   POST /api/memberships/:id/change
// @access  Private (Admin, Reception)
exports.changeMembership = async (req, res, next) => {
  try {
    const existingMembership = await MemberMembership.findById(req.params.id);
    
    if (!existingMembership) {
      return res.status(404).json({
        success: false,
        error: 'Membership not found',
      });
    }
    if (req.user?.role === 'member') {
      const ownMember = await MemberProfile.findOne({ user: req.user.id }).select('_id');
      if (!ownMember || existingMembership.member.toString() !== ownMember._id.toString()) {
        return res.status(403).json({ success: false, error: 'Not authorized to renew this membership' });
      }
    }
    if (await MemberMembership.exists({ member: existingMembership.member, status: 'pending' })) {
      return res.status(409).json({ success: false, error: 'This member already has an unpaid membership request' });
    }

    const { planId, action } = req.body;
    if (!['upgrade', 'downgrade'].includes(action)) {
      return res.status(400).json({ success: false, error: 'Choose upgrade or downgrade' });
    }
    if (action === 'downgrade') {
      return res.status(409).json({
        success: false,
        error: 'Downgrades must be scheduled at renewal until a credit and refund policy is configured.',
      });
    }
    const plan = await MembershipPlan.findOne({ _id: planId, status: 'active' });
    
    if (!plan) {
      return res.status(404).json({
        success: false,
        error: 'Plan not found',
      });
    }

    // Calculate prorated amount (if upgrading)
    let amount = plan.price;
    if (action === 'upgrade') {
      const oldPlan = await MembershipPlan.findById(existingMembership.membershipPlan);
      if (!oldPlan || existingMembership.status !== 'active' || existingMembership.paymentStatus !== 'paid') {
        return res.status(409).json({ success: false, error: 'An active, paid membership is required for an upgrade' });
      }
      const now = new Date();
      if (existingMembership.startDate > now || existingMembership.endDate <= now ||
          plan.price <= oldPlan.price) {
        return res.status(409).json({ success: false, error: 'The selected plan must be a higher-priced plan than the current active membership' });
      }
      const millisecondsPerDay = 1000 * 60 * 60 * 24;
      const totalDays = Math.max(1, Math.ceil(
        (existingMembership.endDate - existingMembership.startDate) / millisecondsPerDay
      ));
      const remainingDays = Math.min(totalDays, Math.ceil(
        (existingMembership.endDate - now) / millisecondsPerDay
      ));
      amount = Math.round(
        (plan.price - oldPlan.price) * remainingDays / totalDays * 100
      ) / 100;
    }

    if (amount <= 0) {
      return res.status(400).json({ success: false, error: 'The selected plan does not produce a payable upgrade balance' });
    }
    const changeStart = new Date();
    const changeCredits = initializeMembershipCredits(changeStart, existingMembership.endDate);
    const changedMembership = await MemberMembership.create({
      member: existingMembership.member,
      membershipPlan: planId,
      startDate: changeStart,
      endDate: existingMembership.endDate,
      ...changeCredits,
      status: 'pending',
      paymentStatus: 'pending',
      amountPaid: 0,
      totalAmount: amount,
      pendingAmount: amount,
      action,
      requestedSlot: existingMembership.requestedSlot,
      requestedTrainer: existingMembership.requestedTrainer,
    });

    res.status(200).json({
      success: true,
      data: changedMembership,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Cancel membership
// @route   POST /api/memberships/:id/cancel
// @access  Private (Admin)
exports.cancelMembership = async (req, res, next) => {
  const session = await MemberMembership.startSession();
  try {
    let membership;
    await session.withTransaction(async () => {
      membership = await MemberMembership.findById(req.params.id).session(session);
      if (!membership) {
        const error = new Error('Membership not found');
        error.statusCode = 404;
        throw error;
      }
      if (membership.status === 'cancelled') {
        const error = new Error('Membership is already cancelled');
        error.statusCode = 409;
        throw error;
      }
      membership.status = 'cancelled';
      await membership.save({ session });

      const allocation = await MemberSlotAllocation.findOneAndUpdate({
        membership: membership._id,
        status: 'active',
      }, { $set: { status: 'cancelled', endDate: new Date() } }, {
        returnDocument: 'after',
        session,
      });
      if (allocation) {
        const slot = await GymTimeSlot.findOneAndUpdate({
          _id: allocation.timeSlot,
          currentCapacity: { $gt: 0 },
        }, { $inc: { currentCapacity: -1 } }, { session });
        if (!slot) {
          const error = new Error('Slot capacity is inconsistent; membership cancellation was not applied');
          error.statusCode = 409;
          throw error;
        }
      }

      const member = await MemberProfile.findById(membership.member).session(session);
      if (member) {
        const otherActiveMembership = await MemberMembership.exists({
        member: member._id,
        _id: { $ne: membership._id },
        status: 'active',
        paymentStatus: 'paid',
        startDate: { $lte: new Date() },
        endDate: { $gte: new Date() },
        }).session(session);
        member.membershipStatus = otherActiveMembership ? 'active' : 'none';
        await member.save({ session });
      }
    });

    res.status(200).json({
      success: true,
      data: membership,
    });
  } catch (error) {
    next(error);
  } finally {
    await session.endSession();
  }
};

// @desc    Freeze membership
// @route   POST /api/memberships/:id/freeze
// @access  Private (Admin)
const setFrozen = async (req, res, next, freeze) => {
  const session = await MemberMembership.startSession();
  try {
    let membership;
    await session.withTransaction(async () => {
      membership = await MemberMembership.findById(req.params.id).session(session);
      if (!membership) throw Object.assign(new Error('Membership not found'), { statusCode: 404 });
      if (freeze) {
        if (membership.status !== 'active' || membership.paymentStatus !== 'paid' || membership.startDate > new Date() || membership.endDate <= new Date()) {
          throw Object.assign(new Error('Only a current paid membership can be frozen'), { statusCode: 409 });
        }
        membership.status = 'frozen'; membership.frozenAt = new Date();
      } else {
        if (membership.status !== 'frozen') throw Object.assign(new Error('A valid frozen membership is required'), { statusCode: 409 });
        const frozenDuration = membership.frozenAt ? Math.max(0, Date.now() - membership.frozenAt.getTime()) : 0;
        membership.endDate = new Date(membership.endDate.getTime() + frozenDuration);
        membership.status = 'active'; membership.frozenAt = undefined;
        await MemberSlotAllocation.updateMany({ membership: membership._id, status: 'active' }, { $set: { endDate: membership.endDate } }, { session });
      }
      await membership.save({ session });
      await MemberProfile.updateOne({ _id: membership.member }, { $set: { membershipStatus: freeze ? 'frozen' : 'active' } }, { session });
    });
    res.json({ success: true, data: membership });
  } catch (error) { next(error); } finally { await session.endSession(); }
};
exports.freezeMembership = (req, res, next) => setFrozen(req, res, next, true);
exports.unfreezeMembership = (req, res, next) => setFrozen(req, res, next, false);

exports.updatePendingSelection = async (req, res, next) => {
  try {
    if (req.user?.role === 'member') {
      const ownMember = await MemberProfile.findOne({ user: req.user.id }).select('_id');
      const target = await MemberMembership.findById(req.params.id).select('member');
      if (!target) return res.status(404).json({ success: false, error: 'Membership not found' });
      if (!ownMember || target.member.toString() !== ownMember._id.toString()) {
        return res.status(403).json({ success: false, error: 'Not authorized to update this membership' });
      }
    }
    const slot = await GymTimeSlot.findOne({ _id: req.body.slotId, status: 'active' });
    if (!slot) throw Object.assign(new Error('Select an active slot'), { statusCode: 400 });
    if (slot.maxCapacity > 0 && slot.currentCapacity >= slot.maxCapacity) {
      return res.status(409).json({ success: false, error: 'Selected time slot is full. Please choose another slot.' });
    }
    await require('../utils/schedule').validateSlotHours(slot);
    const membership = await MemberMembership.findOneAndUpdate({ _id: req.params.id, status: 'pending' },
      { $set: { requestedSlot: slot._id, requestedTrainer: req.body.trainerId || null } }, { returnDocument: 'after' });
    if (!membership) return res.status(409).json({ success: false, error: 'Only unpaid requests can be updated' });
    res.json({ success: true, data: membership });
  } catch (error) { next(error); }
};

// @desc    One-time edit of Plan From Date (auto-recalculates End Date & days)
// @route   PATCH /api/memberships/:id/start-date
// @access  Private (Admin, Reception)
exports.updateStartDate = async (req, res, next) => {
  try {
    const membership = await MemberMembership.findById(req.params.id)
      .populate('membershipPlan')
      .populate('packagePlans');
    if (!membership) {
      return res.status(404).json({ success: false, error: 'Membership not found' });
    }
    if (membership.status === 'cancelled') {
      return res.status(400).json({ success: false, error: 'Cannot edit start date of a cancelled membership' });
    }

    const editCount = Number(membership.startDateEditCount || 0);
    if (editCount >= 1) {
      return res.status(400).json({
        success: false,
        error: 'Plan From Date can only be edited once (0 edits remaining).',
      });
    }

    const { startDate: rawStartDate } = req.body;
    if (!rawStartDate) {
      return res.status(400).json({ success: false, error: 'Please provide a valid start date' });
    }
    const newStartDate = new Date(rawStartDate);
    if (Number.isNaN(newStartDate.getTime())) {
      return res.status(400).json({ success: false, error: 'Invalid start date' });
    }

    const planDurations = [
      membership.membershipPlan?.duration,
      ...(Array.isArray(membership.packagePlans) ? membership.packagePlans.map((p) => p?.duration) : []),
    ]
      .map((d) => Number(d))
      .filter((d) => Number.isFinite(d) && d > 0);
    const durationMonths = planDurations.length ? Math.max(...planDurations) : 1;

    const newEndDate = addMonthsClamped(newStartDate, durationMonths);
    const credits = initializeMembershipCredits(newStartDate, newEndDate);
    const usedDays = Number(membership.usedDays || 0);

    membership.startDate = newStartDate;
    membership.endDate = newEndDate;
    membership.totalDays = credits.totalDays;
    membership.remainingDays = Math.max(0, credits.totalDays - usedDays);
    membership.startDateEditCount = editCount + 1;
    await membership.save();

    await MemberSlotAllocation.updateMany(
      { membership: membership._id, status: 'active' },
      { $set: { startDate: newStartDate, endDate: newEndDate } }
    );

    res.status(200).json({
      success: true,
      data: membership,
    });
  } catch (error) {
    next(error);
  }
};
