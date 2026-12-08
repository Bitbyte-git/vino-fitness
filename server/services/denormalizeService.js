const mongoose = require('mongoose');

function getModel(name) {
  return mongoose.models[name] || mongoose.model(name);
}

async function populateMemberFields(doc, { nameField = 'memberName', codeField = 'memberCode' } = {}) {
  if (!doc?.member) return;
  if (doc[nameField] && doc[codeField] && !doc.isModified('member')) return;

  const MemberProfile = getModel('MemberProfile');
  const query = MemberProfile.findById(doc.member).select('fullName memberId').lean();
  const session = typeof doc.$session === 'function' ? doc.$session() : null;
  if (session) query.session(session);

  const profile = await query;
  if (profile) {
    doc[nameField] = profile.fullName || doc[nameField];
    doc[codeField] = profile.memberId || doc[codeField];
  }
}

async function populateTrainerFields(doc, { nameField = 'trainerName', codeField = 'trainerCode' } = {}) {
  if (!doc?.trainer) return;
  if (doc[nameField] && doc[codeField] && !doc.isModified('trainer')) return;

  const TrainerProfile = getModel('TrainerProfile');
  const query = TrainerProfile.findById(doc.trainer).select('fullName trainerId').lean();
  const session = typeof doc.$session === 'function' ? doc.$session() : null;
  if (session) query.session(session);

  const profile = await query;
  if (profile) {
    doc[nameField] = profile.fullName || doc[nameField];
    doc[codeField] = profile.trainerId || doc[codeField];
  }
}

async function populateSlotFields(doc, { nameField = 'slotName' } = {}) {
  if (!doc?.timeSlot) return;
  if (doc[nameField] && !doc.isModified('timeSlot')) return;

  const GymTimeSlot = getModel('GymTimeSlot');
  const query = GymTimeSlot.findById(doc.timeSlot).select('name').lean();
  const session = typeof doc.$session === 'function' ? doc.$session() : null;
  if (session) query.session(session);

  const slot = await query;
  if (slot?.name) {
    doc[nameField] = slot.name;
  }
}

async function populateAttendancePersonFields(doc) {
  if (!doc) return;
  const session = typeof doc.$session === 'function' ? doc.$session() : null;

  if (doc.member && (!doc.personName || !doc.personCode || doc.isModified('member'))) {
    await populateMemberFields(doc, { nameField: 'personName', codeField: 'personCode' });
    return;
  }

  if (doc.trainer && (!doc.personName || !doc.personCode || doc.isModified('trainer'))) {
    await populateTrainerFields(doc, { nameField: 'personName', codeField: 'personCode' });
    return;
  }

  if (doc.user && (!doc.personName || !doc.personCode || doc.isModified('user'))) {
    const User = getModel('User');
    const query = User.findById(doc.user).select('email role').lean();
    if (session) query.session(session);
    const user = await query;
    if (user) {
      doc.personName = user.email || doc.personName;
      doc.personCode = doc.personCode || (user.role ? user.role.toUpperCase() : 'STAFF');
    }
  }
}

async function syncMemberNameAcrossCollections(member, session = null) {
  if (!member?._id) return;
  const update = {
    $set: {
      memberName: member.fullName || '',
      memberCode: member.memberId || '',
    },
  };
  const attendanceUpdate = {
    $set: {
      personName: member.fullName || '',
      personCode: member.memberId || '',
    },
  };
  const opts = session ? { session } : {};

  await Promise.all([
    getModel('MemberAttendance').updateMany({ member: member._id }, attendanceUpdate, opts),
    getModel('Payment').updateMany({ member: member._id }, update, opts),
    getModel('MemberMembership').updateMany({ member: member._id }, update, opts),
    getModel('TrainerClientAllocation').updateMany({ member: member._id }, update, opts),
    getModel('MemberSlotAllocation').updateMany({ member: member._id }, update, opts),
  ]);
}

async function syncTrainerNameAcrossCollections(trainer, session = null) {
  if (!trainer?._id) return;
  const allocationUpdate = {
    $set: {
      trainerName: trainer.fullName || '',
      trainerCode: trainer.trainerId || '',
    },
  };
  const attendanceUpdate = {
    $set: {
      personName: trainer.fullName || '',
      personCode: trainer.trainerId || '',
    },
  };
  const opts = session ? { session } : {};

  await Promise.all([
    getModel('MemberAttendance').updateMany({ trainer: trainer._id }, attendanceUpdate, opts),
    getModel('TrainerClientAllocation').updateMany({ trainer: trainer._id }, allocationUpdate, opts),
  ]);
}

module.exports = {
  populateMemberFields,
  populateTrainerFields,
  populateSlotFields,
  populateAttendancePersonFields,
  syncMemberNameAcrossCollections,
  syncTrainerNameAcrossCollections,
};
