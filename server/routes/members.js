const express = require('express');
const router = express.Router();
const { protect, authorize, authorizeMemberParam } = require('../middleware/auth');
const auditLogger = require('../middleware/auditLogger');
const upload = require('../middleware/upload');
const {
  getMembers,
  getMember,
  createMember,
  getMemberProfile,
  updateMemberProfile,
  uploadMemberAvatar,
  updateMember,
  deleteMember,
  createLegacyMember,
} = require('../controllers/memberController');

router
  .route('/')
  .get(protect, authorize('admin', 'reception'), getMembers)
  .post(protect, authorize('admin', 'reception'), auditLogger('create', 'member'), createMember);

router.post('/legacy', protect, authorize('admin'), auditLogger('create_legacy_member', 'member'), createLegacyMember);

router.get('/profile', protect, authorize('member'), getMemberProfile);
router.put('/profile', protect, authorize('member'), auditLogger('update_profile', 'member'), updateMemberProfile);
router.post('/profile/avatar', protect, authorize('member'), upload.single('avatar'), auditLogger('upload_avatar', 'member'), uploadMemberAvatar);

router
  .route('/:id')
  .get(protect, authorizeMemberParam('id'), getMember)
  .put(protect, authorizeMemberParam('id', { allowTrainer: false }), auditLogger('update', 'member'), updateMember)
  .delete(protect, authorize('admin'), auditLogger('deactivate', 'member'), deleteMember);

router.post('/:id/avatar', protect, authorize('admin', 'reception'), upload.single('avatar'), auditLogger('upload_avatar', 'member'), uploadMemberAvatar);

module.exports = router;
