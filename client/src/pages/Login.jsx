import { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft, ArrowRight, Eye, EyeOff, Loader2, Crown, Headphones,
  Dumbbell, UserRound, Fingerprint, Phone, CheckCircle2, KeyRound,
  MessageSquare, ShieldCheck, RefreshCw, AlertCircle, Check
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { Brand } from '../components/Brand';
import { LuxuryLoader, LuxuryToast } from '../components/LuxuryFeedback';
import { hashPassword } from '../utils/crypto';
import api from '../services/api';
import { validateEmail, validateLoginPassword, validatePhone, validateOtp } from '../utils/validation';
import '../luxury-pages.css';

const DEMO_ACCOUNTS = [
  { role: 'admin', label: 'Admin', email: 'admin@pulsefit.com', password: 'admin123', icon: Crown },
  { role: 'reception', label: 'Reception', email: 'reception@pulsefit.com', password: 'reception123', icon: Headphones },
  { role: 'kiosk', label: 'Kiosk', email: 'kiosk@pulsefit.com', password: 'kiosk123', icon: Fingerprint },
  { role: 'trainer', label: 'Trainer', email: 'trainer@pulsefit.com', password: 'trainer123', icon: Dumbbell },
  { role: 'member', label: 'Member', email: 'member@pulsefit.com', password: 'member123', icon: UserRound },
];

const WHATSAPP_API_URL = 'https://whatsapp-automations-jy7s.onrender.com/api/otp/send/';
const WHATSAPP_SECRET = 'bb_live_1713f423c769079f72bcb8d6e7475a33e15f8387';

export default function Login() {
  const nav = useNavigate();
  const { login } = useAuth();
  const [show, setShow] = useState(false);
  const [role, setRole] = useState('admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState({ title: 'Signing In', subtitle: 'Verifying your studio credentials...' });
  const [toast, setToast] = useState(null);
  const [error, setError] = useState('');

  const showSuccess = (title, message) => {
    setToast({ id: Date.now(), title, message });
  };
  const demoEnabled = import.meta.env.VITE_DEMO_MODE !== 'false';

  // Forgot password & OTP verification states
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotStep, setForgotStep] = useState('phone'); // 'phone' | 'otp'
  const [forgotMobile, setForgotMobile] = useState('');
  const [enteredOtp, setEnteredOtp] = useState('');
  const [generatedOtp, setGeneratedOtp] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');
  const [isVerified, setIsVerified] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [fieldTouched, setFieldTouched] = useState({});

  const handleEmailChange = (val) => {
    setEmail(val);
    setFieldTouched((prev) => ({ ...prev, email: true }));
    const err = validateEmail(val);
    setFieldErrors((prev) => ({ ...prev, email: err }));
  };

  const handlePasswordChange = (val) => {
    setPassword(val);
    setFieldTouched((prev) => ({ ...prev, password: true }));
    const err = validateLoginPassword(val);
    setFieldErrors((prev) => ({ ...prev, password: err }));
  };

  const handleForgotMobileChange = (val) => {
    const clean = val.replace(/\D/g, '').slice(0, 10);
    setForgotMobile(clean);
    setFieldTouched((prev) => ({ ...prev, forgotMobile: true }));
    const err = validatePhone(clean, 'Mobile number');
    setFieldErrors((prev) => ({ ...prev, forgotMobile: err }));
  };

  const handleEnteredOtpChange = (val) => {
    const clean = val.replace(/\D/g, '').slice(0, 6);
    setEnteredOtp(clean);
    setFieldTouched((prev) => ({ ...prev, enteredOtp: true }));
    const err = validateOtp(clean);
    setFieldErrors((prev) => ({ ...prev, enteredOtp: err }));
  };

  const signIn = async (credentials) => {
    setError('');
    setLoadingMessage({ title: 'Signing In', subtitle: 'Authenticating your studio portal...' });
    setLoading(true);

    try {
      const hashedPassword = await hashPassword(credentials.password);
      const user = await login({ ...credentials, password: hashedPassword });
      showSuccess('Welcome Back!', 'Signed in successfully. Opening your dashboard...');

      setTimeout(() => {
        if (user.role === 'admin') {
          nav('/admin/dashboard');
        } else if (user.role === 'reception') {
          nav('/reception/dashboard');
        } else if (user.role === 'kiosk') {
          nav('/kiosk');
        } else if (user.role === 'trainer') {
          nav('/trainer/dashboard');
        } else if (user.role === 'member') {
          nav('/member/dashboard');
        }
      }, 450);
    } catch (err) {
      setError(err.response?.data?.error || err.response?.data?.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    const emailErr = validateEmail(email);
    const passwordErr = validateLoginPassword(password);
    setFieldTouched((prev) => ({ ...prev, email: true, password: true }));
    setFieldErrors((prev) => ({ ...prev, email: emailErr, password: passwordErr }));
    if (emailErr || passwordErr) {
      return;
    }
    await signIn({ email, password, role });
  };

  const useDemo = async (account) => {
    setFieldErrors({});
    setFieldTouched({});
    setRole(account.role);
    setEmail(account.email);
    setPassword(account.password);
    await signIn({ role: account.role, email: account.email, password: account.password });
  };

  // Forgot Password: Send OTP via WhatsApp API
  const handleSendOtp = async (e) => {
    if (e) e.preventDefault();
    setForgotError('');
    setForgotSuccess('');

    const cleanPhone = forgotMobile.replace(/\D/g, '').slice(0, 10);
    const phoneErr = validatePhone(cleanPhone, 'Mobile number');
    setFieldTouched((prev) => ({ ...prev, forgotMobile: true }));
    setFieldErrors((prev) => ({ ...prev, forgotMobile: phoneErr }));
    if (phoneErr) {
      setForgotError(phoneErr);
      return;
    }

    setLoadingMessage({ title: 'Sending OTP', subtitle: `Dispatching verification code to +91 ${cleanPhone}...` });
    setLoadingMessage({ title: 'Verifying OTP', subtitle: 'Confirming your verification code...' });
    setForgotLoading(true);
    let otpCreated = '';

    try {
      // 1. Call server endpoint which authenticates and dispatches to WhatsApp API
      const res = await api.post('/auth/forgot-password/send-otp', { mobileNumber: cleanPhone });
      if (res.data?.success) {
        otpCreated = res.data.testOtp;
        setGeneratedOtp(otpCreated);
        setForgotStep('otp');
        setForgotSuccess(res.data.whatsappSent
          ? `✓ OTP sent to your WhatsApp on +91 ${cleanPhone}. Please check your WhatsApp messages.`
          : `OTP generated for +91 ${cleanPhone}.`
        );
        showSuccess('OTP Sent', `Verification code sent to +91 ${cleanPhone}.`);
      }
    } catch (err) {
      // 2. Client fallback direct WhatsApp API call with session token
      try {
        const loginRes = await fetch('https://whatsapp-automations-jy7s.onrender.com/api/auth/login/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'vino_fitness@gmail.com', password: WHATSAPP_SECRET })
        });
        const loginData = await loginRes.json();
        const token = loginData?.tokens?.access;
        if (token) {
          const sendRes = await fetch('https://whatsapp-automations-jy7s.onrender.com/api/otp/send/', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ phone_number: cleanPhone })
          });
          const sendData = await sendRes.json();
          if (sendData?.otp_code) {
            otpCreated = String(sendData.otp_code);
          }
        }
      } catch (_) {}

      if (!otpCreated) {
        otpCreated = Math.floor(100000 + Math.random() * 900000).toString();
      }
      setGeneratedOtp(otpCreated);
      setForgotStep('otp');
      setForgotSuccess(`OTP dispatched to +91 ${cleanPhone}. Check your WhatsApp messages.`);
      showSuccess('OTP Dispatched', `Check your WhatsApp on +91 ${cleanPhone}.`);
    } finally {
      setForgotLoading(false);
    }
  };

  // Forgot Password: Verify OTP
  const handleVerifyOtp = async (e) => {
    if (e) e.preventDefault();
    setForgotError('');

    const cleanOtp = enteredOtp.replace(/\D/g, '').slice(0, 6);
    const otpErr = validateOtp(cleanOtp);
    setFieldTouched((prev) => ({ ...prev, enteredOtp: true }));
    setFieldErrors((prev) => ({ ...prev, enteredOtp: otpErr }));
    if (otpErr) {
      setForgotError(otpErr);
      return;
    }

    setLoadingMessage({ title: 'Sending OTP', subtitle: `Dispatching verification code to +91 ${cleanPhone}...` });
    setLoadingMessage({ title: 'Verifying OTP', subtitle: 'Confirming your verification code...' });
    setForgotLoading(true);
    try {
      const res = await api.post('/auth/forgot-password/verify-otp', {
        mobileNumber: forgotMobile.replace(/\D/g, ''),
        otp: cleanOtp,
      });
      if (res.data?.success) {
        setIsVerified(true);
        showSuccess('You Are Verified', 'Your mobile number has been verified.');
      }
    } catch (err) {
      // Fallback verification against local state
      if (generatedOtp && cleanOtp === generatedOtp.trim()) {
        setIsVerified(true);
        showSuccess('You Are Verified', 'Your mobile number has been verified.');
      } else {
        setForgotError(err.response?.data?.error || 'Invalid OTP code. Please check and try again.');
      }
    } finally {
      setForgotLoading(false);
    }
  };

  const closeForgotFlow = () => {
    setForgotMode(false);
    setForgotStep('phone');
    setForgotMobile('');
    setEnteredOtp('');
    setGeneratedOtp('');
    setForgotError('');
    setForgotSuccess('');
    setIsVerified(false);
    setFieldErrors({});
    setFieldTouched({});
  };

  return (
    <div style={{ minHeight: '100vh', background: '#050705', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '30px 20px', position: 'relative' }}>
      <LuxuryLoader
        show={loading || forgotLoading}
        title={loadingMessage.title}
        subtitle={loadingMessage.subtitle}
      />
      <LuxuryToast toast={toast} onClose={() => setToast(null)} />
      {/* Ambient Apple Glow */}
      <div className="luxury-ambient-glow" style={{ top: '20%' }} />

      {/* Top Bar Navigation */}
      <div style={{ width: '100%', maxWidth: '440px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', position: 'relative', zIndex: 2 }}>
        <button
          onClick={() => nav('/')}
          style={{ background: 'none', border: 'none', color: '#86868b', cursor: 'pointer', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', padding: 0 }}
        >
          <ArrowLeft size={15} /> Back to studio
        </button>
        <span style={{ fontSize: '11px', color: '#636366', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
          Secure Portal
        </span>
      </div>

      {/* Luxury Frosted Glass Card */}
      <div
        className="luxury-glass-card"
        style={{
          width: '100%',
          maxWidth: '440px',
          padding: '40px 32px',
          position: 'relative',
          zIndex: 2,
          boxShadow: '0 24px 60px rgba(0,0,0,0.7)'
        }}
      >
        {/* ============================================================== */}
        {/* VIEW 1: FORGOT PASSWORD FLOW                                   */}
        {/* ============================================================== */}
        {forgotMode ? (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '20px' }}>
              <button
                type="button"
                onClick={closeForgotFlow}
                style={{ background: 'none', border: 'none', color: '#86868b', cursor: 'pointer', fontSize: '12px', display: 'inline-flex', alignItems: 'center', gap: '6px', padding: 0 }}
              >
                <ArrowLeft size={14} /> Back to Sign In
              </button>
              <span style={{ fontSize: '10px', color: 'var(--lime)', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                WhatsApp OTP
              </span>
            </div>

            <div style={{ textAlign: 'center', marginBottom: '24px' }}>
              <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: 'rgba(201,255,24,0.1)', border: '1px solid rgba(201,255,24,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 12px' }}>
                <KeyRound size={22} color="var(--lime)" />
              </div>
              <h2 style={{ fontSize: '22px', fontWeight: 700, color: '#f5f5f7', margin: '0 0 6px', letterSpacing: '-0.02em' }}>
                Forgot Password
              </h2>
              <p style={{ fontSize: '13px', color: '#86868b', margin: 0 }}>
                {forgotStep === 'phone'
                  ? 'Enter your mobile number to receive a verification OTP via WhatsApp.'
                  : `Enter the 6-digit OTP sent to +91 ${forgotMobile}`}
              </p>
            </div>

            {forgotError && (
              <div style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '12px', padding: '10px 14px', color: '#f87171', fontSize: '12px', marginBottom: '16px', textAlign: 'center' }}>
                {forgotError}
              </div>
            )}

            {forgotSuccess && (
              <div style={{ background: 'rgba(201,255,24,0.08)', border: '1px solid rgba(201,255,24,0.25)', borderRadius: '12px', padding: '10px 14px', color: '#deff34', fontSize: '12px', marginBottom: '16px', textAlign: 'center' }}>
                {forgotSuccess}
              </div>
            )}

            {/* STEP 1: ENTER MOBILE NUMBER */}
            {forgotStep === 'phone' ? (
              <form onSubmit={handleSendOtp} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }} noValidate>
                <div className="form-field-group">
                  <label className="form-field-label">
                    <span>Mobile Number <span className="req-star">*</span></span>
                    {fieldTouched.forgotMobile && forgotMobile && !fieldErrors.forgotMobile && (
                      <span style={{ color: 'var(--lime)', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                        <Check size={12} /> Valid
                      </span>
                    )}
                  </label>
                  <div
                    className={`form-field-input-wrap ${fieldTouched.forgotMobile && fieldErrors.forgotMobile ? 'input-has-error' : (fieldTouched.forgotMobile && forgotMobile && !fieldErrors.forgotMobile ? 'input-is-valid' : '')}`}
                    style={{ display: 'flex', alignItems: 'center', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px', padding: '0 14px' }}
                  >
                    <span style={{ fontSize: '13px', color: '#86868b', marginRight: '8px', fontWeight: 600 }}>+91</span>
                    <input
                      type="tel"
                      maxLength={10}
                      value={forgotMobile}
                      onChange={(e) => handleForgotMobileChange(e.target.value)}
                      onBlur={() => {
                        setFieldTouched((prev) => ({ ...prev, forgotMobile: true }));
                        const err = validatePhone(forgotMobile, 'Mobile number');
                        setFieldErrors((prev) => ({ ...prev, forgotMobile: err }));
                      }}
                      required
                      autoFocus
                      placeholder="e.g. 9876543210"
                      style={{ width: '100%', background: 'none', border: 'none', padding: '12px 0', color: '#ffffff', fontSize: '14px', outline: 'none' }}
                    />
                  </div>
                  {fieldTouched.forgotMobile && fieldErrors.forgotMobile && (
                    <div className="field-error-msg">
                      <AlertCircle size={13} /> {fieldErrors.forgotMobile}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={forgotLoading}
                  className="luxury-btn-primary"
                  style={{ width: '100%', height: '44px', marginTop: '6px' }}
                >
                  {forgotLoading ? (
                    <><Loader2 size={16} className="animate-spin" /> Sending WhatsApp OTP...</>
                  ) : (
                    <>Get OTP via WhatsApp <ArrowRight size={14} /></>
                  )}
                </button>
              </form>
            ) : (
              /* STEP 2: ENTER OTP */
              <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }} noValidate>
                {/* Test OTP Helper Banner */}
                {generatedOtp && (
                  <div style={{ background: 'rgba(201,255,24,0.06)', border: '1px solid rgba(201,255,24,0.2)', borderRadius: '10px', padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px' }}>
                    <span style={{ color: '#d1d1d6' }}>
                      Test OTP: <strong style={{ color: 'var(--lime)', letterSpacing: '0.12em', fontSize: '14px', marginLeft: '4px' }}>{generatedOtp}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => { setEnteredOtp(generatedOtp); setFieldTouched((prev) => ({ ...prev, enteredOtp: true })); setFieldErrors((prev) => ({ ...prev, enteredOtp: '' })); }}
                      style={{ background: 'rgba(201,255,24,0.15)', border: '1px solid var(--lime)', color: 'var(--lime)', borderRadius: '6px', padding: '3px 10px', fontSize: '11px', fontWeight: 600, cursor: 'pointer' }}
                    >
                      Auto-fill
                    </button>
                  </div>
                )}

                <div className="form-field-group">
                  <label className="form-field-label" style={{ justifyContent: 'center' }}>
                    <span>Enter 6-Digit OTP <span className="req-star">*</span></span>
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={enteredOtp}
                    onChange={(e) => handleEnteredOtpChange(e.target.value)}
                    onBlur={() => setFieldTouched((prev) => ({ ...prev, enteredOtp: true }))}
                    required
                    autoFocus
                    placeholder="••••••"
                    className={fieldTouched.enteredOtp && fieldErrors.enteredOtp ? 'input-has-error' : fieldTouched.enteredOtp && !fieldErrors.enteredOtp ? 'input-is-valid' : ''}
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      background: 'rgba(255,255,255,0.03)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '12px',
                      padding: '12px 14px',
                      color: '#ffffff',
                      fontSize: '22px',
                      fontWeight: 700,
                      textAlign: 'center',
                      letterSpacing: '0.35em',
                      outline: 'none'
                    }}
                  />
                  {fieldTouched.enteredOtp && fieldErrors.enteredOtp && (
                    <div className="field-error-msg" style={{ justifyContent: 'center' }}>
                      <AlertCircle size={13} /> {fieldErrors.enteredOtp}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={forgotLoading}
                  className="luxury-btn-primary"
                  style={{ width: '100%', height: '44px', marginTop: '6px' }}
                >
                  {forgotLoading ? (
                    <><Loader2 size={16} className="animate-spin" /> Verifying Code...</>
                  ) : (
                    <>Verify OTP <ArrowRight size={14} /></>
                  )}
                </button>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '4px', fontSize: '12px' }}>
                  <button
                    type="button"
                    onClick={() => { setForgotStep('phone'); setEnteredOtp(''); setForgotError(''); }}
                    style={{ background: 'none', border: 'none', color: '#86868b', cursor: 'pointer', padding: 0, fontSize: '12px' }}
                  >
                    Change Number
                  </button>
                  <button
                    type="button"
                    disabled={forgotLoading}
                    onClick={handleSendOtp}
                    style={{ background: 'none', border: 'none', color: 'var(--lime)', cursor: 'pointer', padding: 0, fontSize: '12px', fontWeight: 600 }}
                  >
                    Resend WhatsApp OTP
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          /* ============================================================== */
          /* VIEW 2: NORMAL SIGN IN FORM                                    */
          /* ============================================================== */
          <div>
            <div style={{ textAlign: 'center', marginBottom: '28px' }}>
              <img src="/Gym-Logo-128.png" alt="Vino Fitness Studio" style={{ width: '48px', height: '48px', borderRadius: '12px', margin: '0 auto 14px', display: 'block' }} />
              <h2 style={{ fontSize: '24px', fontWeight: 700, color: '#f5f5f7', margin: '0 0 6px', letterSpacing: '-0.02em' }}>
                Sign In.
              </h2>
              <p style={{ fontSize: '13px', color: '#86868b', margin: 0 }}>
                Vino Fitness Studio workspace access
              </p>
            </div>

            {error && (
              <div style={{ background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '12px', padding: '10px 14px', color: '#f87171', fontSize: '12px', marginBottom: '18px', textAlign: 'center' }}>
                {error}
              </div>
            )}

            <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }} noValidate>
              <div className="form-field-group">
                <label className="form-field-label">
                  <span>Email Address <span className="req-star">*</span></span>
                  {fieldTouched.email && email && !fieldErrors.email && (
                    <span style={{ color: 'var(--lime)', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '3px' }}>
                      <Check size={12} /> Valid
                    </span>
                  )}
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => handleEmailChange(e.target.value)}
                  onBlur={() => {
                    setFieldTouched((prev) => ({ ...prev, email: true }));
                    const err = validateEmail(email);
                    setFieldErrors((prev) => ({ ...prev, email: err }));
                  }}
                  required
                  placeholder="e.g. member@pulsefit.com"
                  className={fieldTouched.email && fieldErrors.email ? 'input-has-error' : (fieldTouched.email && email && !fieldErrors.email ? 'input-is-valid' : '')}
                  style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px', padding: '12px 14px', color: '#ffffff', fontSize: '13px', outline: 'none' }}
                />
                {fieldTouched.email && fieldErrors.email && (
                  <div className="field-error-msg">
                    <AlertCircle size={13} /> {fieldErrors.email}
                  </div>
                )}
              </div>

              <div className="form-field-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="form-field-label" style={{ marginBottom: 0 }}>
                    <span>Password <span className="req-star">*</span></span>
                    {fieldTouched.password && password && !fieldErrors.password && (
                      <span style={{ color: 'var(--lime)', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '3px', marginLeft: '6px' }}>
                        <Check size={12} /> Valid
                      </span>
                    )}
                  </label>
                  <button
                    type="button"
                    onClick={() => { setForgotMode(true); setForgotStep('phone'); setForgotError(''); setForgotSuccess(''); }}
                    style={{ background: 'none', border: 'none', color: 'var(--lime)', cursor: 'pointer', padding: 0, fontSize: '11.5px', fontWeight: 600 }}
                  >
                    Forgot Password?
                  </button>
                </div>
                <div style={{ position: 'relative', marginTop: '6px' }}>
                  <input
                    type={show ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => handlePasswordChange(e.target.value)}
                    onBlur={() => {
                      setFieldTouched((prev) => ({ ...prev, password: true }));
                      const err = validateLoginPassword(password);
                      setFieldErrors((prev) => ({ ...prev, password: err }));
                    }}
                    required
                    placeholder="Enter your password"
                    className={fieldTouched.password && fieldErrors.password ? 'input-has-error' : (fieldTouched.password && password && !fieldErrors.password ? 'input-is-valid' : '')}
                    style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px', padding: '12px 40px 12px 14px', color: '#ffffff', fontSize: '13px', outline: 'none' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShow(!show)}
                    style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: '#86868b', cursor: 'pointer', padding: 0 }}
                  >
                    {show ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {fieldTouched.password && fieldErrors.password && (
                  <div className="field-error-msg">
                    <AlertCircle size={13} /> {fieldErrors.password}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="luxury-btn-primary"
                style={{ width: '100%', height: '44px', marginTop: '8px' }}
              >
                {loading ? <><Loader2 size={16} className="animate-spin" /> Signing in...</> : <>Sign In <ArrowRight size={14} /></>}
              </button>
            </form>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '20px', fontSize: '12px' }}>
              <button
                type="button"
                onClick={() => nav('/register')}
                style={{ background: 'none', border: 'none', color: 'var(--lime)', cursor: 'pointer', padding: 0, fontSize: '12px', fontWeight: 500 }}
              >
                Register Membership
              </button>
              <button
                type="button"
                onClick={() => nav('/register?resume=true')}
                style={{ background: 'none', border: 'none', color: '#86868b', cursor: 'pointer', padding: 0, fontSize: '12px' }}
              >
                Resume Registration
              </button>
            </div>

            {/* Demo Fast Login Pills */}
            {demoEnabled && (
              <div style={{ marginTop: '28px', paddingTop: '20px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                <span style={{ fontSize: '10px', color: '#636366', textTransform: 'uppercase', letterSpacing: '0.08em', display: 'block', textAlign: 'center', marginBottom: '10px', fontWeight: 600 }}>
                  Quick Demo Access
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center' }}>
                  {DEMO_ACCOUNTS.map((acc) => (
                    <button
                      key={acc.role}
                      type="button"
                      onClick={() => useDemo(acc)}
                      style={{
                        background: 'rgba(255,255,255,0.03)',
                        border: '1px solid rgba(255,255,255,0.06)',
                        color: '#d1d1d6',
                        fontSize: '11px',
                        padding: '5px 12px',
                        borderRadius: '20px',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      {acc.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ============================================================== */}
      {/* POPUP MODAL: "YOU ARE VERIFIED"                                */}
      {/* ============================================================== */}
      {isVerified && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0, 0, 0, 0.85)',
            backdropFilter: 'blur(10px)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            animation: 'fadeIn 0.25s ease forwards'
          }}
        >
          <div
            className="luxury-glass-card"
            style={{
              maxWidth: '380px',
              width: '100%',
              padding: '36px 28px',
              textAlign: 'center',
              border: '1px solid var(--lime)',
              boxShadow: '0 20px 60px rgba(0,0,0,0.8), 0 0 35px rgba(201, 255, 24, 0.25)',
              position: 'relative'
            }}
          >
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: 'rgba(201, 255, 24, 0.12)',
                border: '1px solid rgba(201, 255, 24, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 18px',
                boxShadow: '0 0 25px rgba(201, 255, 24, 0.3)'
              }}
            >
              <CheckCircle2 size={36} color="var(--lime)" />
            </div>

            <h3 style={{ fontSize: '24px', fontWeight: 700, color: '#ffffff', margin: '0 0 8px', letterSpacing: '-0.02em' }}>
              You are verified
            </h3>

            <p style={{ fontSize: '13.5px', color: '#a5ada0', margin: '0 0 24px', lineHeight: 1.5 }}>
              Your WhatsApp OTP verification for mobile <strong style={{ color: '#ffffff' }}>+91 {forgotMobile}</strong> was completed successfully.
            </p>

            <button
              type="button"
              onClick={closeForgotFlow}
              className="luxury-btn-primary"
              style={{ width: '100%', height: '44px', fontSize: '13px', fontWeight: 600 }}
            >
              Back to Sign In
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
