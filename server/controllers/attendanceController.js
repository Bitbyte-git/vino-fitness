const dateRange = require('../utils/dateRange');
const { clockAt } = require('../utils/schedule');
const MemberAttendance = require('../models/MemberAttendance');
const MemberProfile = require('../models/MemberProfile');
const MemberMembership = require('../models/MemberMembership');
const MemberSlotAllocation = require('../models/MemberSlotAllocation');
const GymOperatingHours = require('../models/GymOperatingHours');
const SystemSetting = require('../models/SystemSetting');
const { verifyFingerprint } = require('../services/biometricService');
const { dateKeyAt, zonedMidnight, addCalendarDays, gymDayBounds } = require('../utils/gymDate');
const { getSessionName, formatDuration, calculateDailySpending } = require('../utils/gymSession');
const config = require('../config/env');
const { autoCloseExpiredAttendance } = require('../services/attendanceAutoCheckout');

const { validateAttendanceAccess } = require('../services/attendanceAccess');
const { consumeAttendanceDayCredit } = require('../utils/membershipCredits');

// @desc    Get all attendance records
// @route   GET /api/attendance
// @access  Private (Admin, Reception)
exports.getAttendance = async (req, res, next) => {
  try {
    const { startDate, endDate, memberId, trainerId, userId, personType, sessionName, attendanceStatus } = req.query;
    
    let query = {};
    
    if (startDate || endDate) {
      query.attendanceDate = dateRange(startDate, endDate);
    }
    
    if (memberId) {
      query.member = memberId;
    }

    if (trainerId) {
      query.trainer = trainerId;
    }

    if (userId) {
      query.user = userId;
    }

    if (personType && personType !== 'all') {
      query.personType = personType;
    }

    if (req.user.role === 'trainer') {
      const TrainerProfile = require('../models/TrainerProfile');
      const trainer = await TrainerProfile.findOne({ user: req.user.id || req.user._id });
      if (trainer) query.trainer = trainer._id;
    }

    if (sessionName && sessionName !== 'all') {
      query.sessionName = sessionName;
    }

    if (attendanceStatus === 'absent') {
      if (personType && !['all', 'member'].includes(personType)) {
        return res.status(200).json({ success: true, count: 0, data: [] });
      }

      const todayKey = dateKeyAt(new Date());
      const startKey = startDate ? String(startDate).slice(0, 10) : (endDate ? String(endDate).slice(0, 10) : todayKey);
      const endKey = endDate ? String(endDate).slice(0, 10) : startKey;

      const dayKeys = [];
      let cursor = endKey >= startKey ? endKey : startKey;
      const floorKey = startKey <= endKey ? startKey : endKey;
      while (cursor >= floorKey && dayKeys.length < 14) {
        dayKeys.push(cursor);
        cursor = addCalendarDays(cursor, -1);
      }

      const rangeStart = zonedMidnight(dayKeys[dayKeys.length - 1]);
      const rangeEnd = zonedMidnight(addCalendarDays(dayKeys[0], 1));

      const activeMemberships = await MemberMembership.find({
        status: 'active',
        startDate: { $lte: rangeEnd },
        endDate: { $gte: rangeStart },
      }).select('member').lean();

      const activeMemberIds = [...new Set(activeMemberships.map(m => String(m.member)).filter(Boolean))];
      if (activeMemberIds.length === 0) {
        return res.status(200).json({ success: true, count: 0, data: [] });
      }

      const allocQuery = { status: 'active', member: { $in: activeMemberIds } };
      if (memberId) allocQuery.member = memberId;

      const allocations = await MemberSlotAllocation.find(allocQuery)
        .populate('member', 'memberId fullName mobileNumber avatarInitials profilePicture')
        .populate('timeSlot', 'name startTime endTime')
        .lean();

      const presentRecords = await MemberAttendance.find({
        attendanceDate: { $gte: rangeStart, $lt: rangeEnd },
        member: { $in: activeMemberIds },
      }).select('member attendanceDate sessionName').lean();

      const presentByDay = new Set();
      const presentByDaySession = new Set();
      for (const rec of presentRecords) {
        if (!rec.member || !rec.attendanceDate) continue;
        const dKey = dateKeyAt(new Date(rec.attendanceDate));
        presentByDay.add(`${rec.member}_${dKey}`);
        if (rec.sessionName) {
          presentByDaySession.add(`${rec.member}_${dKey}_${rec.sessionName}`);
        }
      }

      const slotToSession = (startTime = '06:00') => {
        if (startTime < '12:00') return 'morning';
        if (startTime < '16:00') return 'afternoon';
        return 'evening';
      };

      const absentRows = [];
      for (const dKey of dayKeys) {
        const midnight = zonedMidnight(dKey);
        for (const alloc of allocations) {
          if (!alloc.member) continue;
          const slotSession = slotToSession(alloc.timeSlot?.startTime);
          if (sessionName && sessionName !== 'all' && slotSession !== sessionName) continue;

          const mId = String(alloc.member._id);
          const isPresent = sessionName && sessionName !== 'all'
            ? presentByDaySession.has(`${mId}_${dKey}_${sessionName}`)
            : presentByDay.has(`${mId}_${dKey}`);
          if (isPresent) continue;

          absentRows.push({
            _id: `absent_${mId}_${dKey}`,
            personType: 'member',
            member: alloc.member,
            personName: alloc.member.fullName,
            personCode: alloc.member.memberId,
            attendanceDate: midnight,
            sessionName: slotSession,
            checkInTime: null,
            checkOutTime: null,
            duration: 0,
            attendanceStatus: 'absent',
            deviceId: alloc.timeSlot
              ? `${alloc.timeSlot.name} (${alloc.timeSlot.startTime}–${alloc.timeSlot.endTime})`
              : 'Scheduled Slot',
            slotAllocation: alloc,
            isSyntheticAbsent: true,
          });
        }
      }

      return res.status(200).json({
        success: true,
        count: absentRows.length,
        data: absentRows,
      });
    }

    if (attendanceStatus && attendanceStatus !== 'all') {
      query.attendanceStatus = attendanceStatus;
    }

    const attendance = await MemberAttendance.find(query)
      .populate('member', 'memberId fullName mobileNumber avatarInitials profilePicture')
      .populate('trainer', 'trainerId fullName mobileNumber specialization avatarInitials')
      .populate('user', 'name email role')
      .populate('slotAllocation')
      .sort({ attendanceDate: -1, checkInTime: -1 });

    res.status(200).json({
      success: true,
      count: attendance.length,
      data: attendance,
    });
  } catch (error) {
    if (error.code && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        member: error.member,
        membership: error.membership,
        isExpired: error.isExpired,
      });
    }
    next(error);
  }
};

exports.getTrainerAttendance = async (req, res, next) => {
  try {
    const TrainerProfile = require('../models/TrainerProfile');
    let trainerId = req.params.trainerId;
    const trainer = await TrainerProfile.findOne({
      $or: [
        { _id: trainerId },
        { user: trainerId },
      ],
    });
    if (!trainer) {
      return res.status(200).json({ success: true, count: 0, data: [] });
    }
    const attendance = await MemberAttendance.find({ trainer: trainer._id })
      .populate('trainer', 'trainerId fullName mobileNumber specialization avatarInitials')
      .sort({ attendanceDate: -1, checkInTime: -1 });

    res.status(200).json({
      success: true,
      count: attendance.length,
      data: attendance,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single attendance record
// @route   GET /api/attendance/:id
// @access  Private
exports.getAttendanceRecord = async (req, res, next) => {
  try {
    const attendance = await MemberAttendance.findById(req.params.id)
      .populate('member', 'memberId fullName mobileNumber avatarInitials profilePicture')
      .populate('slotAllocation');

    if (!attendance) {
      return res.status(404).json({
        success: false,
        error: 'Attendance record not found',
      });
    }

    res.status(200).json({
      success: true,
      data: attendance,
    });
  } catch (error) {
    if (error.code && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        member: error.member,
        membership: error.membership,
        isExpired: error.isExpired,
      });
    }
    next(error);
  }
};

// @desc    Get member's attendance history
// @route   GET /api/attendance/member/:memberId
// @access  Private
exports.getMemberAttendance = async (req, res, next) => {
  try {
    const { startDate, endDate } = req.query;
    
    let query = { member: req.params.memberId };
    
    if (startDate || endDate) {
      query.attendanceDate = dateRange(startDate, endDate);
    }

    const attendance = await MemberAttendance.find(query)
      .sort({ attendanceDate: -1, checkInTime: -1 });

    // Group records by attendance date to calculate daily spending
    const dateMap = new Map();
    for (const rec of attendance) {
      const key = rec.attendanceDate ? new Date(rec.attendanceDate).toISOString().slice(0, 10) : 'unknown';
      if (!dateMap.has(key)) dateMap.set(key, []);
      dateMap.get(key).push(rec);
    }

    const dailySummaries = [];
    let grandTotalMinutes = 0;
    for (const [dateStr, records] of dateMap.entries()) {
      const spending = calculateDailySpending(records);
      grandTotalMinutes += spending.totalMinutes;
      dailySummaries.push({
        date: dateStr,
        spending,
        recordsCount: records.length,
        sessionsAttended: spending.sessionsAttended,
      });
    }

    res.status(200).json({
      success: true,
      count: attendance.length,
      totalSpendingMinutes: grandTotalMinutes,
      totalSpendingHoursFormatted: formatDuration(grandTotalMinutes),
      data: attendance,
      dailySummaries,
    });
  } catch (error) {
    if (error.code && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        member: error.member,
        membership: error.membership,
        isExpired: error.isExpired,
      });
    }
    next(error);
  }
};

// @desc    Get today's attendance
// @route   GET /api/attendance/today
// @access  Private (Admin, Reception)
exports.getTodayAttendance = async (req, res, next) => {
  try {
    await autoCloseExpiredAttendance();
    const { start: today, end: tomorrow } = gymDayBounds();

    const attendance = await MemberAttendance.find({
      attendanceDate: {
        $gte: today,
        $lt: tomorrow,
      },
    })
      .populate('member', 'memberId fullName mobileNumber avatarInitials profilePicture')
      .sort({ checkInTime: -1 });

    // Get currently checked-in members
    const currentlyCheckedIn = await MemberAttendance.find({
      sessionOpen: true,
    }).populate('member', 'memberId fullName avatarInitials profilePicture');

    // Group today's records by member to get today's spending for each member
    const memberMap = new Map();
    for (const rec of attendance) {
      const mId = String(rec.member?._id || rec.member || '');
      if (!memberMap.has(mId)) memberMap.set(mId, []);
      memberMap.get(mId).push(rec);
    }

    const dailySpendingByMember = {};
    let totalGymMinutesToday = 0;
    for (const [mId, records] of memberMap.entries()) {
      const spending = calculateDailySpending(records);
      dailySpendingByMember[mId] = spending;
      totalGymMinutesToday += spending.totalMinutes;
    }

    res.status(200).json({
      success: true,
      data: {
        total: attendance.length,
        checkedIn: attendance.length,
        currentlyPresent: currentlyCheckedIn.length,
        totalGymMinutesToday,
        totalGymHoursTodayFormatted: formatDuration(totalGymMinutesToday),
        records: attendance,
        currentlyCheckedIn,
        dailySpendingByMember,
      },
    });
  } catch (error) {
    if (error.code && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        member: error.member,
        membership: error.membership,
        isExpired: error.isExpired,
      });
    }
    next(error);
  }
};

// No trusted matcher is installed. Browser match flags, IDs and scores cannot authorize punches.
const unavailableBiometricAttendance = async (req, res, next) => {
  try {
    const result = await verifyFingerprint();
    res.status(503).json({ success: false, code: result.code, error: result.message });
  } catch (error) { next(error); }
};
exports.biometricCheckIn = unavailableBiometricAttendance;
exports.biometricCheckOut = unavailableBiometricAttendance;

// @desc    Manual check-in (for reception)
// @route   POST /api/attendance/manual-checkin
// @access  Private (Admin, Reception)
exports.manualCheckIn = async (req, res, next) => {
  try {
    const { memberId, trainerId, userId, notes } = req.body;
    const manualSetting = await SystemSetting.findOne({ key: 'allow_manual_attendance' });
    if (manualSetting?.value === false) {
      return res.status(403).json({ success: false, error: 'Manual attendance is disabled by gym settings' });
    }
    if (notes !== undefined && (typeof notes !== 'string' || notes.length > 500)) {
      return res.status(400).json({ success: false, error: 'Attendance notes must be 500 characters or fewer' });
    }

    let personType = 'member';
    let member = null;
    let trainer = null;
    let userStaff = null;
    let targetPersonId = null;
    let queryAttendance = {};
    let personName = '';
    let personCode = '';
    let slotAllocation = null;
    let validatedMembership = null;

    if (trainerId) {
      trainer = await TrainerProfile.findById(trainerId);
      if (!trainer) return res.status(404).json({ success: false, error: 'Trainer not found' });
      personType = 'trainer';
      targetPersonId = trainer._id;
      queryAttendance.trainer = trainer._id;
      personName = trainer.fullName;
      personCode = trainer.trainerId;
    } else if (userId) {
      userStaff = await User.findById(userId);
      if (!userStaff) return res.status(404).json({ success: false, error: 'Staff account not found' });
      if (userStaff.role === 'admin') {
        return res.status(403).json({ success: false, error: 'Admins cannot be marked for gym attendance' });
      }
      personType = 'reception';
      targetPersonId = userStaff._id;
      queryAttendance.user = userStaff._id;
      personName = userStaff.name || userStaff.email;
      personCode = 'STAFF';
    } else if (memberId) {
      member = await MemberProfile.findById(memberId);
      if (!member) {
        return res.status(404).json({
          success: false,
          error: 'Member not found',
        });
      }
      personType = 'member';
      targetPersonId = member._id;
      queryAttendance.member = member._id;
      personName = member.fullName;
      personCode = member.memberId;
      const validated = await validateAttendanceAccess(member);
      slotAllocation = validated.slotAllocation;
      validatedMembership = validated.membership;
    } else {
      return res.status(400).json({ success: false, error: 'memberId, trainerId, or userId is required' });
    }

    const now = new Date();
    const { start: today } = gymDayBounds(now);
    const currentSession = getSessionName(now, config.gym.timezone);

    // Auto-close open session if its session window ended or from a previous day
    await autoCloseExpiredAttendance(now, queryAttendance);
    await MemberAttendance.updateMany({
      ...queryAttendance,
      sessionOpen: true,
      attendanceDate: { $lt: today },
    }, {
      $set: {
        sessionOpen: false,
        notes: 'Auto-closed stale prior day session on manual check-in',
        updatedAt: now,
      },
    });

    const existingSession = await MemberAttendance.findOne({
      ...queryAttendance,
      sessionOpen: true,
    });

    if (existingSession) {
      return res.status(400).json({
        success: false,
        error: `${personType === 'trainer' ? 'Trainer' : personType === 'reception' ? 'Staff' : 'Member'} currently has an active open session. Please check out first.`,
      });
    }

    // 1 visit per session rule (up to 3 sessions per day)
    const sessionRecord = await MemberAttendance.findOne({
      ...queryAttendance,
      attendanceDate: today,
      sessionName: currentSession,
      sessionOpen: false,
    });

    if (sessionRecord) {
      const sessionLabel = currentSession.charAt(0).toUpperCase() + currentSession.slice(1);
      const checkOutStr = sessionRecord.checkOutTime 
        ? new Date(sessionRecord.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : '';
      return res.status(400).json({
        success: false,
        error: `Already attended the ${sessionLabel} session today${checkOutStr ? ` (completed at ${checkOutStr})` : ''}. 1 visit allowed per session (up to 3 sessions per day).`,
      });
    }

    const attendance = await MemberAttendance.create({
      member: member ? member._id : undefined,
      trainer: trainer ? trainer._id : undefined,
      user: userStaff ? userStaff._id : undefined,
      personType,
      personName,
      personCode,
      attendanceDate: today,
      checkInTime: now,
      sessionOpen: true,
      sessionName: currentSession,
      attendanceStatus: 'present',
      punches: [{
        punchTime: now,
        punchType: 'checkin',
        deviceId: 'MANUAL',
        receptionist: req.user?._id,
      }],
      notes,
      deviceId: 'MANUAL',
      slotAllocation: slotAllocation?._id,
    });

    let membershipCredits = null;
    if (personType === 'member' && validatedMembership) {
      membershipCredits = await consumeAttendanceDayCredit(
        MemberMembership,
        MemberAttendance,
        validatedMembership,
        member._id,
        now
      );
    }

    const todayRecords = await MemberAttendance.find({
      ...queryAttendance,
      attendanceDate: today,
    });
    const dailySpending = calculateDailySpending(todayRecords);

    const populatedAttendance = await MemberAttendance.findById(attendance._id)
      .populate('member', 'memberId fullName mobileNumber avatarInitials profilePicture')
      .populate('trainer', 'trainerId fullName specialization avatarInitials')
      .populate('user', 'name email role');

    res.status(201).json({
      success: true,
      data: populatedAttendance || attendance,
      dailySpending,
      membershipCredits,
    });
  } catch (error) {
    if (error.code && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        member: error.member,
        membership: error.membership,
        isExpired: error.isExpired,
      });
    }
    next(error);
  }
};

// @desc    Manual check-out (for reception)
// @route   POST /api/attendance/manual-checkout
// @access  Private (Admin, Reception)
exports.manualCheckOut = async (req, res, next) => {
  try {
    const { attendanceId, memberId, trainerId, userId, notes } = req.body;
    if (notes !== undefined && (typeof notes !== 'string' || notes.length > 500)) {
      return res.status(400).json({ success: false, error: 'Attendance notes must be 500 characters or fewer' });
    }

    let query = { sessionOpen: true };
    if (attendanceId) {
      query._id = attendanceId;
    } else if (trainerId) {
      query.trainer = trainerId;
    } else if (userId) {
      query.user = userId;
    } else if (memberId) {
      query.member = memberId;
    } else {
      return res.status(400).json({ success: false, error: 'attendanceId, memberId, trainerId, or userId is required' });
    }

    const attendance = await MemberAttendance.findOne(query);

    if (!attendance) {
      return res.status(400).json({
        success: false,
        error: 'No active check-in session found',
      });
    }

    const now = new Date();
    const isStale = (now.getTime() - attendance.checkInTime.getTime()) >= (config.biometric.staleHours || 16) * 3600000;

    let checkOutTime;
    let duration;

    if (req.body.checkOutTime) {
      checkOutTime = new Date(req.body.checkOutTime);
      duration = Math.max(0, Math.round((checkOutTime - attendance.checkInTime) / 60000));
    } else if (req.body.duration !== undefined) {
      duration = Number(req.body.duration) || 0;
      checkOutTime = new Date(attendance.checkInTime.getTime() + duration * 60000);
    } else {
      checkOutTime = now;
      duration = Math.max(0, Math.round((checkOutTime - attendance.checkInTime) / 60000));
    }

    const defaultStaleNote = isStale ? 'Reviewed and closed stale visit' : null;
    const updatedNotes = [attendance.notes, defaultStaleNote, notes].filter(Boolean).join('\n');
    const punchRecord = {
      punchTime: checkOutTime,
      punchType: 'checkout',
      deviceId: 'MANUAL',
      receptionist: req.user?._id,
    };

    const checkedOutAttendance = await MemberAttendance.findOneAndUpdate({
      _id: attendance._id,
      sessionOpen: true,
    }, {
      $set: {
        checkOutTime,
        sessionOpen: false,
        duration,
        staleSessionReviewedByPolicy: isStale,
        ...(updatedNotes ? { notes: updatedNotes } : {}),
      },
      $push: { punches: punchRecord },
    }, { returnDocument: 'after' });

    if (!checkedOutAttendance) {
      return res.status(409).json({ success: false, error: 'The attendance session was already checked out' });
    }

    const { start: today } = gymDayBounds(checkOutTime);
    const todayRecords = await MemberAttendance.find({
      $or: [
        ...(checkedOutAttendance.member ? [{ member: checkedOutAttendance.member }] : []),
        ...(checkedOutAttendance.trainer ? [{ trainer: checkedOutAttendance.trainer }] : []),
        ...(checkedOutAttendance.user ? [{ user: checkedOutAttendance.user }] : []),
      ],
      attendanceDate: today,
    });
    const dailySpending = calculateDailySpending(todayRecords);

    const populatedCheckedOut = await MemberAttendance.findById(checkedOutAttendance._id)
      .populate('member', 'memberId fullName mobileNumber avatarInitials profilePicture');

    res.status(200).json({
      success: true,
      data: populatedCheckedOut || checkedOutAttendance,
      dailySpending,
    });
  } catch (error) {
    if (error.code && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        member: error.member,
        membership: error.membership,
        isExpired: error.isExpired,
      });
    }
    next(error);
  }
};

// @desc    Correct attendance record
// @route   PUT /api/attendance/:id/correct
// @access  Private (Admin)
exports.correctAttendance = async (req, res, next) => {
  try {
    const { correctionReason, checkInTime, checkOutTime } = req.body;
    if (typeof correctionReason !== 'string' || !correctionReason.trim() || correctionReason.length > 500) {
      return res.status(400).json({ success: false, error: 'A correction reason of 1-500 characters is required' });
    }

    const attendance = await MemberAttendance.findById(req.params.id);
    
    if (!attendance) {
      return res.status(404).json({
        success: false,
        error: 'Attendance record not found',
      });
    }

    if (checkInTime !== undefined) {
      const parsedCheckIn = new Date(checkInTime);
      if (Number.isNaN(parsedCheckIn.getTime())) {
        return res.status(400).json({ success: false, error: 'Check-in time must be a valid date' });
      }
      attendance.checkInTime = parsedCheckIn;
      attendance.attendanceDate = zonedMidnight(dateKeyAt(parsedCheckIn));
    }
    if (checkOutTime !== undefined) {
      if (checkOutTime === null || checkOutTime === '') {
        attendance.checkOutTime = undefined;
      } else {
        const parsedCheckOut = new Date(checkOutTime);
        if (Number.isNaN(parsedCheckOut.getTime())) {
          return res.status(400).json({ success: false, error: 'Check-out time must be a valid date or null' });
        }
        attendance.checkOutTime = parsedCheckOut;
      }
    }
    if (attendance.checkOutTime && attendance.checkOutTime <= attendance.checkInTime) {
      return res.status(400).json({ success: false, error: 'Check-out time must be after check-in time' });
    }
    if (!attendance.checkOutTime) {
      const otherOpenSession = await MemberAttendance.exists({
        member: attendance.member,
        sessionOpen: true,
        _id: { $ne: attendance._id },
      });
      if (otherOpenSession) {
        return res.status(409).json({ success: false, error: 'Member already has another open attendance session for this day' });
      }
    }
    attendance.correctionReason = correctionReason.trim();
    attendance.correctedBy = req.user.id;
    attendance.correctionDate = new Date();
    await attendance.save();

    res.status(200).json({
      success: true,
      data: attendance,
    });
  } catch (error) {
    if (error.code && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        member: error.member,
        membership: error.membership,
        isExpired: error.isExpired,
      });
    }
    next(error);
  }
};

// @desc    Get attendance statistics
// @route   GET /api/attendance/stats
// @access  Private (Admin)
exports.getAttendanceStats = async (req, res, next) => {
  try {
    const { startDate, endDate } = req.query;
    
    let dateFilter = {};
    if (startDate || endDate) {
      dateFilter = {
        attendanceDate: dateRange(startDate, endDate),
      };
    }

    const totalCheckIns = await MemberAttendance.countDocuments(dateFilter);
    
    const totalDuration = await MemberAttendance.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: null,
          totalMinutes: { $sum: '$duration' },
        },
      },
    ]);

    const averageDuration = totalDuration[0] ? Math.round(totalDuration[0].totalMinutes / totalCheckIns) : 0;

    const dailyStats = await MemberAttendance.aggregate([
      { $match: dateFilter },
      {
        $group: {
          _id: '$attendanceDate',
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: -1 } },
    ]);

    res.status(200).json({
      success: true,
      data: {
        totalCheckIns,
        totalDuration: totalDuration[0]?.totalMinutes || 0,
        averageDuration,
        dailyStats,
      },
    });
  } catch (error) {
    if (error.code && error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        member: error.member,
        membership: error.membership,
        isExpired: error.isExpired,
      });
    }
    next(error);
  }
};
