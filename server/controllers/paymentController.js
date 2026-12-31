const dateRange = require('../utils/dateRange');
const { assignTrainer } = require('../services/allocationService');
const { validateSlotHours } = require('../utils/schedule');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const Payment = require('../models/Payment');
const MemberMembership = require('../models/MemberMembership');
const MemberProfile = require('../models/MemberProfile');
const MemberSlotAllocation = require('../models/MemberSlotAllocation');
const GymTimeSlot = require('../models/GymTimeSlot');
const RegistrationDraft = require('../models/RegistrationDraft');
const TrainerProfile = require('../models/TrainerProfile');
const TrainerClientAllocation = require('../models/TrainerClientAllocation');
const TrainerAvailability = require('../models/TrainerAvailability');
const User = require('../models/User');
const MembershipPlan = require('../models/MembershipPlan');
const SystemSetting = require('../models/SystemSetting');
const crypto = require('crypto');
const mongoose = require('mongoose');
const { addMonthsClamped } = require('../utils/date');
const { initializeMembershipCredits } = require('../utils/membershipCredits');
const config = require('../config/env');
const { sendPaymentReceiptWhatsApp } = require('../utils/whatsappReceipt');
const { generateReceiptPdfBuffer } = require('../utils/pdfReceiptGenerator');

// Generate unique transaction ID
const generateTransactionId = () => {
  return `TXN${Date.now()}${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
};
const matchesIdempotentPaymentRequest = (payment, { memberId, membershipId, amount }) =>
  payment.member.toString() === String(memberId) &&
  payment.membership?.toString() === String(membershipId) &&
  Number(payment.amount) === Number(amount);

// @desc    Get all payments
// @route   GET /api/payments
// @access  Private (Admin, Reception)
exports.getPayments = async (req, res, next) => {
  try {
    // Reconcile any membership with a refunded payment so pendingAmount reflects actual completed payments
    const refundedMembershipIds = await Payment.distinct('membership', {
      paymentStatus: 'refunded',
      membership: { $ne: null },
    });
    if (refundedMembershipIds.length > 0) {
      const refundedMemberships = await MemberMembership.find({
        _id: { $in: refundedMembershipIds },
        status: { $ne: 'cancelled' },
      });
      if (refundedMemberships.length > 0) {
        const completedSums = await Payment.aggregate([
          { $match: { membership: { $in: refundedMemberships.map((m) => m._id) }, paymentStatus: 'completed' } },
          { $group: { _id: '$membership', totalPaid: { $sum: '$amount' } } },
        ]);
        const paidMap = new Map(completedSums.map((c) => [String(c._id), Number(c.totalPaid || 0)]));
        for (const m of refundedMemberships) {
          const actualPaid = paidMap.get(String(m._id)) || 0;
          const expectedPending = Math.max(0, Math.round((Number(m.totalAmount || 0) - actualPaid) * 100) / 100);
          const expectedStatus = expectedPending === 0 ? 'paid' : (actualPaid > 0 ? 'partial' : 'pending');
          if (m.amountPaid !== actualPaid || m.pendingAmount !== expectedPending || m.paymentStatus !== expectedStatus) {
            await MemberMembership.updateOne(
              { _id: m._id },
              { $set: { amountPaid: actualPaid, pendingAmount: expectedPending, paymentStatus: expectedStatus } }
            );
          }
        }
      }
    }

    // Clean up any stale pending Payment rows whose membership is already fully paid
    const paidMemberships = await MemberMembership.find({
      $or: [{ pendingAmount: { $lte: 0 } }, { paymentStatus: 'paid' }],
    }).select('_id').lean();
    if (paidMemberships.length > 0) {
      await Payment.deleteMany({
        membership: { $in: paidMemberships.map((m) => m._id) },
        paymentStatus: 'pending',
      });
    }

    // Ensure any membership with an outstanding balance has a corresponding pending Payment row
    const dueMemberships = await MemberMembership.find({
      pendingAmount: { $gt: 0 },
      status: { $ne: 'cancelled' },
    }).select('member pendingAmount lastPaymentDate updatedAt').lean();
    if (dueMemberships.length > 0) {
      const existingPendingIds = new Set(
        (await Payment.distinct('membership', {
          membership: { $in: dueMemberships.map((m) => m._id) },
          paymentStatus: 'pending',
        })).map(String)
      );
      const missing = dueMemberships.filter((m) => !existingPendingIds.has(String(m._id)));
      if (missing.length > 0) {
        await Payment.insertMany(
          missing.map((m) => ({
            member: m.member,
            membership: m._id,
            transactionId: generateTransactionId(),
            amount: m.pendingAmount,
            paymentMethod: 'cash',
            paymentStatus: 'pending',
            paymentDate: m.lastPaymentDate || m.updatedAt || new Date(),
            action: 'pending_dues',
            notes: 'Remaining pending balance',
          }))
        );
      }
    }

    const query = {};
    if (req.query.startDate || req.query.endDate) {
      query.paymentDate = dateRange(req.query.startDate, req.query.endDate);
    }
    if (req.query.paymentStatus && req.query.paymentStatus !== 'all') {
      query.paymentStatus = req.query.paymentStatus;
    }
    if (req.query.paymentMethod && req.query.paymentMethod !== 'all') {
      query.paymentMethod = req.query.paymentMethod;
    }
    const payments = await Payment.find(query)
      .populate('member', 'memberId fullName mobileNumber')
      .populate({
        path: 'membership',
        select: 'startDate endDate pendingAmount totalAmount amountPaid paymentStatus status membershipPlan packagePlans requestedSlot',
        populate: [
          { path: 'membershipPlan', select: 'name duration' },
          { path: 'packagePlans', select: 'name duration' },
          { path: 'requestedSlot', select: 'name startTime endTime' },
        ],
      })
      .sort({ paymentDate: -1 })
      .lean();

    // Fallback: attach active slot allocation if membership.requestedSlot is not set
    const memberIdsNeedingSlot = [...new Set(
      payments
        .filter((p) => p.member?._id && !p.membership?.requestedSlot)
        .map((p) => String(p.member._id))
    )];
    if (memberIdsNeedingSlot.length > 0) {
      const MemberSlotAllocation = require('../models/MemberSlotAllocation');
      const allocations = await MemberSlotAllocation.find({
        member: { $in: memberIdsNeedingSlot },
        status: 'active',
      })
        .populate('timeSlot', 'name startTime endTime')
        .lean();
      const slotByMember = new Map(allocations.map((a) => [String(a.member), a.timeSlot]));
      for (const p of payments) {
        if (p.member?._id && !p.membership?.requestedSlot) {
          const fallbackSlot = slotByMember.get(String(p.member._id));
          if (fallbackSlot) {
            p.allocatedSlot = fallbackSlot;
          }
        }
      }
    }

    res.status(200).json({
      success: true,
      count: payments.length,
      data: payments,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single payment
// @route   GET /api/payments/:id
// @access  Private
exports.getPayment = async (req, res, next) => {
  try {
    const payment = await Payment.findById(req.params.id)
      .populate('member', 'memberId fullName mobileNumber address')
      .populate({
        path: 'membership',
        select: 'membershipPlan startDate endDate totalAmount amountPaid pendingAmount status paymentStatus action',
        populate: { path: 'membershipPlan', select: 'name duration description' },
      });

    if (!payment) {
      return res.status(404).json({
        success: false,
        error: 'Payment not found',
      });
    }

    res.status(200).json({
      success: true,
      data: {
        ...payment.toObject(),
        receiptIssuer: {
          name: config.gym.name,
          address: config.gym.address,
          phone: config.gym.phone,
          email: config.gym.email,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get member's payment history
// @route   GET /api/payments/member/:memberId
// @access  Private
exports.getMemberPayments = async (req, res, next) => {
  try {
    const payments = await Payment.find({ member: req.params.memberId })
      .populate('membership')
      .sort({ paymentDate: -1 });

    res.status(200).json({
      success: true,
      count: payments.length,
      data: payments,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create payment record
// @route   POST /api/payments
// @access  Private (Admin, Reception)
exports.createPayment = (req, res, next) => exports.settlePayment(req, res, next);
exports.settlePayment = async (req, res, next, verifiedCheckout = null) => {
  try {
    const { memberId, membershipId, amount, paymentMethod, action, notes, cashReceived, paymentDate, discountAmount: rawDiscount = 0, discountReason } = req.body;
    const effectivePaymentDate = paymentDate ? new Date(paymentDate) : new Date();
    if (Number.isNaN(effectivePaymentDate.getTime())) {
      return res.status(400).json({ success: false, error: 'Invalid payment date' });
    }
    const rawIdempotencyKey = req.get('Idempotency-Key') || req.body.idempotencyKey;
    const idempotencyKey = typeof rawIdempotencyKey === 'string' ? rawIdempotencyKey.trim() : '';
    if (!idempotencyKey || idempotencyKey.length > 128) {
      return res.status(400).json({ success: false, error: 'A valid Idempotency-Key is required' });
    }
    if (!mongoose.isValidObjectId(memberId) || !mongoose.isValidObjectId(membershipId)) {
      return res.status(400).json({ success: false, error: 'Valid member and membership IDs are required' });
    }
    if (action !== undefined &&
        !['new_membership', 'renewal', 'upgrade', 'downgrade', 'pending_dues'].includes(action)) {
      return res.status(400).json({ success: false, error: 'Invalid payment action' });
    }
    if (notes !== undefined && (typeof notes !== 'string' || notes.length > 500)) {
      return res.status(400).json({ success: false, error: 'Payment notes must be 500 characters or fewer' });
    }
    const manualMethods = ['cash', 'upi', 'card'];
    if (!verifiedCheckout && (!manualMethods.includes(paymentMethod) || cashReceived !== true)) {
      return res.status(400).json({
        success: false,
        error: 'Only staff-confirmed manual payments (Cash, UPI, or Card) can be recorded through this endpoint.',
      });
    }
    const parsedDiscountReq = ['admin', 'reception'].includes(req.user?.role) && rawDiscount !== undefined && rawDiscount !== ''
      ? Math.round(Number(rawDiscount) * 100) / 100
      : 0;
    if (!Number.isFinite(parsedDiscountReq) || parsedDiscountReq < 0) {
      return res.status(400).json({ success: false, error: 'Invalid discount amount' });
    }
    const parsedAmountReq = Number(amount);
    if (!Number.isFinite(parsedAmountReq) || parsedAmountReq < 0 || (parsedAmountReq === 0 && parsedDiscountReq <= 0) || Math.abs(parsedAmountReq * 100 - Math.round(parsedAmountReq * 100)) > 0.000001) {
      return res.status(400).json({ success: false, error: 'Payment amount must be greater than zero' });
    }

    const prior = await Payment.findOne({ idempotencyKey });
    if (prior) {
      if (!matchesIdempotentPaymentRequest(prior, { memberId, membershipId, amount })) {
        return res.status(409).json({ success: false, error: 'Idempotency key was already used for a different payment request' });
      }
      return res.status(200).json({ success: true, data: prior, idempotentReplay: true });
    }
    const session = await MemberProfile.startSession();
    let payment;
    try {
      await session.withTransaction(async () => {
        const member = await MemberProfile.findById(memberId).session(session);
        if (!member) {
          const error = new Error('Member not found');
          error.statusCode = 404;
          throw error;
        }
        const membership = await MemberMembership.findById(membershipId).session(session);
        if (!membership || !membership.member.equals(member._id)) {
          const error = new Error('Membership not found for this member');
          error.statusCode = 404;
          throw error;
        }
        if (['cancelled', 'frozen', 'expired'].includes(membership.status)) {
          const error = new Error('Payments cannot reactivate a cancelled, frozen, or expired membership. Create an eligible renewal instead.');
          error.statusCode = 409;
          throw error;
        }
        if (membership.status === 'active' && membership.endDate < new Date()) {
          const error = new Error('This membership has expired. Create a renewal instead of paying against the expired term.');
          error.statusCode = 409;
          throw error;
        }
        if (verifiedCheckout && (membership.gatewayOrderId !== verifiedCheckout.id ||
            verifiedCheckout.payment_status !== 'paid' || verifiedCheckout.currency !== 'inr' ||
            verifiedCheckout.amount_total !== Math.round(membership.pendingAmount * 100))) {
          throw Object.assign(new Error('Gateway payment does not match this membership balance'), { statusCode: 409 });
        }
        const mathPending = Math.max(0, Math.round((Number(membership.totalAmount || 0) - Number(membership.amountPaid || 0)) * 100) / 100);
        if (mathPending > 0 && Number(membership.pendingAmount || 0) !== mathPending) {
          membership.pendingAmount = mathPending;
          membership.paymentStatus = Number(membership.amountPaid || 0) > 0 ? 'partial' : 'pending';
        } else if (membership.paymentStatus === 'paid' || Number(membership.pendingAmount) <= 0) {
          const completedSums = await Payment.aggregate([
            { $match: { membership: membership._id, paymentStatus: 'completed' } },
            { $group: { _id: '$membership', totalPaid: { $sum: '$amount' } } },
          ]).session(session);
          const actualPaid = Number(completedSums[0]?.totalPaid || 0);
          const expectedPending = Math.max(0, Math.round((Number(membership.totalAmount || 0) - actualPaid) * 100) / 100);
          if (expectedPending > 0) {
            membership.amountPaid = actualPaid;
            membership.pendingAmount = expectedPending;
            membership.paymentStatus = actualPaid > 0 ? 'partial' : 'pending';
          }
        }
        let due = Number(membership.pendingAmount);
        const paymentAmount = Number(amount);
        if (membership.paymentStatus === 'paid' || due <= 0) {
          const error = new Error(
            `This membership has no outstanding balance (status: ${membership.paymentStatus}, pending: ₹${due}, paid: ₹${membership.amountPaid}, total: ₹${membership.totalAmount})`
          );
          error.statusCode = 409;
          throw error;
        }
        if (parsedDiscountReq > 0) {
          const existingDiscount = Number(membership.discountAmount || 0);
          const originalBill = Math.round((Number(membership.totalAmount || 0) + existingDiscount) * 100) / 100;
          const maxTotalDiscount = Math.round(originalBill * 0.8 * 100) / 100;
          const remainingAllowedDiscount = Math.max(0, Math.round((maxTotalDiscount - existingDiscount) * 100) / 100);
          if (parsedDiscountReq > remainingAllowedDiscount) {
            const error = new Error(`Discount cannot exceed 80% of bill amount (max additional discount: ₹${remainingAllowedDiscount})`);
            error.statusCode = 400;
            throw error;
          }
          if (parsedDiscountReq > due) {
            const error = new Error('Discount cannot exceed the outstanding balance');
            error.statusCode = 400;
            throw error;
          }
          membership.totalAmount = Math.max(0, Math.round((Number(membership.totalAmount || 0) - parsedDiscountReq) * 100) / 100);
          membership.discountAmount = Math.round((Number(membership.discountAmount || 0) + parsedDiscountReq) * 100) / 100;
          if (discountReason && String(discountReason).trim()) {
            membership.discountReason = String(discountReason).trim();
          }
          due = Math.max(0, Math.round((membership.totalAmount - Number(membership.amountPaid || 0)) * 100) / 100);
        }
        if (paymentAmount > due) {
          const error = new Error('Payment cannot exceed the outstanding balance');
          error.statusCode = 400;
          throw error;
        }

        if (membership.action === 'new_membership' && await MemberMembership.exists({
          member: member._id, _id: { $ne: membership._id }, status: 'active', paymentStatus: 'paid',
          endDate: { $gt: new Date() },
        }).session(session)) throw Object.assign(new Error('A current membership exists. Use renewal or upgrade.'), { statusCode: 409 });
        const registration = await RegistrationDraft.findOne({ member: member._id }).session(session);
        const planId = membership.membershipPlan;
        const fullyPaid = paymentAmount === due;
        let existingAllocation;
        if (fullyPaid) {
          existingAllocation = await MemberSlotAllocation.findOne({
            member: member._id,
            status: 'active',
          }).session(session);
          const requestedTrainer = membership.requestedTrainer !== undefined ? membership.requestedTrainer : registration?.selection?.trainer;
          if (requestedTrainer && !await TrainerClientAllocation.exists({ member: member._id, status: 'active' }).session(session)) {
            const requestedSlotId = membership.requestedSlot || registration?.selection?.slot || existingAllocation?.timeSlot;
            const slot = await GymTimeSlot.findById(requestedSlotId).session(session);
            await assignTrainer({ trainerId: requestedTrainer, memberId: member._id, slot, session, assignedBy: req.user.id });
          }
        }

        const pendingPayment = await Payment.findOne({
          membership: membership._id,
          paymentStatus: 'pending',
        }).session(session);
        if (pendingPayment) {
          pendingPayment.amount = paymentAmount;
          pendingPayment.paymentMethod = verifiedCheckout ? 'online_gateway' : paymentMethod;
          if (verifiedCheckout) pendingPayment.gatewayTransactionId = verifiedCheckout.payment_intent;
          pendingPayment.paymentStatus = 'completed';
          pendingPayment.paymentDate = effectivePaymentDate;
          pendingPayment.processedBy = req.user.id;
          pendingPayment.idempotencyKey = idempotencyKey;
          pendingPayment.notes = notes || pendingPayment.notes;
          payment = await pendingPayment.save({ session });
        } else {
          [payment] = await Payment.create([{
            member: member._id,
            membership: membership._id,
            transactionId: generateTransactionId(),
            idempotencyKey,
            amount: paymentAmount,
            paymentMethod: verifiedCheckout ? 'online_gateway' : paymentMethod,
            gatewayTransactionId: verifiedCheckout?.payment_intent,
            paymentStatus: 'completed',
            paymentDate: effectivePaymentDate,
            action: action || 'pending_dues',
            notes,
            processedBy: req.user.id,
          }], { session });
        }

        const wasPending = membership.status === 'pending';
        membership.amountPaid = Math.round((Number(membership.amountPaid || 0) + paymentAmount) * 100) / 100;
        membership.pendingAmount = Math.max(0, Math.round((Number(membership.totalAmount || 0) - membership.amountPaid) * 100) / 100);
        membership.paymentStatus = membership.pendingAmount === 0
          ? 'paid'
          : (membership.amountPaid > 0 ? 'partial' : 'pending');
        if (membership.pendingAmount > 0) {
          await Payment.create([{
            member: member._id,
            membership: membership._id,
            transactionId: generateTransactionId(),
            amount: membership.pendingAmount,
            paymentMethod: 'cash',
            paymentStatus: 'pending',
            paymentDate: effectivePaymentDate,
            action: 'pending_dues',
            notes: `Remaining balance after ₹${paymentAmount} instalment`,
          }], { session });
        } else {
          await Payment.deleteMany({
            membership: membership._id,
            paymentStatus: 'pending',
            _id: { $ne: payment._id },
          }).session(session);
        }
        membership.lastPaymentDate = effectivePaymentDate;
        membership.gatewayOrderId = undefined;
        membership.checkoutAttempt = undefined;
        if (wasPending && paymentAmount > 0) {
          const plan = await MembershipPlan.findById(membership.membershipPlan).session(session);
          if (!plan) {
            const error = new Error('Membership plan is no longer available');
            error.statusCode = 409;
            throw error;
          }
          membership.status = 'active';
          if (membership.action === 'new_membership') {
            membership.startDate = membership.startDate || effectivePaymentDate;
            let effectiveDuration = plan.duration;
            if (membership.packagePlans?.length > 1) {
              const pkgPlans = await MembershipPlan.find({ _id: { $in: membership.packagePlans } }).session(session);
              if (pkgPlans.length) {
                effectiveDuration = Math.max(...pkgPlans.map((p) => Number(p.duration || 1)));
              }
            }
            membership.endDate = addMonthsClamped(membership.startDate, effectiveDuration);
          } else if (membership.action === 'renewal') {
            const current = await MemberMembership.findOne({
              member: member._id,
              status: 'active',
              _id: { $ne: membership._id },
            }).sort({ endDate: -1 }).session(session);
            membership.startDate = current && current.endDate > new Date()
              ? current.endDate
              : effectivePaymentDate;
            membership.endDate = addMonthsClamped(membership.startDate, plan.duration);
          }
          const credits = initializeMembershipCredits(membership.startDate, membership.endDate);
          membership.totalDays = credits.totalDays;
          membership.usedDays = 0;
          membership.remainingDays = credits.remainingDays;
          membership.holdExpiresAt = credits.holdExpiresAt;
        }
        if (wasPending || fullyPaid) {
          const requestedSlot = membership.requestedSlot ||
            registration?.selection?.slot ||
            existingAllocation?.timeSlot;
          const renewalStartsLater = membership.action === 'renewal' &&
            membership.startDate > new Date() &&
            Boolean(existingAllocation);
          if (renewalStartsLater && requestedSlot &&
              !existingAllocation.timeSlot.equals(requestedSlot)) {
            const error = new Error('A future renewal must retain the current time slot; schedule slot changes separately after the renewal starts.');
            error.statusCode = 409;
            throw error;
          }
          if (renewalStartsLater) {
            existingAllocation.endDate = membership.endDate;
            await existingAllocation.save({ session });
          }
          if (!renewalStartsLater && requestedSlot &&
              (!existingAllocation || !existingAllocation.timeSlot.equals(requestedSlot))) {
            const slot = await GymTimeSlot.findOneAndUpdate({
              _id: requestedSlot,
              status: 'active',
              $expr: { $lt: ['$currentCapacity', '$maxCapacity'] },
            }, { $inc: { currentCapacity: 1 } }, { returnDocument: 'after', session });
            if (!slot) {
              const error = new Error('The requested time slot is no longer available. Select another slot before accepting payment.');
              error.statusCode = 409;
              throw error;
            }
            await validateSlotHours(slot, session);
            if (existingAllocation) {
              existingAllocation.status = 'cancelled';
              existingAllocation.endDate = new Date();
              await existingAllocation.save({ session });
              const oldSlot = await GymTimeSlot.findOneAndUpdate({
                _id: existingAllocation.timeSlot,
                currentCapacity: { $gt: 0 },
              }, { $inc: { currentCapacity: -1 } }, { session });
              if (!oldSlot) {
                const error = new Error('Existing slot capacity is inconsistent; payment was not accepted');
                error.statusCode = 409;
                throw error;
              }
            }
            await MemberSlotAllocation.create([{
              member: member._id,
              timeSlot: slot._id,
              membership: membership._id,
              startDate: membership.startDate,
              endDate: membership.endDate,
              allocatedBy: req.user.id,
            }], { session });
          } else if (existingAllocation && !renewalStartsLater) {
            const retainedSlot = await GymTimeSlot.findById(existingAllocation.timeSlot).session(session);
            if (retainedSlot && retainedSlot.status === 'active') {
              await validateSlotHours(retainedSlot, session);
            }
            existingAllocation.membership = membership._id;
            existingAllocation.startDate = membership.startDate;
            existingAllocation.endDate = membership.endDate;
            await existingAllocation.save({ session });
          }
        }
        if ((wasPending || fullyPaid) && membership.action === 'upgrade') {
          await MemberMembership.updateMany({
            member: member._id,
            status: 'active',
            _id: { $ne: membership._id },
          }, { $set: { status: 'expired' } }, { session });
        }
        await membership.save({ session });

        const membershipIsCurrent = membership.status === 'active' &&
          ['paid', 'partial'].includes(membership.paymentStatus) &&
          membership.endDate >= new Date();
        if ((wasPending || fullyPaid) && membershipIsCurrent) {
          if (member.registrationStatus === 'pending_payment') {
            member.registrationStatus = 'active';
            await User.updateOne({ _id: member.user, isActive: false }, { $set: { isActive: true } }, { session });
          }
          member.membershipStatus = 'active';
          await member.save({ session });
        }
        await Notification.create([{
          recipient: member.user, type: 'payment_receipt', title: 'Payment received',
          message: `Payment ${payment.transactionId}: INR ${payment.amount}. Membership ${membership.status}.`,
          relatedData: { payment: payment._id, membership: membership._id }, deliveryStatus: 'sent', sentVia: ['in_app'],
        }], { session });
        await AuditLog.create([{ user: req.user.id, action: 'settle_payment', entityType: 'payment',
          entityId: payment._id, changes: { transactionId: payment.transactionId, method: payment.paymentMethod } }], { session });
        if (registration && (wasPending || fullyPaid) && membershipIsCurrent) {
          registration.status = 'completed';
          await registration.save({ session });
        }
      });
    } finally {
      await session.endSession();
    }
    res.status(201).json({ success: true, data: payment });
  } catch (error) {
    if (error.code === 11000 && (req.get('Idempotency-Key') || req.body.idempotencyKey)) {
      const prior = await Payment.findOne({ idempotencyKey: req.get('Idempotency-Key') || req.body.idempotencyKey });
      if (prior && matchesIdempotentPaymentRequest(prior, req.body)) {
        return res.status(200).json({ success: true, data: prior, idempotentReplay: true });
      }
      if (prior) {
        return res.status(409).json({ success: false, error: 'Idempotency key was already used for a different payment request' });
      }
    }
    next(error);
  }
};

// @desc    Process online payment (gateway integration placeholder)
// @route   POST /api/payments/online
// @access  Public
exports.processOnlinePayment = async (req, res, next) => {
  const error = new Error('Online payment processing is unavailable until a payment provider and server-side verification flow are configured.');
  error.statusCode = 503;
  next(error);
};

// @desc    Refund payment
// @route   POST /api/payments/:id/refund
// @access  Private (Admin)
exports.refundPayment = (req, res, next) => exports.settleRefund(req, res, next);
exports.settleRefund = async (req, res, next, verifiedRefund = null) => {
  try {
    const { reason, cashRefunded } = req.body;
    if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > 500) {
      return res.status(400).json({ success: false, error: 'A refund reason of 1-500 characters is required' });
    }
    const payment = await Payment.findById(req.params.id);
    
    if (!payment) {
      return res.status(404).json({
        success: false,
        error: 'Payment not found',
      });
    }

    if (payment.paymentStatus === 'refunded') return res.json({ success: true, data: payment, idempotentReplay: true });
    if (payment.paymentStatus !== 'completed') {
      return res.status(400).json({
        success: false,
        error: 'Can only refund completed payments',
      });
    }

    if (!['cash', 'upi', 'card'].includes(payment.paymentMethod) || cashRefunded !== true) {
      return res.status(400).json({
        success: false,
        error: 'Confirm that the manual refund (Cash / UPI / Card) has been returned. Online gateway refunds are disabled.',
      });
    }

    const session = await Payment.startSession();
    try {
      await session.withTransaction(async () => {
        const currentPayment = await Payment.findOne({
          _id: payment._id,
          paymentStatus: 'completed',
        }).session(session);
        if (!currentPayment) {
          const error = new Error('Payment has already been refunded or changed');
          error.statusCode = 409;
          throw error;
        }
        currentPayment.paymentStatus = 'refunded';
        currentPayment.refunds.push({
          amount: currentPayment.amount,
          reason: reason.trim(),
          processedBy: req.user.id,
          gatewayRefundId: verifiedRefund?.id,
        });
        await currentPayment.save({ session });
        if (currentPayment.membership) {
          const membership = await MemberMembership.findById(currentPayment.membership).session(session);
          if (membership) {
            membership.amountPaid = Math.max(0, membership.amountPaid - currentPayment.amount);
            membership.pendingAmount = Math.min(
              membership.totalAmount,
              membership.pendingAmount + currentPayment.amount
            );
            membership.paymentStatus = membership.pendingAmount === 0
              ? 'paid'
              : (membership.amountPaid > 0 ? 'partial' : 'pending');
            membership.gatewayOrderId = undefined;
            membership.checkoutAttempt = undefined;
            await membership.save({ session });

            if (membership.pendingAmount > 0) {
              const existingPending = await Payment.findOne({
                membership: membership._id,
                paymentStatus: 'pending',
              }).session(session);
              if (existingPending) {
                existingPending.amount = membership.pendingAmount;
                existingPending.paymentDate = new Date();
                existingPending.notes = `Pending balance after refund of ₹${currentPayment.amount} (${reason.trim()})`;
                await existingPending.save({ session });
              } else {
                await Payment.create([{
                  member: membership.member,
                  membership: membership._id,
                  transactionId: generateTransactionId(),
                  amount: membership.pendingAmount,
                  paymentMethod: currentPayment.paymentMethod || 'cash',
                  paymentStatus: 'pending',
                  paymentDate: new Date(),
                  action: currentPayment.action || 'pending_dues',
                  notes: `Pending balance after refund of ₹${currentPayment.amount} (${reason.trim()})`,
                }], { session });
              }
            }
          }
        }
        await AuditLog.create([{ user: req.user.id, action: 'refund_confirmed', entityType: 'payment', entityId: payment._id, changes: { amount: payment.amount, gatewayRefundId: verifiedRefund?.id } }], { session });
      });
    } finally {
      await session.endSession();
    }

    const updatedPayment = await Payment.findById(payment._id);
    res.status(200).json({
      success: true,
      data: updatedPayment,
      message: 'Refund confirmed. Original transaction and refund reason are retained for audit.',
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get pending dues
// @route   GET /api/payments/pending-dues
// @access  Private (Admin, Reception)
exports.getPendingDues = async (req, res, next) => {
  try {
    const pendingMemberships = await MemberMembership.find({
      paymentStatus: { $in: ['pending', 'partial', 'overdue'] },
      status: { $ne: 'cancelled' },
    })
      .populate('member', 'memberId fullName mobileNumber')
      .populate('membershipPlan', 'name price')
      .sort({ endDate: 1 });

    const totalPending = pendingMemberships.reduce((sum, m) => sum + m.pendingAmount, 0);

    res.status(200).json({
      success: true,
      count: pendingMemberships.length,
      totalPending,
      data: pendingMemberships,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get revenue report
// @route   GET /api/payments/revenue
// @access  Private (Admin)
exports.getRevenueReport = async (req, res, next) => {
  try {
    const { startDate, endDate } = req.query;
    
    const matchQuery = {
      paymentStatus: 'completed',
    };
    
    if (startDate || endDate) {
      matchQuery.paymentDate = dateRange(startDate, endDate);
    }

    const revenue = await Payment.aggregate([
      { $match: matchQuery },
      {
        $group: {
          _id: {
            year: { $year: '$paymentDate' },
            month: { $month: '$paymentDate' },
          },
          total: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
      { $sort: { '_id.year': -1, '_id.month': -1 } },
    ]);

    const totalRevenue = await Payment.aggregate([
      { $match: matchQuery },
      {
        $group: {
          _id: null,
          total: { $sum: '$amount' },
          count: { $sum: 1 },
        },
      },
    ]);

    res.status(200).json({
      success: true,
      data: {
        monthlyRevenue: revenue,
        totalRevenue: totalRevenue[0] || { total: 0, count: 0 },
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Send Payment Receipt PDF via WhatsApp (Tendigit API)
// @route   POST /api/payments/:id/send-whatsapp
// @access  Private (Admin, Reception)
exports.sendReceiptWhatsApp = async (req, res, next) => {
  try {
    const payment = await Payment.findById(req.params.id)
      .populate('member', 'memberId fullName mobileNumber address dateOfBirth emergencyContactPhone')
      .populate({
        path: 'membership',
        populate: { path: 'membershipPlan', select: 'name duration price durationUnit' },
      });

    if (!payment) {
      return res.status(404).json({ success: false, error: 'Payment not found' });
    }

    const { contactOverride } = req.body || {};
    const result = await sendPaymentReceiptWhatsApp({
      payment,
      contactOverride,
    });

    const updatedPayment = await Payment.findById(payment._id)
      .populate('member', 'memberId fullName mobileNumber address')
      .populate({
        path: 'membership',
        populate: { path: 'membershipPlan', select: 'name duration price durationUnit' },
      });

    return res.status(result.success ? 200 : 400).json({
      success: result.success,
      message: result.message,
      contact: result.contact,
      error: result.error,
      data: updatedPayment,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Download or view receipt PDF directly (public access for WhatsApp cloud & users)
// @route   GET /api/payments/public/:id/receipt-pdf
// @access  Public
exports.downloadReceiptPdf = async (req, res, next) => {
  try {
    const payment = await Payment.findById(req.params.id)
      .populate('member', 'memberId fullName mobileNumber address dateOfBirth emergencyContactPhone')
      .populate({
        path: 'membership',
        populate: { path: 'membershipPlan', select: 'name duration price durationUnit' },
      });

    if (!payment) {
      return res.status(404).json({ success: false, error: 'Payment not found' });
    }

    const pdfBuffer = await generateReceiptPdfBuffer(payment);
    const filename = `Receipt-${payment.transactionId || payment._id}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', pdfBuffer.length);
    if (req.query.download === 'true') {
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    } else {
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    }

    return res.status(200).send(pdfBuffer);
  } catch (error) {
    next(error);
  }
};

