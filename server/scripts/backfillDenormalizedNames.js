require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const MemberProfile = require('../models/MemberProfile');
const TrainerProfile = require('../models/TrainerProfile');
const User = require('../models/User');
const GymTimeSlot = require('../models/GymTimeSlot');
const MemberAttendance = require('../models/MemberAttendance');
const Payment = require('../models/Payment');
const MemberMembership = require('../models/MemberMembership');
const TrainerClientAllocation = require('../models/TrainerClientAllocation');
const MemberSlotAllocation = require('../models/MemberSlotAllocation');

async function flushBulk(Model, ops) {
  if (!ops.length) return 0;
  const res = await Model.bulkWrite(ops, { ordered: false });
  return res.modifiedCount || 0;
}

async function runBackfill() {
  await connectDB();

  const [members, trainers, users, slots] = await Promise.all([
    MemberProfile.find({}).select('_id fullName memberId').lean(),
    TrainerProfile.find({}).select('_id fullName trainerId').lean(),
    User.find({}).select('_id email role').lean(),
    GymTimeSlot.find({}).select('_id name').lean(),
  ]);

  const memberMap = new Map(members.map((m) => [String(m._id), m]));
  const trainerMap = new Map(trainers.map((t) => [String(t._id), t]));
  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const slotMap = new Map(slots.map((s) => [String(s._id), s]));

  const summary = {};

  // 1. MemberAttendance
  {
    const cursor = MemberAttendance.find({})
      .select('_id member trainer user personName personCode')
      .lean()
      .cursor();
    let ops = [];
    let updated = 0;
    let total = 0;
    for await (const doc of cursor) {
      total += 1;
      let nextName;
      let nextCode;
      if (doc.member && memberMap.has(String(doc.member))) {
        const m = memberMap.get(String(doc.member));
        nextName = m.fullName;
        nextCode = m.memberId;
      } else if (doc.trainer && trainerMap.has(String(doc.trainer))) {
        const t = trainerMap.get(String(doc.trainer));
        nextName = t.fullName;
        nextCode = t.trainerId;
      } else if (doc.user && userMap.has(String(doc.user))) {
        const u = userMap.get(String(doc.user));
        nextName = u.email;
        nextCode = u.role ? u.role.toUpperCase() : 'STAFF';
      }

      if ((nextName && doc.personName !== nextName) || (nextCode && doc.personCode !== nextCode)) {
        const setFields = {};
        if (nextName) setFields.personName = nextName;
        if (nextCode) setFields.personCode = nextCode;
        ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set: setFields } } });
      }
      if (ops.length >= 500) {
        updated += await flushBulk(MemberAttendance, ops);
        ops = [];
      }
    }
    updated += await flushBulk(MemberAttendance, ops);
    summary.memberattendances = { total, updated };
  }

  // 2. Payment
  {
    const cursor = Payment.find({})
      .select('_id member memberName memberCode')
      .lean()
      .cursor();
    let ops = [];
    let updated = 0;
    let total = 0;
    for await (const doc of cursor) {
      total += 1;
      const m = doc.member ? memberMap.get(String(doc.member)) : null;
      if (m && (doc.memberName !== m.fullName || doc.memberCode !== m.memberId)) {
        ops.push({
          updateOne: {
            filter: { _id: doc._id },
            update: { $set: { memberName: m.fullName, memberCode: m.memberId } },
          },
        });
      }
      if (ops.length >= 500) {
        updated += await flushBulk(Payment, ops);
        ops = [];
      }
    }
    updated += await flushBulk(Payment, ops);
    summary.payments = { total, updated };
  }

  // 3. MemberMembership
  {
    const cursor = MemberMembership.find({})
      .select('_id member memberName memberCode')
      .lean()
      .cursor();
    let ops = [];
    let updated = 0;
    let total = 0;
    for await (const doc of cursor) {
      total += 1;
      const m = doc.member ? memberMap.get(String(doc.member)) : null;
      if (m && (doc.memberName !== m.fullName || doc.memberCode !== m.memberId)) {
        ops.push({
          updateOne: {
            filter: { _id: doc._id },
            update: { $set: { memberName: m.fullName, memberCode: m.memberId } },
          },
        });
      }
      if (ops.length >= 500) {
        updated += await flushBulk(MemberMembership, ops);
        ops = [];
      }
    }
    updated += await flushBulk(MemberMembership, ops);
    summary.membermemberships = { total, updated };
  }

  // 4. TrainerClientAllocation
  {
    const cursor = TrainerClientAllocation.find({})
      .select('_id member trainer memberName memberCode trainerName trainerCode')
      .lean()
      .cursor();
    let ops = [];
    let updated = 0;
    let total = 0;
    for await (const doc of cursor) {
      total += 1;
      const m = doc.member ? memberMap.get(String(doc.member)) : null;
      const t = doc.trainer ? trainerMap.get(String(doc.trainer)) : null;
      const setFields = {};
      if (m && doc.memberName !== m.fullName) setFields.memberName = m.fullName;
      if (m && doc.memberCode !== m.memberId) setFields.memberCode = m.memberId;
      if (t && doc.trainerName !== t.fullName) setFields.trainerName = t.fullName;
      if (t && doc.trainerCode !== t.trainerId) setFields.trainerCode = t.trainerId;

      if (Object.keys(setFields).length) {
        ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set: setFields } } });
      }
      if (ops.length >= 500) {
        updated += await flushBulk(TrainerClientAllocation, ops);
        ops = [];
      }
    }
    updated += await flushBulk(TrainerClientAllocation, ops);
    summary.trainerclientallocations = { total, updated };
  }

  // 5. MemberSlotAllocation
  {
    const cursor = MemberSlotAllocation.find({})
      .select('_id member timeSlot memberName memberCode slotName')
      .lean()
      .cursor();
    let ops = [];
    let updated = 0;
    let total = 0;
    for await (const doc of cursor) {
      total += 1;
      const m = doc.member ? memberMap.get(String(doc.member)) : null;
      const s = doc.timeSlot ? slotMap.get(String(doc.timeSlot)) : null;
      const setFields = {};
      if (m && doc.memberName !== m.fullName) setFields.memberName = m.fullName;
      if (m && doc.memberCode !== m.memberId) setFields.memberCode = m.memberId;
      if (s && doc.slotName !== s.name) setFields.slotName = s.name;

      if (Object.keys(setFields).length) {
        ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set: setFields } } });
      }
      if (ops.length >= 500) {
        updated += await flushBulk(MemberSlotAllocation, ops);
        ops = [];
      }
    }
    updated += await flushBulk(MemberSlotAllocation, ops);
    summary.memberslotallocations = { total, updated };
  }

  console.log('Backfill complete:', JSON.stringify(summary, null, 2));
  await mongoose.disconnect();
}

runBackfill().catch(async (err) => {
  console.error('Backfill failed:', err);
  try {
    await mongoose.disconnect();
  } catch {}
  process.exit(1);
});
