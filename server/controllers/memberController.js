const MemberProfile = require('../models/MemberProfile');
const User = require('../models/User');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const MemberMembership = require('../models/MemberMembership');
const MembershipPlan = require('../models/MembershipPlan');
const GymTimeSlot = require('../models/GymTimeSlot');
const TrainerProfile = require('../models/TrainerProfile');
const TrainerClientAllocation = require('../models/TrainerClientAllocation');
const MemberSlotAllocation = require('../models/MemberSlotAllocation');
const Payment = require('../models/Payment');
const crypto = require('crypto');
const { generateMemberId } = require('../services/memberService');
const { addMonthsClamped } = require('../utils/date');
const { initializeMembershipCredits } = require('../utils/membershipCredits');
const cloudinaryService = require('../services/cloudinaryService');

const memberEditableFields = [
  'fullName',
  'dateOfBirth',
  'gender',
  'mobileNumber',
  'address',
  'emergencyContactName',
  'emergencyContactPhone',
  'height',
  'weight',
  'fitnessGoal',
  'exerciseExperience',
  'previousDiseases',
  'recentOperations',
  'healthNotes',
  'physicalLimitations',
  'profilePicture',
];

// @desc    Get all members
// @route   GET /api/members
// @access  Private (Admin, Reception)
exports.getMembers = async (req, res, next) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const query = {};
    if (req.query.search) {
      const search = String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      query.$or = [
        { fullName: { $regex: search, $options: 'i' } },
        { memberId: { $regex: search, $options: 'i' } },
        { mobileNumber: { $regex: search, $options: 'i' } },
      ];
    }
    if (req.query.status && req.query.status !== 'all') {
      query.registrationStatus = req.query.status;
    }
    if (req.query.membershipStatus && req.query.membershipStatus !== 'all') {
      query.membershipStatus = req.query.membershipStatus;
    }

    if (req.query.search) {
      const email = String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const accounts = await User.find({ email: { $regex: email, $options: 'i' } }).select('_id');
      query.$or.push({ user: { $in: accounts.map(account => account._id) } });
    }
    const enrolledIds = await BiometricEnrollment.distinct('member', {
      isActive: true,
      enrollmentStatus: 'enrolled',
    });
    if (req.query.biometricStatus === 'unenrolled') {
      query._id = { $nin: enrolledIds };
    } else if (req.query.biometricStatus === 'enrolled') {
      query._id = { $in: enrolledIds };
    }

    let membersQuery = MemberProfile.find(query);
    if (req.user.role === 'reception') {
      membersQuery = membersQuery.select(
        '-previousDiseases -recentOperations -healthNotes -physicalLimitations'
      );
    }
    const [members, total] = await Promise.all([
      membersQuery.populate('user', 'email role isActive')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      MemberProfile.countDocuments(query),
    ]);

    const enrolledSet = new Set(enrolledIds.map(id => String(id)));

    // Fetch latest memberships for the returned members
    const memberIds = members.map(m => m._id);
    const memberships = await MemberMembership.find({ member: { $in: memberIds } })
      .populate('membershipPlan', 'name duration durationUnit price')
      .sort({ createdAt: -1 });

    const latestMembershipMap = new Map();
    for (const ms of memberships) {
      const mid = String(ms.member);
      if (!latestMembershipMap.has(mid)) {
        latestMembershipMap.set(mid, ms);
      }
    }

    const enrichedMembers = members.map(m => ({
      ...m.toObject(),
      biometricEnrolled: enrolledSet.has(String(m._id)),
      latestMembership: latestMembershipMap.get(String(m._id)) || null,
    }));

    res.status(200).json({
      success: true,
      data: {
        members: enrichedMembers,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single member
// @route   GET /api/members/:id
// @access  Private
exports.getMember = async (req, res, next) => {
  try {
    const member = await MemberProfile.findById(req.params.id)
      .populate('user', 'email role isActive');

    if (!member) {
      return res.status(404).json({
        success: false,
        error: 'Member not found',
      });
    }

    const memberData = member.toObject();
    if (req.user.role === 'reception') {
      delete memberData.previousDiseases;
      delete memberData.recentOperations;
      delete memberData.healthNotes;
      delete memberData.physicalLimitations;
    }

    // Attach member's active slot and daily gym time
    const MemberSlotAllocation = require('../models/MemberSlotAllocation');
    const slotAlloc = await MemberSlotAllocation.findOne({ member: member._id, status: 'active' })
      .populate('timeSlot', 'name startTime endTime dayOfWeek');
    if (slotAlloc?.timeSlot) {
      memberData.dailyGymTime = `${slotAlloc.timeSlot.startTime} – ${slotAlloc.timeSlot.endTime} (${slotAlloc.timeSlot.name})`;
      memberData.timeSlot = slotAlloc.timeSlot;
    } else {
      memberData.dailyGymTime = 'Flexible Timing';
    }

    // Trainers coach workouts and daily gym sessions; they do not manage membership billing or fees
    if (req.user.role === 'trainer') {
      memberData.latestMembership = null;
    } else {
      const latestMembership = await MemberMembership.findOne({ member: member._id })
        .populate('membershipPlan')
        .populate('requestedSlot')
        .populate('requestedTrainer')
        .sort({ createdAt: -1 });

      memberData.latestMembership = latestMembership || null;
    }

    res.status(200).json({
      success: true,
      data: memberData,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create new member
// @route   POST /api/members
// @access  Private (Admin, Reception)
exports.createMember = async (req, res, next) => {
  return res.status(410).json({
    success: false,
    error: 'Direct member profile creation is disabled. Use the validated member registration workflow.',
  });
};

exports.getMemberProfile = async (req, res, next) => {
  try {
    const member = await MemberProfile.findOne({ user: req.user.id });
    if (!member) {
      return res.status(404).json({ success: false, error: 'Member profile not found' });
    }
    const memberData = member.toObject();
    const latestMembership = await MemberMembership.findOne({ member: member._id })
      .populate('membershipPlan')
      .sort({ createdAt: -1 });
    memberData.latestMembership = latestMembership || null;
    res.status(200).json({ success: true, data: memberData });
  } catch (error) {
    next(error);
  }
};

exports.updateMemberProfile = async (req, res, next) => {
  try {
    const member = await MemberProfile.findOne({ user: req.user.id });
    if (!member) {
      return res.status(404).json({ success: false, error: 'Member profile not found' });
    }
    for (const field of memberEditableFields) {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        member[field] = req.body[field];
      }
    }
    await member.save();
    res.status(200).json({ success: true, data: member });
  } catch (error) {
    next(error);
  }
};

exports.uploadMemberAvatar = async (req, res, next) => {
  try {
    let member;
    if (req.params.id) {
      member = await MemberProfile.findById(req.params.id);
    } else {
      member = await MemberProfile.findOne({ user: req.user.id });
    }

    if (!member) {
      return res.status(404).json({ success: false, error: 'Member profile not found' });
    }

    if (req.body && req.body.profilePicture) {
      member.profilePicture = req.body.profilePicture;
      await member.save();
      return res.status(200).json({
        success: true,
        data: member,
        message: 'Profile picture updated successfully',
      });
    }

    let imageInput = null;
    if (req.file && req.file.buffer) {
      imageInput = req.file.buffer;
    } else if (req.body && req.body.image) {
      imageInput = req.body.image;
    }

    if (!imageInput) {
      return res.status(400).json({ success: false, error: 'Please provide an image' });
    }

    const uploadResult = await cloudinaryService.uploadAvatar(imageInput);
    member.profilePicture = uploadResult.secureUrl || uploadResult.url;
    await member.save();

    res.status(200).json({
      success: true,
      data: member,
      message: 'Profile picture uploaded to Cloudinary successfully',
    });
  } catch (error) {
    if (error.code === 'CLOUDINARY_NOT_CONFIGURED') {
      return res.status(503).json({ success: false, error: error.message });
    }
    next(error);
  }
};

// @desc    Update member
// @route   PUT /api/members/:id
// @access  Private
exports.updateMember = async (req, res, next) => {
  try {
    const member = await MemberProfile.findById(req.params.id);

    if (!member) {
      return res.status(404).json({
        success: false,
        error: 'Member not found',
      });
    }

    for (const field of memberEditableFields) {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        member[field] = req.body[field];
      }
    }

    if (req.user.role === 'admin' && req.body.registrationStatus) {
      member.registrationStatus = req.body.registrationStatus;
      if (['active', 'completed', 'pending', 'pending_registration', 'pending_payment', 'pending_biometric'].includes(req.body.registrationStatus)) {
        await User.updateOne({ _id: member.user }, { $set: { isActive: true } });
      } else if (['suspended', 'inactive'].includes(req.body.registrationStatus)) {
        await User.updateOne({ _id: member.user }, { $set: { isActive: false }, $unset: { refreshTokenHash: 1 } });
      }
    }

    await member.save();

    res.status(200).json({
      success: true,
      data: member,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete member
// @route   DELETE /api/members/:id
// @access  Private (Admin)
exports.deleteMember = async (req, res, next) => {
  try {
    const member = await MemberProfile.findById(req.params.id);

    if (!member) {
      return res.status(404).json({
        success: false,
        error: 'Member not found',
      });
    }

    member.registrationStatus = 'suspended';
    await member.save();
    await User.updateOne({ _id: member.user }, {
      $set: { isActive: false },
      $unset: { refreshTokenHash: 1 },
    });

    res.status(200).json({
      success: true,
      data: { memberId: member.memberId, registrationStatus: member.registrationStatus },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Add old / existing member directly by Admin (with custom subscription period, payment date, admission fee, part/full payment & comments)
// @route   POST /api/members/legacy
// @access  Private (Admin)
exports.createLegacyMember = async (req, res, next) => {
  try {
    const {
      email,
      password,
      fullName,
      dateOfBirth,
      gender,
      mobileNumber,
      address,
      addressDetails,
      emergencyContactName,
      emergencyContactPhone,
      height,
      weight,
      fitnessGoal,
      exerciseExperience,
      previousDiseases,
      recentOperations,
      healthNotes,
      physicalLimitations,
      planId,
      slotId,
      trainerId,
      startDate,
      endDate,
      admissionFee = 0,
      discountAmount = 0,
      discountReason,
      totalAmount,
      amountPaid = 0,
      paymentMethod = 'cash',
      paymentDate,
      notes,
    } = req.body;

    const normalizedEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(fullName || '').trim();
    const cleanPhone = String(mobileNumber || '').trim();
    const cleanEmgName = String(emergencyContactName || '').trim();
    const cleanEmgPhone = String(emergencyContactPhone || '').trim();
    const dob = new Date(dateOfBirth);

    if (!/^\S+@\S+\.\S+$/.test(normalizedEmail) || typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ success: false, error: 'Valid email and password (at least 8 characters) are required.' });
    }
    if (!cleanName || Number.isNaN(dob.getTime()) || !['male', 'female', 'other'].includes(gender) ||
        !/^\d{10}$/.test(cleanPhone) || !cleanEmgName || !/^\d{10}$/.test(cleanEmgPhone)) {
      return res.status(400).json({ success: false, error: 'Provide valid personal details, gender, and 10-digit mobile/emergency contact numbers.' });
    }
    if (!Number.isFinite(Number(height)) || Number(height) <= 0 || !Number.isFinite(Number(weight)) || Number(weight) <= 0 || !fitnessGoal) {
      return res.status(400).json({ success: false, error: 'Valid height, weight, and fitness goal are required.' });
    }
    if (!planId || !slotId) {
      return res.status(400).json({ success: false, error: 'Membership plan and time slot are required.' });
    }
    if (!['cash', 'upi', 'card', 'online_gateway'].includes(paymentMethod)) {
      return res.status(400).json({ success: false, error: 'Invalid payment method.' });
    }

    const existingUser = await User.exists({ email: normalizedEmail });
    if (existingUser) {
      return res.status(409).json({ success: false, error: 'A user with this email already exists.' });
    }

    const plan = await MembershipPlan.findById(planId);
    if (!plan) {
      return res.status(404).json({ success: false, error: 'Selected membership plan not found.' });
    }
    const slot = await GymTimeSlot.findById(slotId);
    if (!slot) {
      return res.status(404).json({ success: false, error: 'Selected time slot not found.' });
    }
    if (trainerId) {
      const trainerExists = await TrainerProfile.exists({ _id: trainerId });
      if (!trainerExists) {
        return res.status(404).json({ success: false, error: 'Selected trainer not found.' });
      }
    }

    const effectivePaymentDate = paymentDate ? new Date(paymentDate) : (startDate ? new Date(startDate) : new Date());
    const subStart = startDate ? new Date(startDate) : effectivePaymentDate;
    const subEnd = endDate ? new Date(endDate) : addMonthsClamped(subStart, plan.duration || 1);
    if (Number.isNaN(effectivePaymentDate.getTime()) || Number.isNaN(subStart.getTime()) || Number.isNaN(subEnd.getTime()) || subEnd <= subStart) {
      return res.status(400).json({ success: false, error: 'Provide valid payment date and subscription start/end dates (end date must be after start date).' });
    }

    const parsedAdmissionFee = Math.max(0, Number(admissionFee) || 0);
    const grossTotal = Math.round((Number(plan.price || 0) + parsedAdmissionFee) * 100) / 100;
    const maxDiscount = Math.round(grossTotal * 0.8 * 100) / 100;
    const rawDiscountNum = Math.round((Number(discountAmount) || 0) * 100) / 100;
    if (!Number.isFinite(rawDiscountNum) || rawDiscountNum < 0) {
      return res.status(400).json({ success: false, error: 'Invalid discount amount' });
    }
    if (rawDiscountNum > maxDiscount) {
      return res.status(400).json({ success: false, error: `Discount cannot exceed 80% of bill amount (max ₹${maxDiscount})` });
    }
    const parsedDiscount = rawDiscountNum;
    const computedTotal = totalAmount !== undefined && totalAmount !== ''
      ? Math.max(0, Number(totalAmount))
      : Math.max(0, Math.round((grossTotal - parsedDiscount) * 100) / 100);
    const paid = Math.max(0, Math.min(computedTotal, Number(amountPaid) || 0));
    const pending = Math.max(0, Math.round((computedTotal - paid) * 100) / 100);
    const paymentStatus = pending === 0 ? 'paid' : (paid > 0 ? 'partial' : 'pending');
    const isExpired = subEnd < new Date();
    const membershipStatus = isExpired ? 'expired' : 'active';

    const session = await User.startSession();
    let created;
    try {
      await session.withTransaction(async () => {
        const [user] = await User.create([{
          email: normalizedEmail,
          password,
          role: 'member',
          isActive: true,
        }], { session });

        const memberCode = await generateMemberId(session);
        const [member] = await MemberProfile.create([{
          user: user._id,
          memberId: memberCode,
          fullName: cleanName,
          dateOfBirth: dob,
          gender,
          mobileNumber: cleanPhone,
          address: address ? String(address).trim() : '',
          addressDetails: addressDetails || undefined,
          emergencyContactName: cleanEmgName,
          emergencyContactPhone: cleanEmgPhone,
          height: Number(height),
          weight: Number(weight),
          fitnessGoal,
          exerciseExperience: exerciseExperience || 'not_applicable',
          previousDiseases: previousDiseases || 'none',
          recentOperations: recentOperations || 'none',
          healthNotes,
          physicalLimitations,
          healthConsentAt: new Date(),
          registrationStatus: 'active',
          membershipStatus: isExpired ? 'expired' : 'active',
        }], { session });

        const credits = initializeMembershipCredits(subStart, subEnd);
        const [membership] = await MemberMembership.create([{
          member: member._id,
          membershipPlan: plan._id,
          packagePlans: [plan._id],
          startDate: subStart,
          endDate: subEnd,
          ...credits,
          status: membershipStatus,
          paymentStatus,
          action: 'new_membership',
          requestedSlot: slot._id,
          requestedTrainer: trainerId || undefined,
          admissionFee: parsedAdmissionFee,
          discountAmount: parsedDiscount,
          discountReason: parsedDiscount > 0 && discountReason ? String(discountReason).trim() : undefined,
          totalAmount: computedTotal,
          amountPaid: paid,
          pendingAmount: pending,
          lastPaymentDate: paid > 0 ? effectivePaymentDate : undefined,
        }], { session });

        let paymentDoc = null;
        const transactionId = `TXN${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
        if (paid > 0) {
          [paymentDoc] = await Payment.create([{
            member: member._id,
            membership: membership._id,
            transactionId,
            idempotencyKey: `legacy-${member._id}-${Date.now()}`,
            amount: paid,
            paymentMethod,
            paymentStatus: 'completed',
            paymentDate: effectivePaymentDate,
            action: 'new_membership',
            notes: notes || `Legacy member entry (Plan: ${plan.name}${parsedAdmissionFee > 0 ? `, Admission Fee: ₹${parsedAdmissionFee}` : ''})`,
            processedBy: req.user.id,
          }], { session });
        } else if (pending > 0) {
          [paymentDoc] = await Payment.create([{
            member: member._id,
            membership: membership._id,
            transactionId,
            amount: pending,
            paymentMethod,
            paymentStatus: 'pending',
            paymentDate: effectivePaymentDate,
            action: 'new_membership',
            notes: notes || `Legacy member pending balance (Plan: ${plan.name})`,
            processedBy: req.user.id,
          }], { session });
        }

        await MemberSlotAllocation.create([{
          member: member._id,
          timeSlot: slot._id,
          membership: membership._id,
          startDate: subStart,
          endDate: subEnd,
          status: isExpired ? 'expired' : 'active',
          allocatedBy: req.user.id,
        }], { session });

        if (!isExpired && slot.status === 'active') {
          await GymTimeSlot.updateOne(
            { _id: slot._id, $expr: { $lt: ['$currentCapacity', '$maxCapacity'] } },
            { $inc: { currentCapacity: 1 } },
            { session }
          );
        }

        if (trainerId && !isExpired) {
          await TrainerClientAllocation.create([{
            member: member._id,
            trainer: trainerId,
            startDate: subStart,
            endDate: subEnd,
            status: 'active',
            allocatedBy: req.user.id,
          }], { session });
        }

        created = { member, membership, payment: paymentDoc };
      });
    } finally {
      await session.endSession();
    }

    res.status(201).json({
      success: true,
      message: `Old member ${created.member.fullName} (${created.member.memberId}) added successfully.`,
      data: created,
    });
  } catch (error) {
    next(error);
  }
};
