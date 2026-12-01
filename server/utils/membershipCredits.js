const config = require('../config/env');
const { addMonthsClamped } = require('./date');

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Returns YYYY-MM-DD in the configured gym timezone for a given Date.
 */
function getGymDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.gym.timezone || 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  return `${year}-${month}-${day}`;
}

/**
 * Computes exact calendar days between startDate and endDate (e.g. Jan 1 -> Feb 1 = 31 days).
 */
function calculatePlanTotalDays(startDate, endDate) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 30;
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / DAY_MS));
}

/**
 * Maximum validity window for held unused days (1 year from startDate, or endDate if longer).
 */
function calculateHoldExpiresAt(startDate, endDate) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  const oneYearAfterStart = addMonthsClamped(start, 12);
  return end > oneYearAfterStart ? end : oneYearAfterStart;
}

/**
 * Builds initial day-credit fields for a newly created/activated membership.
 */
function initializeMembershipCredits(startDate, endDate) {
  const totalDays = calculatePlanTotalDays(startDate, endDate);
  const holdExpiresAt = calculateHoldExpiresAt(startDate, endDate);
  return {
    totalDays,
    usedDays: 0,
    remainingDays: totalDays,
    holdExpiresAt,
  };
}

/**
 * Resolves effective remaining days & hold expiry for both new and legacy memberships.
 */
function resolveMembershipCredits(membership) {
  if (!membership) {
    return { totalDays: 0, usedDays: 0, remainingDays: 0, holdExpiresAt: null };
  }
  const totalDays =
    typeof membership.totalDays === 'number' && membership.totalDays > 0
      ? membership.totalDays
      : calculatePlanTotalDays(membership.startDate, membership.endDate);
  const usedDays = typeof membership.usedDays === 'number' ? Math.max(0, membership.usedDays) : 0;
  const remainingDays =
    typeof membership.remainingDays === 'number'
      ? Math.max(0, membership.remainingDays)
      : Math.max(0, totalDays - usedDays);
  const holdExpiresAt = membership.holdExpiresAt
    ? new Date(membership.holdExpiresAt)
    : calculateHoldExpiresAt(membership.startDate, membership.endDate);

  return { totalDays, usedDays, remainingDays, holdExpiresAt };
}

/**
 * Deducts 1 attendance day from remainingDays on the first check-in of a calendar date.
 * Multiple punches / sessions on the same calendar date do NOT deduct extra days.
 */
async function consumeAttendanceDayCredit(MemberMembership, MemberAttendance, membership, memberId, now = new Date(), session = null) {
  if (!membership) return null;

  const todayKey = getGymDateKey(now);
  let { totalDays, usedDays, remainingDays, holdExpiresAt } = resolveMembershipCredits(membership);

  // Backfill legacy memberships that did not have totalDays initialized yet
  if (typeof membership.totalDays !== 'number' || membership.totalDays <= 0) {
    const distinctDates = await MemberAttendance.distinct('attendanceDate', {
      member: memberId,
      attendanceDate: { $gte: membership.startDate, $lt: now },
    });
    usedDays = Math.min(totalDays, distinctDates.length);
    remainingDays = Math.max(0, totalDays - usedDays);
  }

  // Same calendar day: already consumed today's day credit
  if (membership.lastAttendanceCreditDate === todayKey) {
    if (typeof membership.totalDays !== 'number' || !membership.holdExpiresAt) {
      await MemberMembership.updateOne(
        { _id: membership._id },
        { $set: { totalDays, usedDays, remainingDays, holdExpiresAt } },
        session ? { session } : {}
      );
    }
    return { totalDays, usedDays, remainingDays, holdExpiresAt, deductedToday: false };
  }

  // First check-in on this calendar day: deduct 1 day
  const nextUsedDays = usedDays + 1;
  const nextRemainingDays = Math.max(0, remainingDays - 1);

  await MemberMembership.updateOne(
    { _id: membership._id },
    {
      $set: {
        totalDays,
        usedDays: nextUsedDays,
        remainingDays: nextRemainingDays,
        holdExpiresAt,
        lastAttendanceCreditDate: todayKey,
      },
    },
    session ? { session } : {}
  );

  membership.totalDays = totalDays;
  membership.usedDays = nextUsedDays;
  membership.remainingDays = nextRemainingDays;
  membership.holdExpiresAt = holdExpiresAt;
  membership.lastAttendanceCreditDate = todayKey;

  return {
    totalDays,
    usedDays: nextUsedDays,
    remainingDays: nextRemainingDays,
    holdExpiresAt,
    deductedToday: true,
  };
}

module.exports = {
  getGymDateKey,
  calculatePlanTotalDays,
  calculateHoldExpiresAt,
  initializeMembershipCredits,
  resolveMembershipCredits,
  consumeAttendanceDayCredit,
};
