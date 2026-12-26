const MemberProfile = require('../models/MemberProfile');
const User = require('../models/User');
const BiometricEnrollment = require('../models/BiometricEnrollment');
const MemberMembership = require('../models/MemberMembership');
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
