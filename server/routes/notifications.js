const express = require('express');
const router = express.Router();
const { protect, authorize } = require('../middleware/auth');
const auditLogger = require('../middleware/auditLogger');
const {
  getNotifications,
  getUnreadCount,
  markAsRead,
  markAllAsRead,
  createNotification,
  bulkCreateNotifications,
  deleteNotification,
  cleanupOldNotifications,
  sendMembershipExpiryReminder,
  sendPaymentDueReminder,
} = require('../controllers/notificationController');

// Specific routes first
router.get('/unread-count', protect, getUnreadCount);
router.put('/read-all', protect, markAllAsRead);
router.post('/bulk', protect, authorize('admin'), auditLogger('bulk_create', 'notification'), bulkCreateNotifications);
router.post('/membership-expiry-reminder', protect, authorize('admin'), auditLogger('expiry_reminder', 'notification'), sendMembershipExpiryReminder);
router.post('/payment-due-reminder', protect, authorize('admin'), auditLogger('payment_due_reminder', 'notification'), sendPaymentDueReminder);
router.delete('/cleanup', protect, authorize('admin'), auditLogger('cleanup', 'notification'), cleanupOldNotifications);
router.put('/:id/read', protect, markAsRead);

// Generic routes
router
  .route('/')
  .get(protect, getNotifications)
  .post(protect, authorize('admin'), auditLogger('create', 'notification'), createNotification);

router.delete('/:id', protect, deleteNotification);

module.exports = router;
