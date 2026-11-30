const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth');
const {
  register,
  login,
  getMe,
  refreshToken,
  logout,
  sendForgotPasswordOtp,
  verifyForgotPasswordOtp,
} = require('../controllers/authController');

// @route   POST /api/auth/register
// @desc    Register a new user
// @access  Public
router.post('/register', register);

// @route   POST /api/auth/login
// @desc    Login user
// @access  Public
router.post('/login', login);

// @route   POST /api/auth/forgot-password/send-otp
// @desc    Send OTP to mobile via WhatsApp API (Test logic)
// @access  Public
router.post('/forgot-password/send-otp', sendForgotPasswordOtp);

// @route   POST /api/auth/forgot-password/verify-otp
// @desc    Verify OTP for mobile (Test logic)
// @access  Public
router.post('/forgot-password/verify-otp', verifyForgotPasswordOtp);

// @route   GET /api/auth/me
// @desc    Get current logged in user
// @access  Private
router.get('/me', protect, getMe);

// @route   POST /api/auth/refresh
// @desc    Refresh access token
// @access  Public
router.post('/refresh', refreshToken);

// @route   POST /api/auth/logout
// @desc    Logout user
// @access  Private
router.post('/logout', protect, logout);

module.exports = router;
