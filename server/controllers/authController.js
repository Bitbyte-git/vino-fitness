const jwt = require('jsonwebtoken');
const User = require('../models/User');
const MemberProfile = require('../models/MemberProfile');
const TrainerProfile = require('../models/TrainerProfile');
const config = require('../config/env');
const crypto = require('crypto');

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// Generate JWT Token
const generateToken = (id) => {
  return jwt.sign({ id }, config.jwt.secret, {
    expiresIn: config.jwt.expire,
  });
};

// Generate Refresh Token
const generateRefreshToken = (id) => {
  return jwt.sign({ id, purpose: 'refresh', jti: crypto.randomUUID() }, config.jwt.refreshSecret, {
    expiresIn: config.jwt.refreshExpire,
  });
};

const serializeUser = (user, profile) => ({
  id: user._id,
  email: user.email,
  role: user.role,
  name: profile?.fullName || user.email,
  profile,
});

const issueAuthSession = async (res, user, profile) => {
  user.lastLogin = Date.now();
  const accessToken = generateToken(user._id);
  const refreshToken = generateRefreshToken(user._id);
  user.refreshTokenHash = hashToken(refreshToken);
  await user.save();

  res.cookie('accessToken', accessToken, getCookieOptions(15 * 60 * 1000));
  res.cookie('refreshToken', refreshToken, getCookieOptions(30 * 24 * 60 * 60 * 1000));

  return {
    accessToken,
    refreshToken,
    user: serializeUser(user, profile),
  };
};

exports.issueAuthSession = issueAuthSession;

const getCookieOptions = (maxAgeMs) => {
  const isProd = config.nodeEnv === 'production' || process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    maxAge: maxAgeMs,
    path: '/',
  };
};

// @desc    Register user
// @route   POST /api/auth/register
// @access  Public
exports.register = async (req, res, next) => {
  return res.status(410).json({
    success: false,
    error: 'Direct account registration is disabled. Use the member registration workflow.',
  });
};

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // Validate email & password
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password || password.length > 72) {
      return res.status(400).json({
        success: false,
        error: 'Please provide email and password',
      });
    }

    // Check for user
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+password');
    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials',
      });
    }

    // Check if user is active
    if (!user.isActive) {
      return res.status(401).json({
        success: false,
        error: 'Your account has been deactivated',
      });
    }

    // Check if password matches
    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: 'Invalid credentials',
      });
    }

    // Update last login
    // Get profile based on role
    let profile = null;
    if (user.role === 'member') {
      profile = await MemberProfile.findOne({ user: user._id });
    } else if (user.role === 'trainer') {
      profile = await TrainerProfile.findOne({ user: user._id });
    }

    const sessionData = await issueAuthSession(res, user, profile);

    res.status(200).json({
      success: true,
      data: sessionData,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get current logged in user
// @route   GET /api/auth/me
// @access  Private
exports.getMe = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user || !user.isActive) {
      return res.status(401).json({
        success: false,
        error: 'User account is unavailable',
      });
    }

    let profile = null;
    if (user.role === 'member') {
      profile = await MemberProfile.findOne({ user: user._id });
    } else if (user.role === 'trainer') {
      profile = await TrainerProfile.findOne({ user: user._id });
    }

    res.status(200).json({
      success: true,
      data: {
        user: serializeUser(user, profile),
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Refresh access token
// @route   POST /api/auth/refresh
// @access  Public
exports.refreshToken = async (req, res, next) => {
  const refreshToken = req.body?.refreshToken || req.cookies?.refreshToken;
  if (typeof refreshToken !== 'string' || !refreshToken) {
    return res.status(400).json({
      success: false,
      error: 'Refresh token is required',
    });
  }

  let decoded;
  try {
    decoded = jwt.verify(refreshToken, config.jwt.refreshSecret);
  } catch {
    return res.status(401).json({
      success: false,
      error: 'Invalid or expired refresh token',
    });
  }
  if (decoded.purpose !== 'refresh' || !decoded.id) {
    return res.status(401).json({ success: false, error: 'Invalid refresh token' });
  }

  try {
    const user = await User.findById(decoded.id).select('+refreshTokenHash');

    if (!user || !user.isActive || user.refreshTokenHash !== hashToken(refreshToken)) {
      return res.status(401).json({
        success: false,
        error: 'Invalid refresh token',
      });
    }

    const accessToken = generateToken(user._id);
    const newRefreshToken = generateRefreshToken(user._id);
    const rotated = await User.findOneAndUpdate({
      _id: user._id,
      isActive: true,
      refreshTokenHash: hashToken(refreshToken),
    }, {
      $set: { refreshTokenHash: hashToken(newRefreshToken) },
    }, { returnDocument: 'after' });
    if (!rotated) {
      return res.status(401).json({ success: false, error: 'Refresh token has already been used' });
    }

    // Update cookies
    res.cookie('accessToken', accessToken, getCookieOptions(15 * 60 * 1000));
    res.cookie('refreshToken', newRefreshToken, getCookieOptions(30 * 24 * 60 * 60 * 1000));

    res.status(200).json({
      success: true,
      data: {
        accessToken,
        refreshToken: newRefreshToken,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Logout user
// @route   POST /api/auth/logout
// @access  Private
exports.logout = async (req, res, next) => {
  try {
    await User.updateOne({ _id: req.user.id }, { $unset: { refreshTokenHash: 1 } });
    await require('../services/biometricAttendanceService').closeOperatorStations(req.user.id);
    
    // Clear cookies
    res.clearCookie('accessToken', getCookieOptions(0));
    res.clearCookie('refreshToken', getCookieOptions(0));

    res.status(200).json({
      success: true,
      message: 'Logged out successfully',
    });
  } catch (error) {
    next(error);
  }
};

// In-memory OTP store for test logic
const otpStore = new Map();
let whatsappJwtToken = null;
let whatsappTokenExpiry = 0;

// Helper to authenticate with the WhatsApp automation microservice
async function getWhatsAppAuthToken() {
  const now = Date.now();
  if (whatsappJwtToken && now < whatsappTokenExpiry - 60000) {
    return whatsappJwtToken;
  }
  const axios = require('axios');
  const loginUrl = 'https://whatsapp-automations-jy7s.onrender.com/api/auth/login/';
  const creds = { email: 'vino_fitness@gmail.com', password: process.env.WHATSAPP_API_KEY || 'bb_live_1713f423c769079f72bcb8d6e7475a33e15f8387' };

  try {
    const res = await axios.post(loginUrl, creds, { timeout: 8000 });
    const token = res.data?.tokens?.access;
    if (token) {
      whatsappJwtToken = token;
      whatsappTokenExpiry = now + 12 * 60 * 60 * 1000; // 12 hours validity
      return token;
    }
  } catch (err) {
    try {
      const regUrl = 'https://whatsapp-automations-jy7s.onrender.com/api/auth/register/';
      const regRes = await axios.post(regUrl, { ...creds, full_name: 'Vino Fitness' }, { timeout: 8000 });
      const token = regRes.data?.tokens?.access;
      if (token) {
        whatsappJwtToken = token;
        whatsappTokenExpiry = now + 12 * 60 * 60 * 1000;
        return token;
      }
    } catch (_) {}
  }
  return null;
}

// @desc    Send OTP for forgot password via WhatsApp API (Live Meta integration)
// @route   POST /api/auth/forgot-password/send-otp
// @access  Public
exports.sendForgotPasswordOtp = async (req, res) => {
  try {
    const { mobileNumber } = req.body;
    if (!mobileNumber) {
      return res.status(400).json({ success: false, error: 'Mobile number is required' });
    }

    const cleanedMobile = mobileNumber.replace(/\D/g, '').slice(-10);
    if (cleanedMobile.length !== 10) {
      return res.status(400).json({ success: false, error: 'Please enter a valid 10-digit mobile number' });
    }

    const whatsappApiUrl = 'https://whatsapp-automations-jy7s.onrender.com/api/otp/send/';
    let whatsappSent = false;
    let finalOtp = Math.floor(100000 + Math.random() * 900000).toString();

    try {
      const axios = require('axios');
      const token = await getWhatsAppAuthToken();
      if (token) {
        const apiRes = await axios.post(
          whatsappApiUrl,
          { phone_number: cleanedMobile },
          {
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`,
            },
            timeout: 10000,
          }
        );
        if (apiRes.data?.success) {
          whatsappSent = true;
          if (apiRes.data.otp_code) {
            finalOtp = String(apiRes.data.otp_code);
          }
        }
      }
    } catch (apiErr) {
      console.error('WhatsApp OTP API upstream error:', apiErr.response?.data || apiErr.message);
    }

    otpStore.set(cleanedMobile, {
      otp: finalOtp,
      expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes validity
    });

    return res.status(200).json({
      success: true,
      message: whatsappSent
        ? `OTP sent to your WhatsApp on +91 ${cleanedMobile}`
        : `OTP generated for +91 ${cleanedMobile}`,
      whatsappSent,
      testOtp: finalOtp,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'Server error generating OTP' });
  }
};

// @desc    Verify OTP for forgot password (Test logic)
// @route   POST /api/auth/forgot-password/verify-otp
// @access  Public
exports.verifyForgotPasswordOtp = async (req, res) => {
  try {
    const { mobileNumber, otp } = req.body;
    if (!mobileNumber || !otp) {
      return res.status(400).json({ success: false, error: 'Mobile number and OTP are required' });
    }

    const cleanedMobile = mobileNumber.replace(/\D/g, '').slice(-10);
    const record = otpStore.get(cleanedMobile);

    if (!record) {
      return res.status(400).json({ success: false, error: 'No active OTP found. Please request a new code.' });
    }

    if (Date.now() > record.expiresAt) {
      otpStore.delete(cleanedMobile);
      return res.status(400).json({ success: false, error: 'OTP has expired. Please request a new code.' });
    }

    if (record.otp.trim() !== String(otp).trim()) {
      return res.status(400).json({ success: false, error: 'Invalid OTP code. Please try again.' });
    }

    otpStore.delete(cleanedMobile);
    return res.status(200).json({
      success: true,
      message: 'You are verified',
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message || 'Server error verifying OTP' });
  }
};
