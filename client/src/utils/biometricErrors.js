/**
 * Parses biometric attendance feedback/errors and provides accurate, mistake-specific
 * titles, messages, and classification so users see the exact reason rather than a generic error.
 */
export function parseBiometricFeedback(next = {}) {
  const code = next.code || next.result?.code || '';
  const rawMsg = next.message || next.result?.message || next.error || '';
  const msgLower = (rawMsg || '').toLowerCase();
  const member = next.result?.member || next.member || next.errorData?.member || null;
  const membership = next.result?.membership || next.membership || next.errorData?.membership || null;
  const isExpiredFlag = Boolean(next.isExpired || next.errorData?.isExpired);

  // 1. Duplicate scan / finger held on sensor
  if (
    code === 'DUPLICATE_SCAN' ||
    msgLower.includes('already recorded') ||
    msgLower.includes('remove your finger')
  ) {
    return {
      type: 'warning',
      title: 'Attendance Already Recorded',
      subtitle: rawMsg || 'Attendance has already been recorded — please remove your finger from the sensor.',
      member,
      action: 'duplicate',
      sessionName: next.result?.sessionName,
    };
  }

  // 2. Already checked out for the session
  if (
    code === 'ALREADY_CHECKED_OUT' ||
    msgLower.includes('already checked out') ||
    msgLower.includes('session was already checked out')
  ) {
    return {
      type: 'warning',
      title: 'Session Already Completed',
      subtitle: rawMsg || 'You have already completed check-out for this session today. See you next workout!',
      member,
      action: 'checkout',
      sessionName: next.result?.sessionName,
    };
  }

  // 3. Already checked in (reconfirmation or active session)
  if (
    code === 'ALREADY_CHECKED_IN' ||
    msgLower.includes('already registered') ||
    msgLower.includes('already checked in') ||
    msgLower.includes('check-in confirmed') ||
    msgLower.includes('another open attendance session')
  ) {
    return {
      type: 'warning',
      title: 'Attendance Already Registered',
      subtitle: rawMsg || 'Attendance already registered for this session. Your check-in is already active.',
      member,
      action: 'checkin',
      sessionName: next.result?.sessionName,
    };
  }

  // 4. Unknown fingerprint (no match in member records)
  if (
    code === 'UNKNOWN_FINGERPRINT' ||
    msgLower.includes('not recognized') ||
    msgLower.includes('no attendance recorded') ||
    msgLower.includes('no match')
  ) {
    return {
      type: 'error',
      title: 'Fingerprint Not Recognized',
      subtitle: 'Fingerprint does not match any enrolled member. Please press firmly or visit reception to enroll.',
      member: null,
    };
  }

  // 5. Poor capture / image quality / sensor moved
  if (
    code === 'POOR_CAPTURE' ||
    msgLower.includes('poor') ||
    msgLower.includes('partial') ||
    msgLower.includes('quality') ||
    msgLower.includes('moved') ||
    msgLower.includes('unclear')
  ) {
    return {
      type: 'warning',
      title: 'Poor Fingerprint Scan',
      subtitle: 'Fingerprint scan was partial or moved. Please clean the sensor and press firmly in the center.',
      member: null,
    };
  }

  // 6. Ambiguous fingerprint (multiple candidate matches)
  if (
    code === 'AMBIGUOUS_FINGERPRINT' ||
    msgLower.includes('ambiguous')
  ) {
    return {
      type: 'warning',
      title: 'Multiple Matches Found',
      subtitle: 'Multiple member matches detected. Please place your registered finger squarely in the center.',
      member: null,
    };
  }

  // 7. Inactive or expired membership
  if (
    code === 'MEMBERSHIP_INELIGIBLE' ||
    code === 'ACCOUNT_INACTIVE' ||
    msgLower.includes('no current, paid membership') ||
    msgLower.includes('account is not active') ||
    msgLower.includes('account is inactive') ||
    msgLower.includes('membership is inactive') ||
    msgLower.includes('membership expired') ||
    msgLower.includes('expired') ||
    isExpiredFlag
  ) {
    const hasValidFutureDate = Boolean(membership?.endDate && new Date(membership.endDate) >= new Date());
    const isActuallyExpired = !hasValidFutureDate && (
      Boolean(isExpiredFlag) ||
      membership?.status === 'expired' ||
      member?.membershipStatus === 'expired' ||
      msgLower.includes('membership expired') ||
      (msgLower.includes('expired on') && !hasValidFutureDate)
    );

    let title = isActuallyExpired ? 'Membership Expired' : 'Membership Notice';
    if (!isActuallyExpired) {
      if (msgLower.includes('starts on') || msgLower.includes('not started')) {
        title = 'Membership Not Started';
      } else if (msgLower.includes('payment') || msgLower.includes('pending')) {
        title = 'Payment Pending';
      } else if (msgLower.includes('frozen')) {
        title = 'Membership Frozen';
      } else if (msgLower.includes('inactive') || msgLower.includes('suspended')) {
        title = 'Account Inactive';
      }
    }

    return {
      type: 'error',
      title,
      subtitle: rawMsg || (isActuallyExpired
        ? 'Your gym membership has expired. Please renew your plan at the reception desk.'
        : 'Your gym membership is not currently active. Please contact reception.'),
      member,
      membership,
      action: isActuallyExpired ? 'expired' : 'ineligible',
    };
  }

  // 8. Inactive enrollment
  if (
    code === 'ENROLLMENT_INACTIVE' ||
    msgLower.includes('enrollment')
  ) {
    return {
      type: 'error',
      title: 'Biometric Enrollment Inactive',
      subtitle: rawMsg || 'Your fingerprint enrollment is inactive or has changed. Please visit reception.',
      member,
    };
  }

  // 9. Gym closed outside operating hours
  if (
    msgLower.includes('gym is currently closed') ||
    msgLower.includes('operating hours')
  ) {
    return {
      type: 'warning',
      title: 'Gym is Currently Closed',
      subtitle: rawMsg || 'Attendance can only be marked during scheduled gym operating hours.',
      member: null,
    };
  }

  // 10. Time slot restriction
  if (
    msgLower.includes('assigned time') ||
    msgLower.includes('slot') ||
    msgLower.includes('time window')
  ) {
    return {
      type: 'warning',
      title: 'Time Slot Restriction',
      subtitle: rawMsg || 'Check-in is blocked outside your registered time slot.',
      member,
    };
  }

  // 12. Stale session review
  if (
    code === 'STALE_SESSION' ||
    msgLower.includes('stale') ||
    msgLower.includes('old open visit needs')
  ) {
    return {
      type: 'warning',
      title: 'Staff Review Required',
      subtitle: rawMsg || 'An earlier open session needs receptionist review before a new punch can be accepted.',
      member,
    };
  }

  // 12b. Session changed / conflict during recording
  if (
    code === 'SESSION_CHANGED' ||
    code === 'ENROLLMENT_CHANGED' ||
    msgLower.includes('attendance changed')
  ) {
    return {
      type: 'warning',
      title: 'Session Conflict',
      subtitle: rawMsg || 'The attendance record was modified. Please scan again.',
      member,
    };
  }

  // 12c. Verification expired or untrusted (server-side session timeout)
  if (
    code === 'VERIFICATION_EXPIRED' ||
    code === 'UNTRUSTED_VERIFICATION' ||
    code === 'INVALID_VERIFICATION' ||
    code === 'EVENT_MISMATCH' ||
    code === 'STATION_INACTIVE' ||
    code === 'INVALID_SESSION' ||
    code === 'INVALID_EVENT' ||
    msgLower.includes('verification') ||
    msgLower.includes('expired or no longer usable')
  ) {
    return {
      type: 'warning',
      title: 'Session Expired',
      subtitle: rawMsg || 'Scanner session timed out. The scanner will restart automatically.',
      member,
    };
  }

  // 12d. Member not found
  if (
    code === 'MEMBER_NOT_FOUND' ||
    msgLower.includes('member no longer exists')
  ) {
    return {
      type: 'error',
      title: 'Member Not Found',
      subtitle: rawMsg || 'This member record was not found. Please contact reception.',
      member,
    };
  }

  // 12e. Transaction / server infrastructure errors
  if (
    code === 'TRANSACTIONS_REQUIRED' ||
    code === 'INVALID_ENGINE_RESULT' ||
    msgLower.includes('replica set')
  ) {
    return {
      type: 'error',
      title: 'Server Configuration Error',
      subtitle: rawMsg || 'The attendance server encountered an infrastructure error. Please contact admin.',
      member: null,
    };
  }

  // 12f. Authorization errors
  if (
    code === 'NOT_AUTHORIZED' ||
    msgLower.includes('administrator access')
  ) {
    return {
      type: 'error',
      title: 'Authorization Required',
      subtitle: rawMsg || 'This kiosk account is not authorized for biometric attendance.',
      member: null,
    };
  }

  // 13. Device disconnected / service offline
  if (
    code === 'DEVICE_DISCONNECTED' ||
    msgLower.includes('disconnected')
  ) {
    return {
      type: 'error',
      title: 'Scanner Disconnected',
      subtitle: 'Biometric sensor is not connected. Please check USB cable and service.',
      member: null,
    };
  }
  if (
    code === 'SERVICE_UNAVAILABLE' ||
    msgLower.includes('service unavailable') ||
    msgLower.includes('service offline')
  ) {
    return {
      type: 'error',
      title: 'Scanner Service Offline',
      subtitle: 'Biometric RD service is not responding. Please verify scanner software is running.',
      member: null,
    };
  }

  // 14. Scan timeout - silent background state, never show as error popup
  if (
    code === 'CAPTURE_TIMEOUT' ||
    code === 'SERVICE_TIMEOUT' ||
    msgLower.includes('-2019') ||
    msgLower.includes('no finger detected in time') ||
    msgLower.includes('capture timed out') ||
    msgLower.includes('scan timed out') ||
    msgLower.includes('timed out')
  ) {
    return {
      type: 'info',
      title: 'Ready for Fingerprint',
      subtitle: 'Scanner active. Place your finger on the sensor.',
      member: null,
      isSilent: true,
    };
  }

  // 15. Manual validation messages
  if (msgLower.includes('check-out time must be after check-in')) {
    return {
      type: 'error',
      title: 'Invalid Check-out Time',
      subtitle: rawMsg,
      member,
    };
  }
  if (msgLower.includes('correction reason')) {
    return {
      type: 'error',
      title: 'Correction Reason Required',
      subtitle: rawMsg,
      member,
    };
  }

  // Pending attendance confirmation
  if (
    code === 'CONFIRMATION_PENDING' ||
    msgLower.includes('not confirmed') ||
    msgLower.includes('retry confirmation')
  ) {
    return {
      type: 'warning',
      title: 'Confirmation Pending',
      subtitle: rawMsg || 'Attendance punch was interrupted before server confirmation. Click below to retry or cancel and scan again.',
      member,
      isPendingConfirmation: true,
      action: 'retry_confirmation',
    };
  }

  // Default fallback
  return {
    type: 'error',
    title: 'Verification Failed',
    subtitle: rawMsg || 'Could not verify attendance. Please try scanning your finger again.',
    member,
  };
}

