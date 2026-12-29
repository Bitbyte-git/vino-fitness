const { validateSlotHours } = require('../utils/schedule');
const { checkTrainer } = require('../services/allocationService');
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const MemberProfile = require('../models/MemberProfile');
const MembershipPlan = require('../models/MembershipPlan');
const GymTimeSlot = require('../models/GymTimeSlot');
const TrainerProfile = require('../models/TrainerProfile');
const TrainerAvailability = require('../models/TrainerAvailability');
const MemberMembership = require('../models/MemberMembership');
const Payment = require('../models/Payment');
const RegistrationDraft = require('../models/RegistrationDraft');
const SystemSetting = require('../models/SystemSetting');
const { generateMemberId } = require('../services/memberService');
const { addMonthsClamped } = require('../utils/date');
const { initializeMembershipCredits } = require('../utils/membershipCredits');
const cloudinaryService = require('../services/cloudinaryService');
const { issueAuthSession } = require('./authController');

const INDIA_STATE_PIN_PREFIXES = {
  'Delhi': ['11'],
  'Haryana': ['12', '13'],
  'Punjab': ['14', '15', '16'],
  'Chandigarh': ['16'],
  'Himachal Pradesh': ['17'],
  'Jammu and Kashmir': ['18', '19'],
  'Ladakh': ['194'],
  'Uttar Pradesh': ['20', '21', '22', '23', '24', '25', '26', '27', '28'],
  'Uttarakhand': ['24', '26'],
  'Rajasthan': ['30', '31', '32', '33', '34'],
  'Gujarat': ['36', '37', '38', '39'],
  'Dadra and Nagar Haveli and Daman and Diu': ['396'],
  'Maharashtra': ['40', '41', '42', '43', '44'],
  'Goa': ['403'],
  'Madhya Pradesh': ['45', '46', '47', '48'],
  'Chhattisgarh': ['49'],
  'Telangana': ['50'],
  'Andhra Pradesh': ['51', '52', '53'],
  'Karnataka': ['56', '57', '58', '59'],
  'Tamil Nadu': ['60', '61', '62', '63', '64'],
  'Puducherry': ['605', '609', '533', '673'],
  'Kerala': ['67', '68', '69'],
  'Lakshadweep': ['682'],
  'West Bengal': ['70', '71', '72', '73', '74'],
  'Andaman and Nicobar Islands': ['744'],
  'Sikkim': ['737'],
  'Odisha': ['75', '76', '77'],
  'Assam': ['78'],
  'Arunachal Pradesh': ['790', '791', '792'],
  'Meghalaya': ['793', '794'],
  'Manipur': ['795'],
  'Mizoram': ['796'],
  'Nagaland': ['797', '798'],
  'Tripura': ['799'],
  'Bihar': ['80', '81', '82', '83', '84', '85'],
  'Jharkhand': ['81', '82', '83'],
};

const makeError = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const tokenHash = (token) => crypto.createHash('sha256').update(token).digest('hex');

const getDraft = async (req, { required = true } = {}) => {
  const token = req.get('x-registration-token');
  if (!token) {
    if (required) throw makeError('Registration token is required');
    return null;
  }

  const draft = await RegistrationDraft.findOne({ tokenHash: tokenHash(token) }).select('+tokenHash');
  if (!draft || draft.status === 'cancelled') {
    throw makeError('Registration could not be found. Start a new registration.', 404);
  }
  if (draft.status === 'in_progress' &&
      Date.now() - draft.lastActivityAt.getTime() > 90 * 24 * 60 * 60 * 1000) {
    throw makeError('This registration has expired. Start a new registration.', 410);
  }
  draft.lastActivityAt = new Date();
  return draft;
};

const requireInProgress = (draft) => {
  if (draft.status !== 'in_progress') {
    throw makeError('This registration has already been submitted and cannot be changed.', 409);
  }
};

exports.submitBasicDetails = async (req, res, next) => {
  try {
    const {
      email,
      password,
      fullName,
      firstName,
      lastName,
      dateOfBirth,
      gender,
      mobileNumber,
      mobile,
      address,
      addressDetails,
      doorNo,
      streetName,
      landmark,
      district,
      state,
      pincode,
      emergencyContactName,
      emergencyContactPhone,
      profilePicture,
    } = req.body;

    const normalizedEmail = String(email || '').trim().toLowerCase();
    const name = String(fullName || `${firstName || ''} ${lastName || ''}`).trim();
    const rawAddr = addressDetails && typeof addressDetails === 'object' ? addressDetails : {};
    const structuredAddress = {
      doorNo: String(doorNo ?? rawAddr.doorNo ?? '').trim(),
      streetName: String(streetName ?? rawAddr.streetName ?? '').trim(),
      landmark: String(landmark ?? rawAddr.landmark ?? '').trim(),
      district: String(district ?? rawAddr.district ?? '').trim(),
      state: String(state ?? rawAddr.state ?? '').trim(),
      pincode: String(pincode ?? rawAddr.pincode ?? '').trim(),
    };
    if (!structuredAddress.doorNo || !structuredAddress.streetName ||
        !structuredAddress.landmark || !structuredAddress.district ||
        !structuredAddress.state || !/^\d{6}$/.test(structuredAddress.pincode)) {
      throw makeError('Provide complete address details: Door No, Street Name, Location Identity/Landmark, District, State, and a 6-digit Pincode.');
    }
    const allowedPinPrefixes = INDIA_STATE_PIN_PREFIXES[structuredAddress.state];
    if (allowedPinPrefixes && !allowedPinPrefixes.some((p) => structuredAddress.pincode.startsWith(p))) {
      throw makeError(`Pincode ${structuredAddress.pincode} does not belong to ${structuredAddress.state}.`);
    }
    const composedAddress = [
      structuredAddress.doorNo,
      structuredAddress.streetName,
      structuredAddress.landmark,
      structuredAddress.district,
      structuredAddress.state,
    ].filter(Boolean).join(', ') + (structuredAddress.pincode ? ` - ${structuredAddress.pincode}` : '');
    const finalAddress = String(address || composedAddress || '').trim();

    const phone = String(mobileNumber || mobile || '').trim();
    const birthday = new Date(dateOfBirth);

    if (!/^\S+@\S+\.\S+$/.test(normalizedEmail) || normalizedEmail.length > 254 ||
        typeof password !== 'string' || password.length < 8 || password.length > 72 ||
        !name || name.length > 120 || Number.isNaN(birthday.getTime()) ||
        !['male', 'female', 'other'].includes(gender) ||
        !/^\d{10}$/.test(phone) || typeof emergencyContactName !== 'string' ||
        !emergencyContactName.trim() || emergencyContactName.length > 120 ||
        !/^\d{10}$/.test(String(emergencyContactPhone || '')) ||
        (finalAddress && finalAddress.length > 500)) {
      throw makeError('Provide a valid email, password (at least 8 characters), name, date of birth, gender, and 10-digit contact numbers.');
    }
    if (birthday >= new Date()) throw makeError('Date of birth must be in the past.');

    let draft = await getDraft(req, { required: false });
    if (draft) {
      requireInProgress(draft);
      if (draft.user && draft.user.toString()) {
        const existingUser = await User.findById(draft.user).select('+password');
        if (!existingUser) {
          throw makeError('Saved registration user account was not found.', 404);
        }
        const conflictingUser = await User.findOne({ email: normalizedEmail, _id: { $ne: existingUser._id } });
        if (conflictingUser) throw makeError('User already exists with this email', 409);
        existingUser.email = normalizedEmail;
        if (password) existingUser.password = password;
        await existingUser.save();
      }
      draft.basicDetails = {
        fullName: name,
        dateOfBirth: birthday,
        gender,
        mobileNumber: phone,
        address: finalAddress,
        addressDetails: structuredAddress,
        emergencyContactName: String(emergencyContactName).trim(),
        emergencyContactPhone: String(emergencyContactPhone).trim(),
        profilePicture: profilePicture !== undefined ? (profilePicture ? String(profilePicture).trim() : null) : draft.basicDetails?.profilePicture,
      };
    } else {
      if (await User.exists({ email: normalizedEmail })) {
        throw makeError('User already exists with this email', 409);
      }
      const rawToken = crypto.randomBytes(32).toString('hex');
      const session = await User.startSession();
      try {
        await session.withTransaction(async () => {
          const [user] = await User.create([{
            email: normalizedEmail,
            password,
            role: 'member',
            isActive: false,
          }], { session });
          draft = new RegistrationDraft({
            user: user._id,
            tokenHash: tokenHash(rawToken),
            basicDetails: {
              fullName: name,
              dateOfBirth: birthday,
              gender,
              mobileNumber: phone,
              address: finalAddress,
              addressDetails: structuredAddress,
              emergencyContactName: emergencyContactName.trim(),
              emergencyContactPhone: String(emergencyContactPhone).trim(),
              profilePicture: profilePicture ? String(profilePicture).trim() : undefined,
            },
          });
          await draft.save({ session });
        });
      } finally {
        await session.endSession();
      }
      return res.status(201).json({
        success: true,
        data: { registrationToken: rawToken, status: draft.status },
      });
    }

    await draft.save();
    res.status(200).json({ success: true, data: { status: draft.status } });
  } catch (error) {
    next(error);
  }
};

exports.submitHealthDetails = async (req, res, next) => {
  try {
    const draft = await getDraft(req);
    requireInProgress(draft);
    const { height, weight, fitnessGoal, exerciseExperience, previousDiseases, recentOperations, healthNotes, physicalLimitations } = req.body;
    const allowedGoals = ['weight_loss', 'muscle_gain', 'strength', 'general_fitness', 'flexibility'];
    const allowedExperience = ['beginner', 'intermediate', 'advanced', 'not_applicable'];
    if (!Number.isFinite(Number(height)) || Number(height) <= 0 ||
        Number(height) > 300 ||
        !Number.isFinite(Number(weight)) || Number(weight) <= 0 ||
        Number(weight) > 500 ||
        !allowedGoals.includes(fitnessGoal) ||
        (exerciseExperience && !allowedExperience.includes(exerciseExperience)) ||
        [previousDiseases, recentOperations, healthNotes, physicalLimitations]
          .some((value) => value !== undefined && (typeof value !== 'string' || value.length > 2000))) {
      throw makeError('Provide a valid height, weight, and fitness goal.');
    }
    if (req.body.healthConsent !== true) throw makeError('Consent is required to store health and fitness details');
    draft.healthConsentAt = new Date();
    draft.healthDetails = {
      height: Number(height),
      weight: Number(weight),
      fitnessGoal,
      exerciseExperience: exerciseExperience || 'not_applicable',
      previousDiseases: previousDiseases || 'none',
      recentOperations: recentOperations || 'none',
      healthNotes,
      physicalLimitations,
    };
    await draft.save();
    res.status(200).json({ success: true, data: { status: draft.status } });
  } catch (error) {
    next(error);
  }
};

exports.getAvailablePlans = async (req, res, next) => {
  try {
    const plans = await MembershipPlan.find({ status: 'active' }).sort({ price: 1 });
    const activeSlots = await GymTimeSlot.find({ status: 'active', dayOfWeek: 'monday' });

    const openSlots = [];
    for (const slot of activeSlots) {
      if (slot.currentCapacity >= slot.maxCapacity) continue;
      try {
        await validateSlotHours(slot);
        openSlots.push(slot);
      } catch (error) {
        if (error.statusCode !== 409) throw error;
      }
    }

    // Only list membership plans that are active AND have at least one available time slot
    const availablePlans = plans.filter((plan) =>
      openSlots.some(
        (slot) =>
          !slot.eligiblePlans?.length ||
          slot.eligiblePlans.some((id) => String(id) === String(plan._id))
      )
    );

    const admissionSetting = await SystemSetting.findOne({ key: 'admission_fee' }).lean();
    const admissionFee = Number.isFinite(Number(admissionSetting?.value)) ? Math.max(0, Number(admissionSetting.value)) : 500;

    res.status(200).json({ success: true, count: availablePlans.length, data: availablePlans, admissionFee });
  } catch (error) {
    next(error);
  }
};

exports.getAvailableSlots = async (req, res, next) => {
  try {
    if (req.query.planId && !mongoose.isValidObjectId(req.query.planId)) {
      return res.status(400).json({ success: false, error: 'Invalid membership plan ID' });
    }
    const query = { status: 'active', dayOfWeek: 'monday' };
    if (req.query.planId) {
      query.$or = [
        { eligiblePlans: { $size: 0 } },
        { eligiblePlans: req.query.planId },
      ];
    }
    const slots = await GymTimeSlot.find(query).sort({ dayOfWeek: 1, startTime: 1 });
    const availableSlots = [];
    for (const slot of slots) {
      if (slot.currentCapacity >= slot.maxCapacity) continue;
      try { await validateSlotHours(slot); availableSlots.push(slot); } catch (error) { if (error.statusCode !== 409) throw error; }
    }
    res.status(200).json({ success: true, count: availableSlots.length, data: availableSlots });
  } catch (error) {
    next(error);
  }
};

exports.getAvailableTrainers = async (req, res, next) => {
  try {
    const slot = mongoose.isValidObjectId(req.query.slotId) ? await GymTimeSlot.findById(req.query.slotId) : null;
    const candidates = await TrainerProfile.find({ status: 'active' }).sort({ fullName: 1 });
    const trainers = [];
    for (const trainer of candidates) {
      try { await checkTrainer(trainer._id, slot); trainers.push(trainer); } catch (error) { if (error.statusCode !== 409) throw error; }
    }
    res.status(200).json({ success: true, count: trainers.length, data: trainers });
  } catch (error) {
    next(error);
  }
};

exports.submitSelection = async (req, res, next) => {
  try {
    const draft = await getDraft(req);
    requireInProgress(draft);
    if (!draft.healthDetails?.height || !draft.healthDetails?.weight) {
      throw makeError('Complete health and fitness details before selecting a plan.');
    }
    const { planId, planIds, slotId, trainerId, startDate } = req.body;
    let parsedStartDate = null;
    if (startDate) {
      parsedStartDate = new Date(startDate);
      if (Number.isNaN(parsedStartDate.getTime())) {
        throw makeError('Provide a valid service start date.');
      }
    }
    const rawPlanIds = Array.isArray(planIds) && planIds.length > 0
      ? planIds
      : (planId ? [planId] : []);
    const uniquePlanIds = Array.from(new Set(rawPlanIds.map(String)));

    if (!uniquePlanIds.length ||
        uniquePlanIds.some((id) => !mongoose.isValidObjectId(id)) ||
        !mongoose.isValidObjectId(slotId) ||
        (trainerId && !mongoose.isValidObjectId(trainerId))) {
      throw makeError('Provide valid membership plan, time slot, and trainer IDs.');
    }
    const selectedPlans = await MembershipPlan.find({ _id: { $in: uniquePlanIds }, status: 'active' });
    if (selectedPlans.length !== uniquePlanIds.length) {
      throw makeError('One or more selected membership plans are invalid or inactive');
    }
    const plan = selectedPlans[0];

    const slot = await GymTimeSlot.findOne({
      _id: slotId,
      status: 'active',
      $or: [
        { eligiblePlans: { $size: 0 } },
        { eligiblePlans: { $all: selectedPlans.map((p) => p._id) } },
      ],
    });
    if (!slot) throw makeError('Invalid time slot or selected plans are not eligible for this slot');
    if (slot.currentCapacity >= slot.maxCapacity) throw makeError('Time slot has reached maximum capacity');

    await validateSlotHours(slot);
    let trainer = null;
    if (trainerId) {
      trainer = await TrainerProfile.findOne({ _id: trainerId, status: 'active' });
      if (!trainer) throw makeError('Invalid or inactive trainer');
      await checkTrainer(trainerId, slot);
    }
    draft.selection = {
      plan: plan._id,
      plans: selectedPlans.map((p) => p._id),
      slot: slot._id,
      trainer: trainer?._id,
      ...(parsedStartDate ? { startDate: parsedStartDate } : {}),
    };
    await draft.save();
    res.status(200).json({
      success: true,
      data: {
        plan,
        plans: selectedPlans,
        slot,
        trainer,
        paymentStatus: 'pending',
        message: 'Selections saved. Membership remains pending until payment is confirmed by an authorized workflow.',
      },
    });
  } catch (error) {
    next(error);
  }
};

exports.completeRegistration = async (req, res, next) => {
  try {
    const draft = await getDraft(req);
    if (['pending_payment', 'completed'].includes(draft.status) && draft.member && draft.membership) {
      return res.status(200).json({
        success: true,
        data: { status: draft.status, memberId: draft.member, membershipId: draft.membership },
      });
    }
    requireInProgress(draft);
    if (!draft.healthDetails?.height || !draft.selection?.plan || !draft.selection?.slot) {
      throw makeError('Complete health details and choose a plan and time slot before submitting.');
    }

    const session = await User.startSession();
    let result;
    try {
      await session.withTransaction(async () => {
        const requestedPlanIds = draft.selection.plans?.length
          ? draft.selection.plans
          : [draft.selection.plan];
        const selectedPlans = await MembershipPlan.find({
          _id: { $in: requestedPlanIds },
          status: 'active',
        }).session(session);
        if (!selectedPlans.length || selectedPlans.length !== requestedPlanIds.length) {
          throw makeError('Selected membership plan is no longer available');
        }
        const plan = selectedPlans[0];
        const totalPackagePrice = Math.round(selectedPlans.reduce((sum, p) => sum + Number(p.price || 0), 0) * 100) / 100;
        const admissionSetting = await SystemSetting.findOne({ key: 'admission_fee' }).session(session).lean();
        const admissionFee = Number.isFinite(Number(admissionSetting?.value)) ? Math.max(0, Number(admissionSetting.value)) : 500;
        const totalWithAdmission = Math.round((totalPackagePrice + admissionFee) * 100) / 100;
        const maxPackageDuration = Math.max(...selectedPlans.map((p) => Number(p.duration || 1)));

        const fresh = await RegistrationDraft.findById(draft._id).session(session);
        if (fresh.status !== 'in_progress') throw makeError('Registration already submitted. Refresh its status.', 409);
        const selectedSlot = await GymTimeSlot.findOne({ _id: draft.selection.slot, status: 'active' }).session(session);
        if (!selectedSlot || selectedSlot.currentCapacity >= selectedSlot.maxCapacity) throw makeError('Selected slot is no longer available', 409);
        await validateSlotHours(selectedSlot, session);
        if (draft.selection.trainer) await checkTrainer(draft.selection.trainer, selectedSlot, session);
        const memberId = await generateMemberId(session);
        const [member] = await MemberProfile.create([{
          user: draft.user,
          memberId,
          ...draft.basicDetails.toObject(),
          ...draft.healthDetails.toObject(),
          healthConsentAt: draft.healthConsentAt,
          registrationStatus: 'pending_payment',
          membershipStatus: 'none',
        }], { session });
        const startDate = draft.selection.startDate ? new Date(draft.selection.startDate) : new Date();
        const endDate = addMonthsClamped(startDate, maxPackageDuration);
        const credits = initializeMembershipCredits(startDate, endDate);
        const [membership] = await MemberMembership.create([{
          member: member._id,
          membershipPlan: plan._id,
          packagePlans: selectedPlans.map((p) => p._id),
          startDate,
          endDate,
          ...credits,
          status: 'pending',
          paymentStatus: 'pending',
          action: 'new_membership',
          requestedSlot: draft.selection.slot,
          requestedTrainer: draft.selection.trainer,
          admissionFee,
          totalAmount: totalWithAdmission,
          amountPaid: 0,
          pendingAmount: totalWithAdmission,
        }], { session });
        const transactionId = `TXN${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
        await Payment.create([{
          member: member._id,
          membership: membership._id,
          transactionId,
          amount: totalWithAdmission,
          paymentMethod: 'cash',
          paymentStatus: 'pending',
          action: 'new_membership',
          notes: selectedPlans.length > 1
            ? `Multi-package registration (${selectedPlans.map((p) => p.name).join(' + ')}) + Admission Fee ₹${admissionFee}`
            : `Registration (Plan + Admission Fee ₹${admissionFee}) awaiting payment`,
        }], { session });
        await User.updateOne({ _id: draft.user }, { $set: { isActive: true } }, { session });
        draft.member = member._id;
        draft.membership = membership._id;
        draft.status = 'pending_payment';
        await draft.save({ session });
        result = { memberId: member._id, memberCode: member.memberId, membershipId: membership._id, status: draft.status };
      });
    } finally {
      await session.endSession();
    }
    const [createdUser, createdMember] = await Promise.all([
      User.findById(draft.user),
      MemberProfile.findById(result.memberId),
    ]);
    const sessionData = createdUser ? await issueAuthSession(res, createdUser, createdMember) : {};
    res.status(201).json({
      success: true,
      message: 'Account created! Complete payment in your dashboard to activate your membership.',
      data: { ...result, ...sessionData },
    });
  } catch (error) {
    next(error);
  }
};

exports.getRegistrationSummary = async (req, res, next) => {
  try {
    const draft = await getDraft(req);
    const user = await User.findById(draft.user).select('email');
    const planIds = draft.selection?.plans?.length
      ? draft.selection.plans
      : (draft.selection?.plan ? [draft.selection.plan] : []);
    const resolvedPlans = planIds.length ? await MembershipPlan.find({ _id: { $in: planIds } }) : [];
    const plan = resolvedPlans[0] || null;
    const slot = draft.selection?.slot ? await GymTimeSlot.findById(draft.selection.slot) : null;
    const trainer = draft.selection?.trainer ? await TrainerProfile.findById(draft.selection.trainer) : null;
    res.status(200).json({
      success: true,
      data: {
        email: user?.email,
        basicDetails: draft.basicDetails,
        healthDetails: draft.healthDetails,
        selection: { plan, plans: resolvedPlans, slot, trainer },
        status: draft.status,
        memberId: draft.member,
      },
    });
  } catch (error) {
    next(error);
  }
};

exports.resumeRegistration = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string' || password.length > 72) throw makeError('Enter your registration email and password', 400);
    const user = await User.findOne({ email: email.trim().toLowerCase(), role: 'member' }).select('+password');
    if (!user || !await user.matchPassword(password)) throw makeError('Invalid registration credentials', 401);
    const draft = await RegistrationDraft.findOne({ user: user._id, status: { $in: ['in_progress', 'pending_payment', 'completed'] } });
    if (!draft) throw makeError('No resumable registration found. Sign in if your account is active.', 404);
    const rawToken = crypto.randomBytes(32).toString('hex');
    draft.tokenHash = tokenHash(rawToken); draft.lastActivityAt = new Date(); await draft.save();
    res.json({ success: true, data: { registrationToken: rawToken, status: draft.status } });
  } catch (error) { next(error); }
};

exports.reopenRegistration = async (req, res, next) => {
  try {
    const draft = await getDraft(req);
    if (draft.status === 'completed') {
      throw makeError('This membership is already activated and cannot be changed.', 409);
    }
    if (draft.status === 'in_progress') {
      return res.status(200).json({ success: true, data: { status: 'in_progress' } });
    }

    if (draft.membership) {
      const existingMembership = await MemberMembership.findById(draft.membership);
      if (existingMembership && (existingMembership.paymentStatus === 'paid' || existingMembership.amountPaid > 0)) {
        throw makeError('Payment has already been received for this membership.', 409);
      }
    }

    const session = await User.startSession();
    try {
      await session.withTransaction(async () => {
        if (draft.membership) {
          await Payment.deleteMany({ membership: draft.membership, paymentStatus: 'pending' }).session(session);
          await MemberMembership.deleteOne({ _id: draft.membership, amountPaid: 0 }).session(session);
        }
        if (draft.member) {
          await MemberProfile.deleteOne({ _id: draft.member, registrationStatus: 'pending_payment' }).session(session);
        }
        draft.member = undefined;
        draft.membership = undefined;
        draft.status = 'in_progress';
        await draft.save({ session });
      });
    } finally {
      await session.endSession();
    }

    res.status(200).json({
      success: true,
      message: 'Registration reopened. You can now change your membership plan.',
      data: { status: 'in_progress' },
    });
  } catch (error) {
    next(error);
  }
};

exports.uploadAvatar = async (req, res, next) => {
  try {
    let imageInput = null;

    if (req.file && req.file.buffer) {
      imageInput = req.file.buffer;
    } else if (req.body && req.body.image) {
      imageInput = req.body.image;
    }

    if (!imageInput) {
      return res.status(400).json({
        success: false,
        error: 'Please provide an image file or base64 image data',
      });
    }

    const uploadResult = await cloudinaryService.uploadAvatar(imageInput);
    const photoUrl = uploadResult.secureUrl || uploadResult.url;

    // If an in-progress draft exists with this request token, link photo immediately
    try {
      const draft = await getDraft(req, { required: false });
      if (draft && draft.basicDetails) {
        draft.basicDetails.profilePicture = photoUrl;
        await draft.save();
      }
    } catch {
      // Ignored if draft does not exist yet
    }

    res.status(200).json({
      success: true,
      data: {
        url: photoUrl,
        publicId: uploadResult.publicId,
        format: uploadResult.format,
      },
      message: 'Avatar uploaded successfully to Cloudinary',
    });
  } catch (error) {
    if (error.code === 'CLOUDINARY_NOT_CONFIGURED') {
      return res.status(503).json({
        success: false,
        error: error.message,
      });
    }
    next(error);
  }
};
