const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const auditLogger = require('../middleware/auditLogger');
const {
  getMembershipPlans,
  getMembershipPlan,
  createMembershipPlan,
  updateMembershipPlan,
  deleteMembershipPlan,
} = require('../controllers/membershipPlanController');

router
  .route('/')
  .get(getMembershipPlans)
  .post(protect, authorize('admin'), auditLogger('create', 'membership_plan'), createMembershipPlan);

router
  .route('/:id')
  .get(getMembershipPlan)
  .put(protect, authorize('admin'), auditLogger('update', 'membership_plan'), updateMembershipPlan)
  .delete(protect, authorize('admin'), auditLogger('delete', 'membership_plan'), deleteMembershipPlan);

module.exports = router;
