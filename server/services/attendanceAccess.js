const MemberMembership = require('../models/MemberMembership');
const MemberProfile = require('../models/MemberProfile');
const MemberSlotAllocation = require('../models/MemberSlotAllocation');
const GymOperatingHours = require('../models/GymOperatingHours');
const SystemSetting = require('../models/SystemSetting');
const { clockAt } = require('../utils/schedule');
const { getGymDateKey, resolveMembershipCredits } = require('../utils/membershipCredits');
const displayTime = value => new Date(`2000-01-01T${value}:00`).toLocaleTimeString('en-US', {
  hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC',
});
const displaySlot = slot => `daily, ${displayTime(slot.startTime)} to ${displayTime(slot.endTime)}`;

const isMembershipEligibleToday = (m, now, todayKey) => {
  if (!m || m.status === 'cancelled' || new Date(m.startDate) > now) return false;
  const { remainingDays, holdExpiresAt } = resolveMembershipCredits(m);
  if (holdExpiresAt && now > holdExpiresAt) return false;
  if (remainingDays > 0) return true;
  if (m.lastAttendanceCreditDate === todayKey) return true;
  return false;
};

const getCurrentMembership = async (memberId, now = new Date(), session = null) => {
  const todayKey = getGymDateKey(now);
  const candidates = await MemberMembership.find({
    member: memberId,
    status: 'active',
    startDate: { $lte: now },
  }).populate('membershipPlan', 'name price duration').sort({ endDate: -1, createdAt: -1 }).session(session);

  return candidates.find((m) => isMembershipEligibleToday(m, now, todayKey)) || null;
};

const validateAttendanceAccess = async (member, now = new Date(), session = null) => {
  // Query member's latest membership with plan details for rich biometric error reporting
  const latestMembership = await MemberMembership.findOne({ member: member._id })
    .populate('membershipPlan', 'name price duration')
    .sort({ endDate: -1, createdAt: -1 })
    .session(session);

  const memberInfo = {
    id: member._id,
    memberId: member.memberId,
    fullName: member.fullName,
    profilePicture: member.profilePicture || null,
    avatarInitials: member.avatarInitials || member.fullName?.split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase() || 'VF',
  };

  const latestCredits = resolveMembershipCredits(latestMembership);
  const membershipInfo = latestMembership ? {
    planName: latestMembership.membershipPlan?.name || 'Membership Plan',
    startDate: latestMembership.startDate,
    endDate: latestMembership.endDate,
    status: latestMembership.status,
    totalDays: latestCredits.totalDays,
    usedDays: latestCredits.usedDays,
    remainingDays: latestCredits.remainingDays,
    holdExpiresAt: latestCredits.holdExpiresAt,
  } : null;

  // 1. Explicit account suspension check
  if (['suspended', 'inactive'].includes(member.registrationStatus) || member.isActive === false) {
    const error = new Error('Member account is inactive or suspended. Please contact reception.');
    error.statusCode = 403;
    error.code = 'ACCOUNT_INACTIVE';
    error.isExpired = false;
    error.member = memberInfo;
    error.membership = membershipInfo;
    throw error;
  }

  // 2. Check for current valid membership (day-credit + hold window aware)
  const todayKey = getGymDateKey(now);
  let membership = await getCurrentMembership(member._id, now, session);
  if (!membership) {
    // Check if there is any paid/non-cancelled membership with remaining held days within the hold window
    const fallbackCandidates = await MemberMembership.find({
      member: member._id,
      startDate: { $lte: now },
      status: { $ne: 'cancelled' },
    }).populate('membershipPlan', 'name price duration').sort({ endDate: -1, createdAt: -1 }).session(session);

    membership = fallbackCandidates.find((m) => {
      if (m.paymentStatus !== 'paid' && !['active', 'frozen'].includes(m.status)) return false;
      return isMembershipEligibleToday(m, now, todayKey);
    }) || null;

    if (membership) {
      if (membership.status === 'frozen') {
        // Auto-unfreeze on punch: member has returned to the gym!
        const frozenDuration = membership.frozenAt ? Math.max(0, now.getTime() - membership.frozenAt.getTime()) : 0;
        const newEndDate = new Date(membership.endDate.getTime() + frozenDuration);
        await MemberMembership.updateOne(
          { _id: membership._id },
          { $set: { status: 'active', endDate: newEndDate, paymentStatus: 'paid' }, $unset: { frozenAt: 1 } },
          session ? { session } : {}
        );
        membership.endDate = newEndDate;
        membership.status = 'active';
        membership.paymentStatus = 'paid';
        membership.frozenAt = undefined;
      } else if (membership.status !== 'active') {
        await MemberMembership.updateOne(
          { _id: membership._id },
          { $set: { status: 'active', paymentStatus: 'paid' } },
          session ? { session } : {}
        );
        membership.status = 'active';
        membership.paymentStatus = 'paid';
      }
    }
  }

  // If a valid membership is active today, auto-heal any stale profile or payment statuses
  if (membership) {
    if (membership.paymentStatus !== 'paid') {
      try {
        await MemberMembership.updateOne(
          { _id: membership._id },
          { $set: { paymentStatus: 'paid', pendingAmount: 0 } },
          session ? { session } : {}
        );
        membership.paymentStatus = 'paid';
      } catch (err) {
        // Non-blocking auto-heal fallback
      }
    }
    if (member.membershipStatus !== 'active' || member.registrationStatus !== 'active') {
      try {
        await MemberProfile.updateOne(
          { _id: member._id },
          { $set: { membershipStatus: 'active', registrationStatus: 'active' } },
          session ? { session } : {}
        );
        member.membershipStatus = 'active';
        member.registrationStatus = 'active';
      } catch (err) {
        // Non-blocking auto-heal fallback
      }
    }
  } else {
    // 3. No current active membership: evaluate latest membership to provide accurate, specific reason
    if (latestMembership) {
      if (new Date(latestMembership.startDate) > now) {
        const startDateStr = new Date(latestMembership.startDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
        const error = new Error(`Membership starts on ${startDateStr}. Check-in not allowed before start date.`);
        error.statusCode = 403;
        error.code = 'MEMBERSHIP_INELIGIBLE';
        error.isExpired = false;
        error.member = memberInfo;
        error.membership = membershipInfo;
        throw error;
      }

      if (latestMembership.paymentStatus !== 'paid' && latestMembership.status !== 'active') {
        const error = new Error('Membership payment is pending. Please complete payment at reception.');
        error.statusCode = 403;
        error.code = 'MEMBERSHIP_INELIGIBLE';
        error.isExpired = false;
        error.member = memberInfo;
        error.membership = membershipInfo;
        throw error;
      }

      if (latestCredits.remainingDays <= 0 && latestMembership.lastAttendanceCreditDate !== todayKey) {
        if (latestMembership.status === 'active') {
          await MemberMembership.updateOne(
            { _id: latestMembership._id },
            { $set: { status: 'expired' } },
            session ? { session } : {}
          );
        }
        const error = new Error(`All ${latestCredits.totalDays} attendance days in your plan have been used. Please renew your plan.`);
        error.statusCode = 403;
        error.code = 'MEMBERSHIP_INELIGIBLE';
        error.isExpired = true;
        error.member = memberInfo;
        error.membership = membershipInfo;
        throw error;
      }

      if (latestMembership.status === 'expired' || (latestCredits.holdExpiresAt && now > latestCredits.holdExpiresAt)) {
        if (latestMembership.status === 'active') {
          await MemberMembership.updateOne(
            { _id: latestMembership._id },
            { $set: { status: 'expired' } },
            session ? { session } : {}
          );
        }
        const holdEnd = latestCredits.holdExpiresAt || latestMembership.endDate;
        const endDateStr = holdEnd ? new Date(holdEnd).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
        const errorMsg = endDateStr ? `Membership validity expired on ${endDateStr}. Please renew your plan.` : 'Your gym membership has expired. Please renew your plan.';
        const error = new Error(errorMsg);
        error.statusCode = 403;
        error.code = 'MEMBERSHIP_INELIGIBLE';
        error.isExpired = true;
        error.member = memberInfo;
        error.membership = membershipInfo;
        throw error;
      }
    }

    const error = new Error('No current, paid membership found. Please renew your plan.');
    error.statusCode = 403;
    error.code = 'MEMBERSHIP_INELIGIBLE';
    error.isExpired = false;
    error.member = memberInfo;
    error.membership = membershipInfo;
    throw error;
  }

  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const { day: currentDay, time: currentTime } = clockAt(now);
  let operatingHours = null;
  try {
    operatingHours = await GymOperatingHours.findOne({ dayOfWeek: currentDay }).session(session);
  } catch (err) {
    operatingHours = null;
  }

  // Practical gym attendance logic:
  // If the member is physically at the scanner punching attendance, the gym is open!
  // Rather than blocking them with "The gym is currently closed", accept the punch
  // and record it under a Special Opening Time.
  const isOutsideScheduledHours = !operatingHours ||
    !operatingHours.isOpen ||
    currentTime < operatingHours.openTime ||
    currentTime >= operatingHours.closeTime ||
    (operatingHours.sessions?.length > 0 && !operatingHours.sessions.some(s => currentTime >= s.startTime && currentTime < s.endTime));

  const isSpecialHours = Boolean(isOutsideScheduledHours);

  let slotAllocation = null;

  // Link member's current slot allocation for reporting/analytics if present
  try {
    slotAllocation = await MemberSlotAllocation.findOne({
      member: member._id,
      status: 'active',
      startDate: { $lte: now },
      $or: [{ endDate: null }, { endDate: { $gte: now } }],
    }).populate('timeSlot').session(session);
  } catch (err) {
    slotAllocation = null;
  }

  // Note: Gym operates on 3 daily sessions (Morning, Afternoon, Evening).
  // Members have unrestricted entry across any of the 3 sessions (1 visit per session, up to 3 visits per day).
  return { membership, slotAllocation, isSpecialHours, operatingHours };
};


module.exports = { validateAttendanceAccess };
