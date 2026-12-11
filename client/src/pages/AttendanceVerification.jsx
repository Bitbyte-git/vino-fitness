import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Fingerprint,
  CheckCircle2,
  AlertCircle,
  Pause,
  Play,
  RefreshCw,
  Maximize2,
  Minimize2,
  ArrowLeft,
  Flame,
  ArrowDownRight,
  ArrowUpRight,
  Clock,
  Sparkles,
  ShieldCheck,
  LogOut,
  Volume2,
  VolumeX,
  Languages,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { createMorFinAuth } from '../services/morfinAuth.mjs';
import { createAttendanceScanner } from '../services/attendanceScanner.mjs';
import AttendancePopup from '../components/AttendancePopup';
import { parseBiometricFeedback } from '../utils/biometricErrors';
import { Brand } from '../components/Brand';
import {
  isAudioEnabled,
  setAudioEnabled,
  getAudioMode,
  setAudioMode,
  speakVoiceCue,
  speakEnglishCue,
  playWelcomeAudio,
} from '../utils/kioskAudio';
import { getInitials } from '../utils/avatar';
import '../attendance-kiosk.css';

const initial = { phase: 'initializing', message: 'Connecting to biometric scanner…' };

export default function AttendanceVerification({ standalone = true }) {
  const nav = useNavigate();
  const { logout, user } = useAuth();
  const [state, setState] = useState(initial);
  const [popup, setPopup] = useState(null);
  const [lastPunch, setLastPunch] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [pausedState, setPausedState] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(isAudioEnabled);
  const [audioMode, setAudioModeState] = useState(getAudioMode);
  const [clientKey] = useState('');

  const controller = useRef(null);
  const paused = useRef(false);
  const timerRef = useRef(null);
  const containerRef = useRef(null);

  // Keep live clock updated
  useEffect(() => {
    const clockInterval = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(clockInterval);
  }, []);

  const handleClosePopup = useCallback(() => {
    setPopup(null);
  }, []);

  const triggerPopup = (data) => {
    setPopup({ ...data, id: Date.now() });
    if (data.type === 'success' && data.member) {
      setLastPunch({
        name: data.member.fullName || 'Member',
        memberId: data.member.memberId || '',
        profilePicture: data.member.profilePicture || null,
        avatarInitials: data.member.avatarInitials,
        personType: data.member.personType || 'member',
        action: data.action || 'Check in',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        session: (data.sessionName || getSessionName()).toLowerCase().replace(' session', ''),
      });
    }
  };

  const getSessionName = () => {
    const hour = currentTime.getHours();
    if (hour < 12) return 'Morning Session';
    if (hour < 16) return 'Afternoon Session';
    return 'Evening Session';
  };

  const getSessionTiming = () => {
    const hour = currentTime.getHours();
    if (hour < 12) return '5:00 AM – 10:00 AM';
    if (hour < 17) return '10:00 AM – 5:00 PM (Break)';
    return '5:00 PM – 9:00 PM';
  };

  useEffect(() => {
    let live = true;
    let exiting = false;

    // Load recent punch on initial terminal mount
    api.get('/attendance/biometric/overview')
      .then((res) => {
        if (!live) return;
        const latestEvent = res.data?.data?.events?.[0];
        if (latestEvent && latestEvent.member) {
          setLastPunch((current) => {
            if (current) return current;
            return {
              name: latestEvent.member.fullName || 'Member',
              memberId: latestEvent.member.memberId || '',
              profilePicture: latestEvent.member.profilePicture || null,
              avatarInitials: latestEvent.member.avatarInitials,
              personType: latestEvent.member.personType || 'member',
              action: latestEvent.action === 'checkout' ? 'Check out' : 'Check in',
              time: new Date(latestEvent.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
              session: getSessionName().toLowerCase().replace(' session', ''),
            };
          });
        }
      })
      .catch(() => { });

    const unpack = (request) => request.then((r) => r.data.data);
    const transport = {
      capabilities: (signal) => unpack(api.get('/attendance/biometric/capabilities', { signal })),
      candidates: (signal) => unpack(api.get('/attendance/biometric/candidates', { signal })),
      open: (signal) => unpack(api.post('/attendance/biometric/stations', {}, { signal })),
      close: (stationToken) => unpack(api.post('/attendance/biometric/stations/close', { stationToken })),
      challenge: (stationToken, signal) => unpack(api.post('/attendance/biometric/challenges', { stationToken }, { signal })),
      identify: (stationToken, verificationToken, captureOrMatch, signal) => {
        if (captureOrMatch?.matchedMemberId) {
          return unpack(api.post('/attendance/biometric/identify', {
            stationToken,
            verificationToken,
            matchedMemberId: captureOrMatch.matchedMemberId,
            matchedEnrollmentReference: captureOrMatch.matchedEnrollmentReference,
            diagnostics: captureOrMatch.diagnostics,
          }, { signal }));
        }
        return unpack(api.post('/attendance/biometric/identify', {
          stationToken,
          verificationToken,
          probeTemplate: captureOrMatch?.templateBase64,
          templateFormat: captureOrMatch?.templateFormat,
        }, { signal }));
      },
      record: (event, signal) => unpack(api.post('/attendance/biometric/record', event, { signal })),
      rearm: (stationToken) => unpack(api.post('/attendance/biometric/stations/rearm', { stationToken })),
    };

    const scanner = createMorFinAuth({
      baseUrl: import.meta.env.VITE_MANTRA_SERVICE_URL || 'https://localhost:8030/morfinauth',
    });
    const sessionRunner = scanner.runSession;
    scanner.runSession = (options, task) => sessionRunner({ ...options, clientKey }, task);

    const flow = createAttendanceScanner({
      scanner,
      transport,
      onState: (next) => {
        if (!live || exiting) return;
        setState(next);

        if (next.result?.recorded) {
          triggerPopup({
            type: 'success',
            title: 'Thank you! Attendance marked',
            subtitle: next.result.reconfirmed
              ? (next.result.message || 'Check-in confirmed. You are already checked in.')
              : next.result.action === 'checkout'
                ? (next.result.message || `Check-out recorded (${next.result.sessionDurationFormatted || 'session workout'}).`)
                : next.result.registeredSlot?.timing
                  ? `Check-in recorded successfully. Welcome to Vino Fitness Studio! (Registered timing: ${next.result.registeredSlot.timing})`
                  : 'Check-in recorded successfully. Welcome to Vino Fitness Studio!',
            member: next.result.member,
            action: next.result.action === 'checkout' ? 'Check out' : 'Check in',
            sessionName: next.result.sessionName,
            duration: next.result.action === 'checkout' ? next.result.sessionDurationFormatted : null,
            dailySpending: next.result.dailySpending,
          });
        } else if (
          next.code === 'UNKNOWN_FINGERPRINT' ||
          next.code === 'POOR_CAPTURE' ||
          next.code === 'AMBIGUOUS_FINGERPRINT' ||
          (next.phase === 'result' && !next.result?.recorded) ||
          next.phase === 'error' ||
          next.phase === 'disconnected'
        ) {
          const feedback = parseBiometricFeedback(next);
          triggerPopup(feedback);
        }
      },
    });

    controller.current = flow;

    const stop = async (reason) => {
      await flow.stop(reason);
    };

    const visibility = () => {
      if (document.hidden) {
        void stop('Paused while tab is hidden.');
      } else if (!paused.current && !exiting) {
        void (async () => {
          if (live && !document.hidden && !paused.current && !exiting) {
            await flow.start();
          }
        })();
      }
    };

    const logout = () => {
      exiting = true;
      paused.current = true;
      void stop('Exiting attendance verification.');
    };

    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pulsefit:auth-stopping', logout);

    if (!document.hidden) {
      void flow.start();
    }

    return () => {
      live = false;
      exiting = true;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pulsefit:auth-stopping', logout);
      void flow.stop('Attendance verification closed.');
      controller.current = null;
    };
  }, [clientKey]);

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setAudioEnabled(next);
  };

  useEffect(() => {
    const handleAudioModeUpdate = (e) => {
      if (e.detail?.mode) setAudioModeState(e.detail.mode);
    };
    window.addEventListener('pulsefit:audio-mode-changed', handleAudioModeUpdate);
    return () => window.removeEventListener('pulsefit:audio-mode-changed', handleAudioModeUpdate);
  }, []);

  const handleSelectAudioMode = (e) => {
    const selected = e.target.value;
    setAudioModeState(selected);
    setAudioMode(selected);

    // Audio cue preview for immediate feedback
    if (soundEnabled) {
      if (selected === 'tamil') {
        speakVoiceCue({
          tamil: 'தமிழ் குரல் முறை தேர்வு செய்யப்பட்டது.',
          phonetic: 'Tamil kural murai thervu seiyappattadhu.',
          english: 'Tamil voice mode enabled.',
        });
      } else if (selected === 'english') {
        speakEnglishCue({
          english: 'English voice mode enabled.',
        });
      } else if (selected === '11labs') {
        playWelcomeAudio('');
      }
    }
  };

  const togglePause = async () => {
    if (paused.current) {
      paused.current = false;
      setPausedState(false);
      setState(initial);
      await controller.current?.start({ recover: false });
    } else {
      paused.current = true;
      setPausedState(true);
      await controller.current?.stop('Paused by user');
      setState({ phase: 'paused', message: 'Attendance scanner paused.' });
    }
  };

  const handleRetry = async () => {
    paused.current = false;
    setPausedState(false);
    setState(initial);
    await controller.current?.start({ recover: true });
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen?.().catch(() => { });
      setIsFullscreen(true);
    } else {
      document.exitFullscreen?.().catch(() => { });
      setIsFullscreen(false);
    }
  };

  const isCapturing = state.phase === 'capturing';
  const isIdentifying = state.phase === 'identifying' || state.phase === 'recording';
  const isReady = isCapturing || state.phase === 'initializing' || state.phase === 'rearming';
  const showVerifiedAvatar = Boolean(lastPunch && !isIdentifying && !pausedState);

  return (
    <div
      ref={containerRef}
      className={`attendance-verification-module ${standalone ? 'standalone-mode' : ''} ${isFullscreen ? 'fullscreen-mode' : ''}`}
    >
      <AttendancePopup popup={popup} onClose={handleClosePopup} />

      {/* Top Header / Bar */}
      <header className="verification-header">
        <div className="verification-brand-group">
          {standalone && (
            <button
              className="verification-back-btn"
              onClick={() => nav(-1)}
              title="Return to Dashboard"
              aria-label="Back"
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <div className="verification-logo-wrap">
            <img src="/vino-fitness-logo-128.webp" alt="Vino Fitness Studio" className="verification-logo-img" />
            <div>
              <h1 className="verification-studio-name">VINO FITNESS STUDIO</h1>
              <span className="verification-studio-sub">UNISEX FITNESS STUDIO • BIOMETRIC ATTENDANCE</span>
            </div>
          </div>
        </div>

        <div className="verification-header-meta">
          <div className="verification-session-chip">
            <Clock size={14} color="var(--color-primary)" />
            <div>
              <b>{getSessionName()}</b>
              <small>{getSessionTiming()}</small>
            </div>
          </div>

          <div className="verification-time-chip">
            <span className="live-clock-time">
              {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
            <small className="live-clock-date">
              {currentTime.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}
            </small>
          </div>

          <div className="verification-controls">
            <button
              className={`verification-tool-btn ${soundEnabled ? '' : 'muted'}`}
              onClick={toggleSound}
              title={soundEnabled ? 'Mute Punch Voice & Chimes' : 'Enable Punch Voice & Chimes'}
            >
              {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} style={{ color: '#ff6b72' }} />}
              <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
            </button>
            <div
              className={`verification-audio-dropdown-wrapper ${soundEnabled ? '' : 'disabled'}`}
              title="Voice Announcement Mode"
            >
              <Languages size={15} className="verification-audio-dropdown-icon" />
              <select
                className="verification-audio-dropdown-select"
                value={audioMode}
                onChange={handleSelectAudioMode}
                disabled={!soundEnabled}
                aria-label="Voice Announcement Mode"
              >
                <option value="tamil">Tamil</option>
                <option value="english">English</option>
                <option value="11labs">11-Labs</option>
              </select>
            </div>
            <button
              className={`verification-tool-btn ${pausedState ? 'paused' : ''}`}
              onClick={togglePause}
              title={pausedState ? 'Resume Scanner' : 'Pause Scanner'}
            >
              {pausedState ? <Play size={16} /> : <Pause size={16} />}
              <span>{pausedState ? 'Resume' : 'Pause'}</span>
            </button>
            <button
              className="verification-tool-btn"
              onClick={handleRetry}
              title="Retry / Reconnect Scanner"
            >
              <RefreshCw size={15} />
            </button>
            <button
              className="verification-tool-btn"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Kiosk'}
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <button
              className="verification-tool-btn"
              onClick={async () => {
                await logout();
                nav('/login');
              }}
              title="Sign out of Attendance Terminal"
            >
              <LogOut size={15} />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Minimal Visual Verification Center */}
      <main className="verification-body">
        <div className="verification-scanner-stage">
          {/* Circular Interactive Scanner Target */}
          <div
            className={`scanner-target-ring ${showVerifiedAvatar
              ? 'verified-avatar-active'
              : isCapturing
                ? 'active-capturing'
                : isIdentifying
                  ? 'identifying'
                  : pausedState
                    ? 'paused'
                    : 'waiting'
              }`}
          >
            <div className="scanner-halo-ring outer-halo" />
            <div className="scanner-halo-ring inner-halo" />

            <div className={`scanner-core-circle ${showVerifiedAvatar ? 'has-avatar' : ''}`}>
              {showVerifiedAvatar ? (
                <div className="scanner-avatar-display">
                  {lastPunch.profilePicture ? (
                    <img
                      src={lastPunch.profilePicture}
                      alt={lastPunch.name}
                      className="scanner-center-avatar-img"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                        const fallback = e.currentTarget.parentElement?.querySelector('.scanner-center-avatar-initials');
                        if (fallback) fallback.style.display = 'flex';
                      }}
                    />
                  ) : (
                    <div className="scanner-center-avatar-initials">
                      <span>{getInitials(lastPunch.name, 'VF')}</span>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <Fingerprint
                    className={`scanner-finger-icon ${isCapturing ? 'finger-scanning' : ''}`}
                    size={82}
                    strokeWidth={1.8}
                  />
                  {isCapturing && <div className="scanner-laser-bar" />}
                </>
              )}
            </div>
          </div>

          {/* Primary Directive Text */}
          <div className="verification-prompt-box">
            <span className="verification-badge-tag">
              <span className={`status-pulse-dot ${pausedState ? 'dot-paused' : 'dot-active'}`} />
              {pausedState
                ? 'SCANNER PAUSED'
                : state.device
                  ? `${state.device.model || 'MFS500'} READY`
                  : 'CHECKING BIOMETRIC SENSOR'}
            </span>

            <h2 className="verification-main-heading">
              {pausedState
                ? 'Scanner is paused'
                : isCapturing
                  ? 'Please place your fingerprint'
                  : isIdentifying
                    ? 'Verifying your identity…'
                    : state.phase === 'initializing'
                      ? 'Initializing scanner…'
                      : 'Please place your fingerprint'}
            </h2>

            <p className="verification-sub-instruction">
              {pausedState
                ? 'Click "Resume" to enable automatic member attendance.'
                : isCapturing && state.message
                  ? state.message
                  : isCapturing
                    ? 'Touch and hold your registered finger firmly on the sensor.'
                    : isIdentifying
                      ? 'Matching record with studio database. Please keep steady.'
                      : state.message || (lastPunch ? `Checked ${lastPunch.action?.toLowerCase().includes('out') ? 'out' : 'in'} (${lastPunch.session})` : 'Place your enrolled finger on the sensor to mark attendance.')}
            </p>
          </div>

          {/* Subtle Live Last Punch Notification Card */}
          {lastPunch && (
            <div className="verification-recent-indicator" role="status" aria-live="polite">
              {lastPunch.profilePicture ? (
                <img
                  src={lastPunch.profilePicture}
                  alt={lastPunch.name}
                  className="recent-punch-avatar-img"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    if (e.currentTarget.nextElementSibling) e.currentTarget.nextElementSibling.style.display = 'grid';
                  }}
                />
              ) : (
                <div className="recent-punch-avatar">
                  {getInitials(lastPunch.name, 'VF')}
                </div>
              )}
              <div className="recent-punch-details">
                <div className="recent-punch-line1">
                  <b>{lastPunch.name}</b>
                  {lastPunch.personType && lastPunch.personType !== 'member' && (
                    <span className={`attendee-role-badge ${lastPunch.personType === 'trainer' ? 'role-badge-trainer' : 'role-badge-staff'}`}>
                      {lastPunch.personType === 'trainer' ? 'TRAINER' : 'STAFF'}
                    </span>
                  )}
                  <span className={`kiosk-punch-pill ${lastPunch.action.toLowerCase().includes('in') ? 'checkin' : 'checkout'}`}>
                    {lastPunch.action.toLowerCase().includes('in') ? <ArrowDownRight size={12} /> : <ArrowUpRight size={12} />}
                    {lastPunch.action.toUpperCase()}
                  </span>
                </div>
                <div className="recent-punch-line2">
                  <span>{lastPunch.time}</span>
                  <span>•</span>
                  <span>{lastPunch.session}</span>
                </div>
              </div>
              <div className="recent-punch-status">
                <CheckCircle2 size={16} color="var(--color-primary)" />
                <span>Verified</span>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Footer Minimal Status Indicator */}
      <footer className="verification-footer">
        <div className="footer-left-status">
          <ShieldCheck size={14} color="var(--color-primary)" />
          <span>Biometric Protection Active</span>
          <span className="footer-sep">•</span>
          <span>Single check-in per session • Automatic check-out calculation</span>
        </div>
        <div className="footer-right-studio">
          <span>Vino Fitness Studio</span>
        </div>
      </footer>
    </div>
  );
}
