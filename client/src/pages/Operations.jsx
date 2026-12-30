import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api } from '../services';
import { CalendarDays, Loader2, Plus, RefreshCw, Download, Fingerprint, SlidersHorizontal, RotateCcw, Search, X, CheckCircle2, AlertCircle, CreditCard, LogOut, Clock, Clock3, Target, Flame, UserRound, Edit3, AlertTriangle, ChevronDown, Award, Dumbbell, MapPin, Phone, Mail, ShieldCheck, Sparkles, HeartPulse, User, Calendar, Bell, ChevronRight, Check, ArrowRight } from 'lucide-react';
import PaymentReceipt from '../components/PaymentReceipt';
import MemberProfileModal from '../components/MemberProfileModal';
import MemberFingerprintModal from '../components/MemberFingerprintModal';
import MemberPlanModal from '../components/MemberPlanModal';
import AvatarLightbox from '../components/AvatarLightbox';
import { TableSkeleton } from '../components/Skeleton';
// AttendanceKiosk biometric scanner delegated to standalone Kiosk (/kiosk)
import AttendancePopup from '../components/AttendancePopup';
import { parseBiometricFeedback } from '../utils/biometricErrors';
import { createMorFinAuth } from '../services/morfinAuth.mjs';
import { getInitials } from '../utils/avatar';

const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const field = (name, label, type = 'text', options) => ({ name, label, type, options });
const member = field('memberId', 'Member', 'members');
const trainer = field('trainerId', 'Trainer', 'trainers');
const plan = field('planId', 'Membership plan', 'plans');
const slot = field('slotId', 'Daily gym time', 'slots');
const day = field('dayOfWeek', 'Day', 'select', days);
const times = [field('startTime', 'Start time', 'time'), field('endTime', 'End time', 'time')];
const person = [field('fullName', 'Full name'), field('mobileNumber', 'Mobile number', 'tel')];
const profileFields = [...person, field('address', 'Address'), field('emergencyContactName', 'Emergency contact'), field('emergencyContactPhone', 'Emergency phone', 'tel'), field('height', 'Height (cm)', 'number'), field('weight', 'Weight (kg)', 'number')];
const modules = {
  members: { url: '/members', key: 'members', columns: ['fullName', 'memberId', 'mobileNumber', 'registrationStatus', 'membershipStatus'], edit: profileFields },
  trainers: {
    url: '/trainers', key: 'trainers', columns: ['fullName', 'gender', 'specialization', 'experience', 'convenientTimings', 'status'],
    create: [...person, field('gender', 'Gender', 'select', ['male', 'female', 'other']), field('email', 'Email', 'email'), field('password', 'Initial password (8–72 characters)', 'password'), field('specialization', 'Specialization'), field('experience', 'Experience in years', 'number'), field('workingDays', 'Working days', 'days'), field('convenientTimings', 'Convenient timings', 'checks', ['morning', 'afternoon', 'evening'])],
    edit: [...person, field('gender', 'Gender', 'select', ['male', 'female', 'other']), field('specialization', 'Specialization'), field('experience', 'Experience in years', 'number'), field('workingDays', 'Working days', 'days'), field('convenientTimings', 'Convenient timings', 'checks', ['morning', 'afternoon', 'evening'])]
  },
  plans: {
    url: '/membership-plans', columns: ['name', 'duration', 'price', 'status'],
    create: [field('name', 'Plan name'), field('description', 'Description'), field('duration', 'Duration in months', 'number'), field('price', 'Price (INR)', 'number'), field('facilities', 'Included services (comma separated)', 'list')],
    edit: [field('name', 'Plan name'), field('description', 'Description'), field('duration', 'Duration in months', 'number'), field('price', 'Price (INR)', 'number'), field('facilities', 'Included services (comma separated)', 'list'), field('status', 'Status', 'select', ['active', 'inactive'])]
  },
  memberships: { url: '/memberships', columns: ['member', 'membershipPlan', 'startDate', 'endDate', 'pendingAmount', 'status', 'paymentStatus'], create: [member, plan, slot, { ...field('startDate', 'Service start date', 'date'), optional: true }, { ...field('discountAmount', 'Fee reduction / Discount (INR)', 'number'), optional: true }, { ...field('discountReason', 'Discount reason / note'), optional: true }] },
  membership: { url: '/memberships', columns: ['membershipPlan', 'startDate', 'endDate', 'pendingAmount', 'status', 'paymentStatus'], create: [plan, slot, field('trainerId', 'Trainer (leave blank for none)', 'trainers', true), { ...field('startDate', 'Service start date', 'date'), optional: true }] },
  attendance: { url: '/attendance', columns: ['member', 'sessionName', 'checkInTime', 'checkOutTime', 'duration', 'attendanceStatus', 'deviceId'] },
  payments: { url: '/payments', columns: ['member', 'transactionId', 'amount', 'paymentMethod', 'paymentStatus', 'whatsappStatus', 'paymentDate'] },
  allocations: { url: '/trainer-allocations', columns: ['member', 'trainer', 'startDate', 'endDate', 'status'], create: [member, trainer, field('notes', 'Notes', 'optional')] },
  slotAllocations: { url: '/time-slots/allocations', columns: ['member', 'timeSlot', 'startDate', 'endDate', 'status'] },
  slots: {
    url: '/time-slots', columns: ['name', 'startTime', 'endTime', 'currentCapacity', 'maxCapacity', 'status'],
    create: [field('name', 'Slot name'), ...times, field('maxCapacity', 'Maximum members', 'number')],
    edit: [field('name', 'Slot name'), ...times, field('maxCapacity', 'Maximum members', 'number'), field('status', 'Status', 'select', ['active', 'inactive'])]
  },
  hours: {
    url: '/gym-timings', columns: ['dayOfWeek', 'isOpen', 'openTime', 'closeTime'],
    create: [day, field('isOpen', 'Open this day', 'checkbox'), field('openTime', 'Opening time', 'time'), field('closeTime', 'Closing time', 'time'), field('sessions', 'Open sessions', 'sessions')],
    edit: [day, field('isOpen', 'Open this day', 'checkbox'), field('openTime', 'Opening time', 'time'), field('closeTime', 'Closing time', 'time'), field('sessions', 'Open sessions', 'sessions')]
  },
  availability: {
    url: '/trainer-availabilities', columns: ['trainer', 'dayOfWeek', 'startTime', 'endTime', 'breakStartTime', 'breakEndTime', 'maxClients', 'isActive'],
    create: [trainer, day, ...times, field('maxClients', 'Maximum clients', 'number'), { ...field('breakStartTime', 'Break start', 'time'), optional: true }, { ...field('breakEndTime', 'Break end', 'time'), optional: true }],
    edit: [day, ...times, field('maxClients', 'Maximum clients', 'number'), { ...field('breakStartTime', 'Break start', 'time'), optional: true }, { ...field('breakEndTime', 'Break end', 'time'), optional: true }, field('isActive', 'Available', 'checkbox')]
  },
  notifications: { url: '/notifications', columns: ['title', 'member', 'message', 'isRead', 'createdAt'] },
  settings: { url: '/settings', key: 'settings', columns: ['key', 'value', 'category', 'description'] },
  users: { url: '/users', key: 'users', columns: ['email', 'role', 'isActive', 'lastLogin'], create: [field('email', 'Email', 'email'), field('password', 'Initial password (12?72 characters)', 'password'), field('role', 'Role', 'select', ['admin', 'reception'])] },
  audit: { url: '/audit-logs', key: 'logs', columns: ['user', 'action', 'entityType', 'changes', 'ipAddress', 'timestamp'] },
  coach: { url: '/trainer-allocations', columns: ['trainer', 'startDate', 'status'] },
  schedule: { url: '/time-slots', columns: ['timeSlot', 'startDate', 'endDate', 'status'] },
  profile: { url: '/members/profile', columns: ['fullName', 'memberId', 'mobileNumber', 'height', 'weight', 'fitnessGoal'], edit: profileFields },
};
const reportTypes = ['registrations', 'memberships', 'attendance', 'revenue', 'pending-dues', 'expiring-memberships', 'trainer-allocations', 'trainer-performance', 'slot-utilization'];
const reportLabels = {
  registrations: 'Member registrations', memberships: 'Memberships', attendance: 'Attendance', revenue: 'Revenue and payments',
  'pending-dues': 'Pending dues', 'expiring-memberships': 'Expiring memberships', 'trainer-allocations': 'Trainer assignments',
  'trainer-performance': 'Trainer performance', 'slot-utilization': 'Time-slot utilization',
};
const reportColumns = {
  registrations: ['memberId', 'fullName', 'mobileNumber', 'fitnessGoal', 'registrationStatus', 'createdAt'],
  memberships: ['member', 'membershipPlan', 'startDate', 'endDate', 'totalAmount', 'paymentStatus', 'status'],
  attendance: ['member', 'attendanceDate', 'sessionName', 'checkInTime', 'checkOutTime', 'duration', 'attendanceStatus'],
  revenue: ['member', 'transactionId', 'amount', 'paymentMethod', 'paymentDate'],
  'pending-dues': ['member', 'membershipPlan', 'pendingAmount', 'paymentStatus', 'endDate'],
  'expiring-memberships': ['member', 'membershipPlan', 'endDate', 'paymentStatus', 'status'],
  'trainer-allocations': ['member', 'trainer', 'startDate', 'endDate', 'status'],
  'trainer-performance': ['trainerName', 'specialization', 'experience', 'activeClients', 'totalClients', 'status'],
  'slot-utilization': ['name', 'startTime', 'endTime', 'currentAllocations', 'maxCapacity', 'utilizationPercentage'],
};
const trainerSectionTitles = {
  fullName: ['Personal details', 'Basic identity and contact information'],
  email: ['Account access', 'Login credentials for the trainer portal'],
  specialization: ['Professional details', 'Coaching expertise and experience'],
  workingDays: ['Schedule preferences', 'Select all suitable working days and time periods'],
};
const sectionHelp = {
  members: ['Member profiles', 'Find contact, health and account details for every registered member.', ['Register member', 'Open profile', 'Update details']],
  trainers: ['Trainer profiles', 'Manage trainer details and whether each trainer is available for work.', ['Add trainer', 'Update profile', 'Manage leave']],
  plans: ['Membership plans', 'Define the plans members can buy, including duration, price and facilities.', ['Create plan', 'Set price', 'Activate or deactivate']],
  memberships: ['Member memberships', 'See which plan each member owns, its dates, payment balance and current status.', ['Choose member', 'Assign plan', 'Renew or change']],
  membership: ['My membership', 'View your plan dates, payment balance and current membership status.', ['Review plan', 'Pay balance', 'View status']],
  attendance: ['Attendance & Gym Hours', 'Session-based attendance (Morning 5AM-11:59AM, Afternoon 12PM-3:59PM, Evening 4PM-10PM) with flexible entry, multi-punch check-out tracking, and total daily gym hours.', ['Select member', 'Check in', 'Check out']],
  payments: ['Payments and receipts', 'Review money received, payment status and printable receipts.', ['Find payment', 'Check status', 'Open receipt']],
  allocations: ['Member trainer assignments', 'Connect each member with the trainer responsible for them.', ['Select member', 'Assign trainer', 'Reassign when needed']],
  slotAllocations: ['Member slot assignments', 'See or change the weekly gym time reserved for each member.', ['Select member', 'Choose time slot', 'Change assignment']],
  slots: ['Daily time slots', 'Create each gym time window once. A member assigned to it may attend during that same time on every open day.', ['Create time window', 'Set capacity', 'Allocate member']],
  hours: ['Gym opening hours', 'Set when the gym opens and closes on each weekday.', ['Choose weekday', 'Set hours', 'Save sessions']],
  availability: ['Trainer availability', 'Set the days and times when each trainer can accept members.', ['Choose trainer', 'Set working time', 'Add break']],
  notifications: ['Notifications', 'Read operational messages and send reminders to members when permitted.', ['Review message', 'Take action', 'Mark as read']],
  settings: ['System settings', 'Control supported gym rules and application options.', ['Find setting', 'Edit value', 'Save']],
  users: ['Staff accounts', 'Create and manage login access for administrators and reception staff.', ['Create account', 'Choose role', 'Activate or deactivate']],
  audit: ['Audit trail', 'Review important changes and the staff account that performed each action.', ['Find action', 'Review user', 'Check time']],
  reports: ['Reports', 'Review gym activity, revenue, memberships and utilization for a selected period.', ['Choose report', 'Set dates', 'Export']],
  profile: ['My profile', 'Review and update your personal and health details.', ['Review details', 'Edit', 'Save']],
  coach: ['My trainer', 'View your currently assigned trainer.', ['View trainer', 'Check status']],
  schedule: ['My weekly slot', 'View the gym time currently reserved for you.', ['Check weekday', 'Check time']],
};
const customLabels = {
  sessionName: 'Session',
  checkInTime: 'Check-in Time',
  checkOutTime: 'Check-out Time',
  attendanceStatus: 'Studio Status',
  deviceId: 'Terminal / Scanner',
  duration: 'Gym Time',
  fitnessGoal: 'Purpose / Goal',
  dailyGymTime: 'Daily Gym Time',
  requestStatus: 'Approval Status',
  breakStartTime: 'Break Start',
  breakEndTime: 'Break End',
  maxClients: 'Capacity',
};
const label = (value, currentSection) => {
  if (currentSection === 'attendance' && value === 'member') return 'Attendee';
  if (currentSection === 'trainers' && value === 'fullName') return 'Trainer';
  if (currentSection === 'members' && value === 'fullName') return 'Member';
  if (currentSection === 'plans' && value === 'duration') return 'Duration';
  return customLabels[value] || value.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').replace(/^./, s => s.toUpperCase());
};
const friendlyError = message => message === 'Check-in is outside the active allocated time slot'
  ? 'Check-in blocked. This member can enter only during their assigned gym time. Open Member slot assignments to review or change it.'
  : message;
const displayClock = value => {
  if (!value) return '';
  const match = String(value).match(/^(\d{1,2}):(\d{2})/);
  if (!match) return String(value);
  const hour = parseInt(match[1], 10);
  const m = match[2];
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 || 12;
  return `${String(hour12).padStart(2, '0')}:${m} ${ampm}`;
};
const choiceText = (option, type) => {
  if (type === 'slots') {
    const isFull = option.maxCapacity > 0 && option.currentCapacity >= option.maxCapacity;
    return `${option.name} · ${displayClock(option.startTime)} – ${displayClock(option.endTime)}${isFull ? ' (Full)' : ''}`;
  }
  if (type === 'plans') return `${option.name} · ₹${Number(option.price || 0).toLocaleString('en-IN')}${option.duration ? ` (${option.duration}m)` : ''}`;
  return `${option.fullName || option.name || option.member?.fullName || option._id}${option.membershipPlan?.name ? ` · ${option.membershipPlan.name}` : ''}${option.pendingAmount != null ? ` · INR ${option.pendingAmount} due` : ''}`;
};
const valueText = (value, key = '', currentSection = '') => {
  if (value == null || value === '') return '—';
  if (Array.isArray(value)) return value.map(v => valueText(v, key, currentSection)).join(', ');
  if (typeof value === 'object') return value.fullName || value.name || value.email || value.memberId || '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if ((key === 'price' || /amount|revenue|totalValue/i.test(key)) && Number.isFinite(Number(value))) return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value));
  if (key === 'duration' && Number.isFinite(Number(value))) {
    if (currentSection === 'plans') {
      const months = Math.round(Number(value));
      if (months === 1) return '1 Month';
      if (months === 12) return '12 Months (1 Year)';
      return `${months} Months`;
    }
    const mins = Math.max(0, Math.round(Number(value)));
    if (mins === 0) return '0m';
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    if (hrs === 0) return `${rem}m`;
    if (rem === 0) return `${hrs}h`;
    return `${hrs}h ${rem}m`;
  }
  if (['startTime', 'endTime'].includes(key) && /^\d{1,2}:\d{2}/.test(String(value))) return displayClock(value);
  if (/Percentage$/i.test(key) && Number.isFinite(Number(value))) return `${value}%`;
  if (['dateOfBirth', 'startDate', 'endDate', 'attendanceDate', 'createdAt', 'paymentDate'].includes(key) && /^\d{4}-\d{2}-\d{2}T/.test(String(value))) return new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  if (/Date$|Time$|At$|timestamp/.test(key) && /^\d{4}-\d{2}-\d{2}T/.test(String(value))) return new Date(value).toLocaleString();
  return String(value);
};
const summaryItems = summary => Object.entries(summary || {}).flatMap(([key, value]) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value).map(([child, count]) => ({ key: `${key}-${child}`, label: child, value: count }))
    : [{ key, label: key, value }]
).filter(item => item.value !== undefined).slice(0, 8);
const unpack = (data, key) => Array.isArray(data) ? data : key && Array.isArray(data?.[key]) ? data[key] : data?._id ? [data] : [];
const csvCell = value => '"' + String(value ?? '').replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"', '""') + '"';
const filterableSections = ['members', 'trainers', 'memberships', 'membership', 'attendance', 'payments', 'slots', 'slotAllocations', 'allocations', 'users'];

function MemberAvatarCell({ picture, name, pType = 'member', className = '', onPreview }) {
  const [imgError, setImgError] = useState(false);
  const [dpOpen, setDpOpen] = useState(false);
  const prevPicRef = useRef(picture);

  if (prevPicRef.current !== picture) {
    prevPicRef.current = picture;
    setImgError(false);
  }

  const fallback = pType === 'trainer' ? 'TR' : pType === 'reception' ? 'ST' : 'M';
  const initials = getInitials(name, fallback);
  const roleClass = pType === 'trainer' ? 'trainer-avatar' : pType === 'reception' ? 'staff-avatar' : '';

  if (picture && !imgError) {
    return (
      <>
        <img
          src={picture}
          alt={name || 'Profile'}
          className={`attendance-avatar-img-sm dp-clickable-avatar ${className}`.trim()}
          title="Click to view full photo"
          onClick={(e) => {
            e.stopPropagation();
            if (onPreview) onPreview({ src: picture, title: name });
            else setDpOpen(true);
          }}
          onError={() => setImgError(true)}
        />
        {!onPreview && (
          <AvatarLightbox
            src={dpOpen ? picture : null}
            title={name || 'Profile Photo'}
            onClose={() => setDpOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <span className={`attendance-avatar ${roleClass} ${className}`.trim()}>
      {initials}
    </span>
  );
}

export default function Operations({ section, user, query = '' }) {
  const nav = useNavigate();
  const isAdmin = user.role === 'admin';
  const staff = ['admin', 'reception'].includes(user.role);
  const definition = modules[section];
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [action, setAction] = useState(null);
  const [values, setValues] = useState({});
  const [choices, setChoices] = useState({});
  const [busy, setBusy] = useState(false);
  const [optionsLoading, setOptionsLoading] = useState(false);
  const [report, setReport] = useState('registrations');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [summary, setSummary] = useState(null);
  const [receipt, setReceipt] = useState(null);
  const [details, setDetails] = useState(null);
  const [memberSlot, setMemberSlot] = useState(undefined);
  const [slotLoading, setSlotLoading] = useState(false);
  const [attendanceTab, setAttendanceTab] = useState('all');
  const [attendancePopup, setAttendancePopup] = useState(null);
  const [fingerprintMember, setFingerprintMember] = useState(null);
  const [planMember, setPlanMember] = useState(null);
  const [scheduleRequests, setScheduleRequests] = useState([]);

  // Dedicated member search & fingerprint identification state
  const [memberSearch, setMemberSearch] = useState(query || '');
  const [isScanningFingerprint, setIsScanningFingerprint] = useState(false);
  const [fingerprintScanMessage, setFingerprintScanMessage] = useState(null);
  const tableScrollRef = useRef(null);

  useEffect(() => {
    if (user?.role === 'admin' && tableScrollRef.current) {
      tableScrollRef.current.scrollLeft = 0;
    }
  }, [section, page, rows, user?.role]);

  useEffect(() => {
    setPage(1);
    if (query !== memberSearch) {
      setMemberSearch(query || '');
    }
  }, [query]);

  const handleSearchChange = (val) => {
    setMemberSearch(val);
    setPage(1);
    if (!val) {
      setFingerprintScanMessage(null);
    }
  };

  const handleFingerprintSearch = async () => {
    setIsScanningFingerprint(true);
    setFingerprintScanMessage({ type: 'info', text: 'Connecting scanner... Please place member’s finger firmly on the sensor.' });
    setError('');

    try {
      // 1. Fetch candidate gallery templates
      const res = await api.get('/attendance/biometric/candidates');
      const candidates = res.data?.data || [];

      if (!candidates.length) {
        setFingerprintScanMessage({
          type: 'warning',
          text: 'No members have enrolled fingerprints in the system yet.',
        });
        setIsScanningFingerprint(false);
        return;
      }

      // 2. Connect to scanner and capture probe
      const scanner = createMorFinAuth({
        baseUrl: import.meta.env.VITE_MANTRA_SERVICE_URL || 'https://localhost:8030/morfinauth',
      });

      const capture = await scanner.capture();
      if (!capture?.templateBase64) {
        throw new Error('No fingerprint template captured. Please reposition finger and try again.');
      }

      setFingerprintScanMessage({ type: 'info', text: 'Comparing fingerprint against member records...' });

      // 3. Fast client-side biometric matching
      let matchedCandidate = null;
      for (const candidate of candidates) {
        try {
          const check = await scanner.verify({
            probeTemplate: capture.templateBase64,
            galleryTemplate: candidate.galleryTemplate,
            templateFormat: 'FMR_V2005',
          });
          if (check && check.matched) {
            matchedCandidate = candidate;
            break;
          }
        } catch {
          // ignore single verification error
        }
      }

      if (matchedCandidate) {
        const queryTerm = matchedCandidate.memberCode || matchedCandidate.fullName;
        setMemberSearch(queryTerm);
        setPage(1);
        setFingerprintScanMessage({
          type: 'success',
          text: `✓ Fingerprint Matched: ${matchedCandidate.fullName} (${matchedCandidate.memberCode || 'Enrolled Member'})`,
        });
      } else {
        setFingerprintScanMessage({
          type: 'error',
          text: 'Fingerprint not recognized. No enrolled member matched this scan.',
        });
      }
    } catch (err) {
      const errMsg = err.response?.data?.error || err.message || 'Fingerprint search failed';
      setFingerprintScanMessage({
        type: 'error',
        text: errMsg.includes('Failed to fetch') || errMsg.includes('Cannot reach')
          ? 'Mantra biometric service is offline. Ensure MorFinAuth is running on https://localhost:8030.'
          : errMsg,
      });
    } finally {
      setIsScanningFingerprint(false);
    }
  };

  const initialFilters = {
    status: 'all',
    membershipStatus: 'all',
    paymentStatus: 'all',
    paymentMethod: 'all',
    session: 'all',
    attendanceStatus: 'all',
    gender: 'all',
    specialization: 'all',
    plan: 'all',
    role: 'all',
    biometricStatus: 'all',
  };
  const [filters, setFilters] = useState(initialFilters);
  const [columnFilters, setColumnFilters] = useState({});
  const [datePreset, setDatePreset] = useState('');

  const handleFilterChange = (key, val) => {
    setFilters(prev => ({ ...prev, [key]: val }));
    setPage(1);
  };

  const handleColumnFilterChange = (key, val) => {
    setColumnFilters(prev => {
      const next = { ...prev };
      if (!val || val === 'all') delete next[key];
      else next[key] = val;
      return next;
    });
    setPage(1);
  };

  const applyDatePreset = (preset) => {
    setDatePreset(preset);
    const today = new Date();
    const formatDate = d => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${year}-${month}-${day}`;
    };

    if (preset === 'today') {
      const d = formatDate(today);
      setStartDate(d);
      setEndDate(d);
    } else if (preset === 'yesterday') {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      const d = formatDate(y);
      setStartDate(d);
      setEndDate(d);
    } else if (preset === '7days') {
      const s = new Date(today);
      s.setDate(s.getDate() - 7);
      setStartDate(formatDate(s));
      setEndDate(formatDate(today));
    } else if (preset === 'month') {
      const s = new Date(today.getFullYear(), today.getMonth(), 1);
      setStartDate(formatDate(s));
      setEndDate(formatDate(today));
    } else if (preset === 'clear') {
      setStartDate('');
      setEndDate('');
    }
    setPage(1);
  };

  const activeFilterCount = Object.values(filters).filter(v => v !== 'all').length + Object.keys(columnFilters).length + (startDate || endDate ? 1 : 0);
  const resetAllFilters = () => {
    setFilters(initialFilters);
    setColumnFilters({});
    setStartDate('');
    setEndDate('');
    setDatePreset('');
    setPage(1);
  };

  useEffect(() => {
    setPage(1);
    setRows([]);
    setPagination(null);
    setAction(null);
    setReceipt(null);
    setDetails(null);
    setPlanMember(null);
    setFilters(initialFilters);
    setColumnFilters({});
    setStartDate('');
    setEndDate('');
    setDatePreset('');
  }, [section]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true); setError('');
      try {
        let url = definition?.url;
        if (section === 'audit' && !isAdmin) {
          setRows([]);
          setError('Audit logs are restricted to administrators only.');
          setLoading(false);
          return;
        }
        if (section === 'reports') url = `/reports/${report}`;
        if (user.role === 'trainer' && section === 'members') url = `/trainer-allocations/trainer/${user.profile?._id}`;
        if (user.role === 'trainer' && section === 'availability') url = `/trainer-availabilities/trainer/${user.profile?._id}`;
        if (user.role === 'trainer' && section === 'attendance') url = `/attendance/trainer/${user.profile?._id}`;
        if (user.role === 'member' && section === 'membership') url = `/memberships/history/${user.profile?._id}`;
        if (user.role === 'member' && ['payments', 'attendance'].includes(section)) url = `/${section}/member/${user.profile?._id}`;
        if (section === 'coach') url = `/trainer-allocations/member/${user.profile?._id}`;
        if (section === 'schedule') url = `/time-slots/member/${user.profile?._id}`;
        if (!url) { setRows([]); return; }
        const params = {
          page,
          limit: 25,
          search: (section === 'members' ? (memberSearch || query) : query) || undefined,
          biometricStatus: filters.biometricStatus !== 'all' ? filters.biometricStatus : undefined,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          status: filters.status !== 'all' ? filters.status : undefined,
          membershipStatus: filters.membershipStatus !== 'all' ? filters.membershipStatus : undefined,
          paymentStatus: filters.paymentStatus !== 'all' ? filters.paymentStatus : undefined,
          paymentMethod: filters.paymentMethod !== 'all' ? filters.paymentMethod : undefined,
          sessionName: filters.session !== 'all' ? filters.session : undefined,
          attendanceStatus: filters.attendanceStatus !== 'all' ? filters.attendanceStatus : undefined,
          gender: filters.gender !== 'all' ? filters.gender : undefined,
          specialization: filters.specialization !== 'all' ? filters.specialization : undefined,
          role: filters.role !== 'all' ? filters.role : undefined,
        };
        const response = await api.get(url, { params });
        if (!active) return;
        const data = response.data.data;
        let list = unpack(data, definition?.key);
        if (section === 'reports') {
          list = Array.isArray(data) ? data : Object.values(data).find(Array.isArray) || [];
          setSummary(data.summary || null);
        }
        if (section === 'settings' && list.length === 0 && active && isAdmin) {
          try {
            await api.post('/settings/initialize');
            const retryRes = await api.get('/settings');
            list = unpack(retryRes.data?.data, 'settings');
          } catch {
            // ignore fallback
          }
        }
        if (section === 'users') {
          list = list.filter((u) => String(u.role || '').toLowerCase() !== 'member');
        }
        setRows(list); setPagination(data?.pagination || null);
        if (section === 'availability') {
          try {
            const reqRes = await api.get('/trainer-availabilities/requests', { params: { status: 'pending' } });
            if (active) setScheduleRequests(reqRes.data?.data || []);
          } catch {
            if (active) setScheduleRequests([]);
          }
        } else {
          if (active) setScheduleRequests([]);
        }
      } catch (err) {
        if (active) {
          if (user.role === 'member' && section === 'coach' && err.response?.status === 404) {
            setRows([]);
            setError('');
          } else {
            setError(err.response?.data?.error || 'Could not load records');
          }
        }
      }
      finally { if (active) setLoading(false); }
    };
    load(); return () => { active = false; };
  }, [section, user, query, memberSearch, ['members', 'trainers', 'users', 'notifications', 'audit'].includes(section) ? page : 1, revision, report, startDate, endDate, filters]);

  const begin = async (title, method, url, fields = [], row = {}, defaults = {}) => {
    setError(''); setNotice(''); setOptionsLoading(true);
    setMemberSlot(undefined); setSlotLoading(false);
    const initial = { ...row, ...defaults };
    for (const f of fields) {
      if (f.type === 'list' && Array.isArray(initial[f.name])) initial[f.name] = initial[f.name].join(', ');
      if (f.type === 'checkbox' && initial[f.name] === undefined) initial[f.name] = false;
      if (f.type === 'checks' && !Array.isArray(initial[f.name])) initial[f.name] = [];
    }
    setValues(initial);
    setAction({ title, method, url, fields, key: crypto.randomUUID() });
    const needed = [...new Set(fields.map(f => f.type).filter(type => ['members', 'trainers', 'plans', 'slots', 'memberships'].includes(type)))];
    if (!needed.length) {
      setOptionsLoading(false);
      return;
    }
    try {
      const entries = await Promise.all(needed.map(async type => {
        const response = await api.get({ members: '/members', trainers: user?.role === 'member' ? '/registration/trainers' : '/trainers', plans: '/membership-plans', slots: '/time-slots', memberships: '/memberships' }[type], { params: { limit: 100, dayOfWeek: type === 'slots' ? 'monday' : undefined } });
        let items = unpack(response.data.data, type);
        if (type === 'slots') {
          const seen = new Set();
          items = items.filter(item => {
            const key = `${item.name}|${item.startTime}|${item.endTime}`;
            if (seen.has(key)) return false;
            seen.add(key); return true;
          });
        }
        return [type, items];
      }));
      setChoices(Object.fromEntries(entries));
    } catch (err) { setError(err.response?.data?.error || 'Unable to load form options'); } finally { setOptionsLoading(false); }
  };
  const changeField = async (formField, value) => {
    setValues(current => ({ ...current, [formField.name]: value }));
    if (formField.name !== 'memberId' || !action?.url?.startsWith('/attendance/manual-')) return;
    if (!value) { setMemberSlot(undefined); return; }
    setSlotLoading(true); setMemberSlot(undefined);
    try {
      const response = await api.get(`/time-slots/member/${value}`);
      setMemberSlot(response.data.data?.[0] || null);
    } catch {
      setMemberSlot(null);
    } finally { setSlotLoading(false); }
  };
  const handleApproveScheduleRequest = async (requestId) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api.post(`/trainer-availabilities/requests/${requestId}/approve`, { adminComment: 'Approved by Admin' });
      setNotice(res.data?.message || 'Schedule request approved and applied!');
      setRevision(v => v + 1);
    } catch (err) {
      setError(err.response?.data?.error || err.response?.data?.message || 'Failed to approve schedule request');
    } finally {
      setBusy(false);
    }
  };

  const handleRejectScheduleRequest = async (requestId) => {
    const reason = window.prompt('Enter reason for declining request (optional):');
    if (reason === null) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api.post(`/trainer-availabilities/requests/${requestId}/reject`, { adminComment: reason });
      setNotice(res.data?.message || 'Schedule request declined.');
      setRevision(v => v + 1);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to decline schedule request');
    } finally {
      setBusy(false);
    }
  };
  const submit = async event => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const body = {};
      for (const f of action.fields) {
        const v = values[f.name];
        body[f.name] = f.type === 'number' ? Number(v) : f.type === 'list' ? v.split(',').map(s => s.trim()).filter(Boolean) : f.type === 'checkbox' ? Boolean(v) : v;
      }
      if (action.url.includes('/request-change')) {
        if (values.availabilityId) body.availabilityId = values.availabilityId;
        if (values.dayOfWeek) body.dayOfWeek = values.dayOfWeek;
        if (values.trainerId) body.trainerId = values.trainerId;
        if (!body.trainerId && user.profile?._id) body.trainerId = user.profile._id;
      }
      if (action.url === '/attendance/manual-checkout') {
        if (values.attendanceId) body.attendanceId = values.attendanceId;
        if (values.memberId) body.memberId = values.memberId;
        if (values.trainerId) body.trainerId = values.trainerId;
        if (values.userId) body.userId = values.userId;
      }
      if (section === 'hours') body.sessions = (values.sessions || []).map(({ name, startTime, endTime }) => ({ name, startTime, endTime }));
      if (section === 'slots' && action.method === 'post') body.dayOfWeek = 'monday';
      for (const key of ['breakStartTime', 'breakEndTime']) if (body[key] === '') delete body[key];
      if (action.url.includes('/correct')) {
        if (body.checkInTime) body.checkInTime = new Date(body.checkInTime).toISOString();
        if (body.checkOutTime) body.checkOutTime = new Date(body.checkOutTime).toISOString();
        else body.checkOutTime = null;
      }
      if (action.url === '/payments') {
        if (values.memberId) body.memberId = values.memberId;
        if (values.membershipId) body.membershipId = values.membershipId;
        delete body.memberDisplay;
        delete body.membershipDisplay;
        body.paymentMethod = body.paymentMethod || 'cash';
        body.cashReceived = Boolean(values.cashReceived);
      }
      if (values.slotId) {
        const chosenSlot = (choices.slots || []).find(s => s._id === values.slotId);
        if (chosenSlot && chosenSlot.maxCapacity > 0 && chosenSlot.currentCapacity >= chosenSlot.maxCapacity) {
          setError('Selected time slot is full. Please choose another slot.');
          setBusy(false);
          return;
        }
      }
      const isManualAttendance = action.url?.startsWith('/attendance/manual-');
      const result = await api.request({ method: action.method, url: action.url, data: body, headers: { 'Idempotency-Key': action.key } });
      setAction(null); setNotice(result.data.message || 'Saved successfully.'); setRevision(v => v + 1);
      if (isManualAttendance) {
        const isCheckout = action.url.includes('checkout');
        const selectedMember = choices.members?.find(m => m._id === values.memberId) || result.data.data?.member;
        setAttendancePopup({
          id: Date.now(),
          type: 'success',
          title: 'Thank you! Attendance marked',
          subtitle: result.data.message || (isCheckout ? 'Member check-out recorded successfully.' : 'Member check-in recorded successfully.'),
          member: selectedMember ? {
            fullName: selectedMember.fullName,
            memberId: selectedMember.memberId,
            profilePicture: selectedMember.profilePicture,
            avatarInitials: selectedMember.avatarInitials,
          } : null,
          action: isCheckout ? 'Check out' : 'Check in',
        });
      }
    } catch (err) {
      const errMsg = friendlyError(err.response?.data?.error || 'Unable to save. Your changes have not been confirmed.');
      setError(errMsg);
      if (action?.url?.startsWith('/attendance/manual-')) {
        const feedback = parseBiometricFeedback({ message: errMsg, code: err.response?.data?.code });
        setAttendancePopup({
          id: Date.now(),
          type: feedback.type,
          title: feedback.title,
          subtitle: feedback.subtitle,
        });
      }
    }
    finally { setBusy(false); }
  };
  const openReceipt = async row => {
    setBusy(true); setError('');
    try {
      const response = await api.get(`/payments/${row._id}`);
      setReceipt(response.data.data);
    } catch (err) { setError(err.response?.data?.error || 'Unable to load the payment receipt'); }
    finally { setBusy(false); }
  };
  const openMemberProfile = async row => {
    const memberId = row.member?._id || row.member || row._id;
    setBusy(true); setError('');
    try {
      const response = await api.get(`/members/${memberId}`);
      setDetails(response.data.data);
    } catch (err) { setError(err.response?.data?.error || 'Unable to load the member profile'); }
    finally { setBusy(false); }
  };
  const exportRows = () => {
    const isAttendanceExport = section === 'attendance' || (section === 'reports' && reportType === 'attendance');
    const isPaymentsExport = section === 'payments' || (section === 'reports' && reportType === 'payments');
    let csv;
    if (isAttendanceExport) {
      const headers = [
        'S. No', 'Member ID', 'Attendee', 'Phone', 'Session',
        'In Date', 'In Time', 'In Time Stamp',
        'Out Date', 'Out Time', 'Out Time Stamp',
        'Gym Time', 'Studio Status', 'Terminal / Scanner',
      ];
      const fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
      const fmtTime = (iso) => iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }) : '—';
      const fmtStamp = (iso) => iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }) : '—';

      const dataLines = visible.map((row, idx) => {
        const pType = row.personType || (row.trainer ? 'trainer' : row.user ? 'reception' : 'member');
        let attendee, memberId, phone;
        if (pType === 'trainer' && row.trainer) {
          attendee = row.trainer.fullName || row.personName || 'Trainer';
          memberId = row.trainer.trainerId || row.personCode || '—';
          phone = row.trainer.mobileNumber || '—';
        } else if (pType === 'reception' && row.user) {
          attendee = row.user.name || row.user.email?.split('@')[0] || row.personName || 'Staff';
          memberId = row.personCode || 'STAFF';
          phone = row.user.email || '—';
        } else {
          attendee = row.member?.fullName || (typeof row.member === 'string' ? row.member : row.personName || 'Unknown member');
          memberId = row.member?.memberId || row.personCode || '—';
          phone = row.member?.mobileNumber || '—';
        }

        const cells = [
          idx + 1,
          memberId,
          attendee,
          phone,
          row.sessionName || '—',
          fmtDate(row.checkInTime),
          fmtTime(row.checkInTime),
          fmtStamp(row.checkInTime),
          fmtDate(row.checkOutTime),
          fmtTime(row.checkOutTime),
          fmtStamp(row.checkOutTime),
          valueText(row.duration, 'duration', 'attendance'),
          row.attendanceStatus || '—',
          row.deviceId || '—',
        ];
        return cells.map(csvCell).join(',');
      });
      csv = [headers.map(csvCell).join(','), ...dataLines].join('\r\n');
    } else if (isPaymentsExport) {
      const headers = [
        'S. No', 'Member', 'Contact No', 'Transaction Id',
        'Amount', 'Payment Method', 'Payment Status',
        'Whatsapp Status', 'Payment Date', 'Plan', 'Schedule',
      ];
      const fmtPayDate = (iso) => iso
        ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }).replace(/\s+/g, '-')
        : '—';
      const dataLines = visible.map((row, idx) => {
        const memberName = row.member?.fullName || (typeof row.member === 'string' ? row.member : '—');
        const contactNo = row.member?.mobileNumber || '—';
        const planLabel = row.membership?.packagePlans?.length
          ? row.membership.packagePlans.map((p) => p.name).join(' + ')
          : (row.membership?.membershipPlan?.name || '—');
        const slotObj = row.membership?.requestedSlot || row.allocatedSlot;
        const scheduleLabel = slotObj
          ? `${slotObj.name} (${slotObj.startTime} - ${slotObj.endTime})`
          : '—';
        const cells = [
          idx + 1,
          memberName,
          contactNo,
          row.transactionId || '—',
          valueText(row.amount, 'amount', 'payments'),
          row.paymentMethod || '—',
          row.paymentStatus || '—',
          valueText(row.whatsappStatus, 'whatsappStatus', 'payments'),
          fmtPayDate(row.paymentDate),
          planLabel,
          scheduleLabel,
        ];
        return cells.map(csvCell).join(',');
      });
      csv = [headers.map(csvCell).join(','), ...dataLines].join('\r\n');
    } else {
      const keys = columns;
      csv = [keys.map(key => csvCell(label(key, section))).join(','), ...visible.map(row => keys.map(key => csvCell(valueText(row[key], key, section))).join(','))].join('\r\n');
    }
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = section === 'reports' ? `vinofitness-reports-${reportType}.csv` : `vinofitness-${section}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  let visible = rows.filter(row => JSON.stringify(row).toLowerCase().includes(query.toLowerCase()));
  if (section === 'attendance' && attendanceTab === 'active') {
    visible = visible.filter(row => Boolean(row.sessionOpen || (!row.checkOutTime && row.attendanceStatus === 'present')));
  }
  if (filters.status !== 'all') {
    visible = visible.filter(row => (row.registrationStatus || row.status) === filters.status);
  }
  if (filters.membershipStatus !== 'all') {
    visible = visible.filter(row => (row.membershipStatus || row.status) === filters.membershipStatus);
  }
  if (filters.paymentStatus !== 'all') {
    visible = visible.filter(row => row.paymentStatus === filters.paymentStatus);
  }
  if (filters.paymentMethod !== 'all') {
    visible = visible.filter(row => row.paymentMethod === filters.paymentMethod);
  }
  if (filters.session !== 'all') {
    visible = visible.filter(row => (row.sessionName || '').toLowerCase() === filters.session.toLowerCase());
  }
  if (filters.attendanceStatus !== 'all') {
    visible = visible.filter(row => (row.attendanceStatus || '').toLowerCase() === filters.attendanceStatus.toLowerCase());
  }
  if (filters.gender !== 'all') {
    visible = visible.filter(row => (row.gender || '').toLowerCase() === filters.gender.toLowerCase());
  }
  if (filters.specialization !== 'all') {
    visible = visible.filter(row => (row.specialization || '').toLowerCase().includes(filters.specialization.toLowerCase()));
  }
  if (filters.plan !== 'all') {
    visible = visible.filter(row => {
      const p = row.membershipPlan?.name || row.membershipPlan || row.name || '';
      return p.toLowerCase().includes(filters.plan.toLowerCase());
    });
  }
  if (filters.role !== 'all') {
    visible = visible.filter(row => (row.role || '').toLowerCase() === filters.role.toLowerCase());
  }
  const dateFilterCols = new Set(['startDate', 'endDate', 'paymentDate', 'checkInTime', 'checkOutTime', 'createdAt', 'dateOfBirth', 'attendanceDate']);
  const selectFilterCols = new Set(['status', 'paymentStatus', 'paymentMethod', 'registrationStatus', 'membershipStatus', 'attendanceStatus', 'gender', 'whatsappStatus', 'role']);
  const numericFilterCols = new Set(['experience', 'duration', 'maxCapacity', 'currentCapacity', 'maxClients', 'price', 'amount', 'height', 'weight']);
  for (const [colKey, colVal] of Object.entries(columnFilters)) {
    if (!colVal || colVal === 'all') continue;
    const needle = String(colVal).trim().toLowerCase();
    if (dateFilterCols.has(colKey)) {
      visible = visible.filter(row => {
        if (!row[colKey]) return false;
        const d = new Date(row[colKey]);
        return !Number.isNaN(d.getTime()) && d.toLocaleDateString('en-CA') === colVal;
      });
    } else if (numericFilterCols.has(colKey) && /^\d+(\.\d+)?$/.test(needle)) {
      const targetNum = Number(needle);
      visible = visible.filter(row => row[colKey] !== undefined && row[colKey] !== null && Number(row[colKey]) === targetNum);
    } else if (colKey === 'pendingAmount') {
      visible = visible.filter(row => {
        const due = Number(row.pendingAmount || 0);
        return colVal === 'due' ? due > 0 : due <= 0;
      });
    } else if (colKey === 'member') {
      visible = visible.filter(row => {
        const m = row.member;
        const hay = m && typeof m === 'object'
          ? `${m.fullName || ''} ${m.memberId || ''} ${m.mobileNumber || ''}`.toLowerCase()
          : valueText(m, colKey, section).toLowerCase();
        return hay.includes(needle);
      });
    } else if (colKey === 'membershipPlan') {
      visible = visible.filter(row => {
        const pkg = row.packagePlans?.length ? row.packagePlans.map(p => p.name).join(' ') : '';
        const hay = `${pkg} ${valueText(row[colKey], colKey, section)}`.toLowerCase();
        return hay.includes(needle);
      });
    } else if (selectFilterCols.has(colKey)) {
      visible = visible.filter(row => String(row[colKey] ?? '').toLowerCase() === needle);
    } else {
      visible = visible.filter(row => valueText(row[colKey], colKey, section).toLowerCase().includes(needle));
    }
  }
  const PAGE_SIZE = 25;
  const isServerPaginated = Boolean(pagination);
  const totalRecords = isServerPaginated ? (pagination.total ?? visible.length) : visible.length;
  const totalPages = isServerPaginated ? Math.max(1, pagination.pages || 1) : Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const displayedRows = isServerPaginated ? visible : visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  let columns = section === 'reports' ? reportColumns[report] || [] : definition?.columns || [];
  if (user.role === 'trainer') {
    if (section === 'members') columns = ['member', 'fitnessGoal', 'dailyGymTime', 'status'];
    if (section === 'attendance') columns = ['sessionName', 'checkInTime', 'checkOutTime', 'duration', 'attendanceStatus'];
    if (section === 'availability') columns = ['dayOfWeek', 'startTime', 'endTime', 'breakStartTime', 'breakEndTime', 'maxClients', 'requestStatus'];
    if (section === 'notifications') columns = ['title', 'message', 'isRead', 'createdAt'];
  }
  if (user.role === 'member') {
    if (section === 'attendance') columns = ['sessionName', 'checkInTime', 'checkOutTime', 'duration', 'attendanceStatus'];
    if (section === 'payments') columns = ['transactionId', 'amount', 'paymentMethod', 'paymentStatus', 'paymentDate'];
    if (section === 'notifications') columns = ['title', 'message', 'isRead', 'createdAt'];
    if (section === 'coach') columns = ['trainer', 'startDate', 'status'];
    if (section === 'schedule') columns = ['timeSlot', 'startDate', 'endDate', 'status'];
  }
  const showActions = section !== 'reports' && !(user.role === 'member' && ['attendance', 'coach', 'schedule'].includes(section)) && !(user.role === 'trainer' && section === 'attendance');
  const createAllowed = staff && (isAdmin || ['memberships', 'allocations'].includes(section));
  const rowActions = row => {
    const buttons = [];
    const add = (title, method, url, fields, defaults) => {
      let btnClass = 'outline-btn';
      let icon = null;
      if (/^edit/i.test(title)) {
        btnClass = 'outline-btn btn-edit';
        icon = <Edit3 size={13} />;
      } else if (/leave|freeze|suspend/i.test(title)) {
        btnClass = 'outline-btn btn-warning';
        icon = <AlertTriangle size={13} />;
      } else if (/deactivate|delete|cancel|remove|refund/i.test(title)) {
        btnClass = 'outline-btn btn-destructive';
        icon = <X size={13} />;
      }
      buttons.push(
        <button className={btnClass} disabled={busy} key={title} onClick={() => begin(title, method, url, fields, row, defaults)}>
          {icon} {title}
        </button>
      );
    };
    const canEdit = (isAdmin && section !== 'profile') ||
      (user.role === 'reception' && section === 'slots') ||
      (section === 'profile' && user.role === 'member');
    if (section === 'members') {
      if (user.role === 'trainer') {
        buttons.push(
          <button
            className="outline-btn btn-view-profile"
            disabled={busy}
            key="details"
            onClick={() => openMemberProfile(row)}
            title="View Member Profile & Health Notes"
          >
            <UserRound size={13} /> View Profile
          </button>
        );
      } else {
        buttons.push(
          <button
            className="outline-btn btn-view-profile"
            disabled={busy}
            key="details"
            onClick={() => openMemberProfile(row)}
            title="View Member Profile"
          >
            <UserRound size={13} /> Profile
          </button>
        );
        buttons.push(
          <button
            className="outline-btn btn-plan-details"
            disabled={busy}
            key="plan-details"
            onClick={() => setPlanMember(row)}
            title="View latest membership plan & validity dates"
          >
            <CreditCard size={13} /> Plan
          </button>
        );
      }
    }
    if (section === 'members' && staff) {
      buttons.push(
        <button
          className="outline-btn btn-fingerprint"
          disabled={busy}
          key="fingerprint"
          onClick={() => setFingerprintMember(row)}
          title={row.biometricEnrolled ? 'Edit or replace member fingerprint' : 'Add member fingerprint'}
        >
          <Fingerprint size={13} /> Fingerprint
        </button>
      );
    }
    if (definition?.edit && canEdit) add('Edit', 'put', section === 'profile' ? definition.url : `${definition.url}/${row._id}`, definition.edit);
    if (section === 'members' && isAdmin) {
      if (row.registrationStatus === 'suspended') {
        add('Reactivate', 'put', `/members/${row._id}`, [field('registrationStatus', 'Status', 'select', ['completed', 'pending'])], { registrationStatus: 'completed' });
      } else {
        add('Suspend', 'delete', `/members/${row._id}`, []);
      }
    }
    if (section === 'trainers' && isAdmin) {
      add(row.status === 'on_leave' ? 'Return from leave' : 'Place on leave', 'post', `/trainer-availabilities/${row.status === 'on_leave' ? 'reactivate' : 'leave'}/${row._id}`, row.status === 'on_leave' ? [] : [field('reason', 'Leave reason')]);
      add('Deactivate', 'delete', `/trainers/${row._id}`, []);
    }
    if (['memberships', 'membership'].includes(section)) {
      if (staff && row.pendingAmount > 0) {
        add(
          'Record payment',
          'post',
          '/payments',
          [
            field('memberDisplay', 'Member', 'readonly'),
            field('membershipDisplay', 'Membership / Balance', 'readonly'),
            field('paymentMethod', 'Payment method', 'select', ['cash', 'upi', 'card']),
            { ...field('discountAmount', 'Fee reduction / Discount (INR)', 'number'), optional: true },
            { ...field('discountReason', 'Discount reason / note'), optional: true },
            field('amount', 'Amount (INR — part or full)', 'number'),
            { ...field('paymentDate', 'Payment date', 'date'), optional: true },
            { ...field('notes', 'Comments / payment reference'), optional: true },
            field('cashReceived', 'I confirm payment has been received', 'checkbox'),
          ],
          {
            memberId: row.member?._id || row.member,
            membershipId: row._id,
            memberDisplay: row.member?.fullName || row.memberName || 'Member',
            membershipDisplay: `${row.membershipPlan?.name || 'Membership'} · INR ${row.pendingAmount} due`,
            paymentMethod: 'cash',
            amount: row.pendingAmount,
            paymentDate: new Date().toISOString().slice(0, 10),
          }
        );
        if (row.status === 'pending') add('Change requested slot / trainer', 'patch', `/memberships/${row._id}/selection`, [slot, field('trainerId', 'Trainer (leave blank for none)', 'trainers', true)]);
      }
      if (user.role === 'member' && row.status === 'pending') {
        add('Change slot', 'patch', `/memberships/${row._id}/selection`, [slot, field('trainerId', 'Trainer (leave blank for none)', 'trainers', true)]);
      }
      if ((staff || user.role === 'member') && row.status !== 'pending') {
        add(
          'Renew',
          'post',
          `/memberships/${row._id}/renew`,
          isAdmin
            ? [plan, slot, { ...field('discountAmount', 'Fee reduction / Discount (INR)', 'number'), optional: true }, { ...field('discountReason', 'Discount reason / note'), optional: true }]
            : [plan, slot]
        );
      }
      if (staff && row.status !== 'pending') {
        if (row.status === 'active') add('Change plan', 'post', `/memberships/${row._id}/change`, [plan, field('action', 'Change', 'select', ['upgrade'])]);
        if (isAdmin) {
          if (['active', 'frozen'].includes(row.status)) add(row.status === 'frozen' ? 'Unfreeze' : 'Freeze', 'post', `/memberships/${row._id}/${row.status === 'frozen' ? 'unfreeze' : 'freeze'}`, []);
          if (row.status !== 'cancelled') add('Cancel membership', 'post', `/memberships/${row._id}/cancel`, []);
        }
      }
    }
    if (section === 'attendance') {
      const isOpen = Boolean(row.sessionOpen || (!row.checkOutTime && row.attendanceStatus === 'present'));
      if (staff && isOpen) {
        buttons.push(
          <button
            className="checkout-row-btn"
            disabled={busy}
            key="checkout"
            onClick={() => begin('Check out', 'post', '/attendance/manual-checkout', [field('notes', 'Exit reason')], row, {
              attendanceId: row._id,
              memberId: row.member?._id || row.member,
              trainerId: row.trainer?._id || row.trainer,
              userId: row.user?._id || row.user,
            })}
          >
            <LogOut size={13} /> Check out
          </button>
        );
      }
      if (isAdmin) {
        add('Correct times', 'put', `/attendance/${row._id}/correct`, [field('checkInTime', 'Check-in', 'datetime-local'), { ...field('checkOutTime', 'Check-out', 'datetime-local'), optional: true }, field('correctionReason', 'Correction reason')], {
          checkInTime: localInput(row.checkInTime), checkOutTime: localInput(row.checkOutTime),
        });
      }
    }
    if (section === 'payments') {
      const hasPayableBalance = row.paymentStatus === 'pending' ||
        (row.paymentStatus === 'refunded' && Number(row.membership?.pendingAmount ?? row.amount ?? 0) > 0);
      if (staff && hasPayableBalance && (row.membership?._id || row.membership)) {
        const dueAmt = row.paymentStatus === 'refunded'
          ? Number(row.membership?.pendingAmount ?? row.amount)
          : row.amount;
        add(
          'Record payment',
          'post',
          '/payments',
          [
            field('memberDisplay', 'Member', 'readonly'),
            field('membershipDisplay', 'Membership / Balance', 'readonly'),
            field('paymentMethod', 'Payment method', 'select', ['cash', 'upi', 'card']),
            { ...field('discountAmount', 'Fee reduction / Discount (INR)', 'number'), optional: true },
            { ...field('discountReason', 'Discount reason / note'), optional: true },
            field('amount', 'Amount (INR — part or full)', 'number'),
            { ...field('paymentDate', 'Payment date', 'date'), optional: true },
            { ...field('notes', 'Comments / payment reference'), optional: true },
            field('cashReceived', 'I confirm payment has been received', 'checkbox'),
          ],
          {
            memberId: row.member?._id || row.member,
            membershipId: row.membership?._id || row.membership,
            memberDisplay: row.member?.fullName || row.memberName || 'Member',
            membershipDisplay: `${row.membership?.membershipPlan?.name || 'Pending Payment'} · INR ${dueAmt} due`,
            paymentMethod: ['cash', 'upi', 'card'].includes(row.paymentMethod) ? row.paymentMethod : 'cash',
            amount: dueAmt,
            paymentDate: new Date().toISOString().slice(0, 10),
            notes: row.paymentStatus === 'refunded' ? '' : (row.notes || ''),
          }
        );
      }
      if (row.paymentStatus === 'completed' || row.paymentStatus === 'refunded') {
        buttons.push(<button className="outline-btn" key="receipt" disabled={busy} onClick={() => openReceipt(row)}>Receipt</button>);
        if (staff) {
          buttons.push(
            <button
              className="outline-btn whatsapp-btn-table"
              key="whatsapp"
              disabled={busy}
              onClick={() => openReceipt(row)}
              title="Open WhatsApp Receipt"
            >
              WhatsApp
            </button>
          );
        }
      }
      if (isAdmin && row.paymentStatus === 'completed' && ['cash', 'upi', 'card'].includes(row.paymentMethod)) {
        add('Refund payment', 'post', `/payments/${row._id}/refund`, [field('reason', 'Refund reason'), field('cashRefunded', 'I confirm refund has been returned', 'checkbox')]);
      }
    }
    if (section === 'allocations' && staff && row.status === 'active') {
      add('Reassign', 'put', `/trainer-allocations/${row._id}/reassign`, [field('newTrainerId', 'New trainer', 'trainers')]);
      if (isAdmin) add('Remove assignment', 'delete', `/trainer-allocations/${row._id}`, []);
    }
    if (section === 'slotAllocations' && staff && row.status === 'active') {
      add('Change time', 'put', `/time-slots/change/${row._id}`, [field('newSlotId', 'New daily time', 'slots')]);
      if (isAdmin) add('Cancel slot allocation', 'delete', `/time-slots/allocate/${row._id}`, []);
    }
    if (section === 'notifications' && !row.isRead) add('Mark read', 'put', `/notifications/${row._id}/read`, []);
    if (section === 'settings' && isAdmin && row.isEditable) add('Edit setting', 'put', `/settings/${row.key}`, [field('value', row.description || label(row.key), typeof row.value === 'boolean' ? 'checkbox' : typeof row.value === 'number' ? 'number' : 'text')]);
    if (section === 'users' && isAdmin) {
      add(row.isActive ? 'Deactivate' : 'Reactivate', 'patch', `/users/${row._id}/status`, [field('isActive', 'Account active', 'checkbox')], { isActive: !row.isActive });
      if (row.role === 'reception') {
        buttons.push(
          <button
            className="outline-btn btn-fingerprint"
            disabled={busy}
            key="fingerprint"
            onClick={() => setFingerprintMember({ ...row, role: 'reception' })}
            title={row.biometricEnrolled ? 'Edit or replace staff fingerprint' : 'Add staff fingerprint'}
          >
            <Fingerprint size={13} /> Fingerprint
          </button>
        );
      }
    }
    if (section === 'trainers' && isAdmin) {
      buttons.push(
        <button
          className="outline-btn btn-fingerprint"
          disabled={busy}
          key="fingerprint"
          onClick={() => setFingerprintMember(row)}
          title={row.biometricEnrolled ? 'Edit or replace trainer fingerprint' : 'Add trainer fingerprint'}
        >
          <Fingerprint size={13} /> Fingerprint
        </button>
      );
    }
    if (section === 'availability' && user.role === 'trainer') {
      buttons.push(
        <button
          className="outline-btn btn-request-change"
          disabled={busy}
          key="request-change"
          onClick={() => begin(
            `Request Schedule Change (${(row.dayOfWeek || '').toUpperCase()})`,
            'post',
            '/trainer-availabilities/request-change',
            [
              field('startTime', 'Start time', 'time'),
              field('endTime', 'End time', 'time'),
              { ...field('breakStartTime', 'Break start (optional)', 'time'), optional: true },
              { ...field('breakEndTime', 'Break end (optional)', 'time'), optional: true },
              field('maxClients', 'Maximum clients', 'number'),
              field('reason', 'Reason for change (reviewed by Admin)', 'text'),
            ],
            row,
            {
              availabilityId: row._id,
              dayOfWeek: row.dayOfWeek,
              startTime: row.startTime,
              endTime: row.endTime,
              breakStartTime: row.breakStartTime || '',
              breakEndTime: row.breakEndTime || '',
              maxClients: row.maxClients || 10,
              isActive: row.isActive !== false,
              reason: row.pendingRequest?.reason || '',
            }
          )}
          title="Submit schedule change request to Admin"
        >
          <Edit3 size={13} /> Request Change
        </button>
      );
    }
    if (section === 'slots' && staff) add('Allocate member', 'post', '/time-slots/allocate', [member, field('membershipId', 'Membership', 'memberships'), slot], { slotId: row._id });
    return buttons;
  };
  const paymentMetrics = section === 'payments' ? {
    collected: visible.filter(row => row.paymentStatus === 'completed').reduce((sum, row) => sum + Number(row.amount || 0), 0),
    upiCard: visible.filter(row => row.paymentStatus === 'completed' && ['upi', 'card', 'online_gateway'].includes(row.paymentMethod)).reduce((sum, row) => sum + Number(row.amount || 0), 0),
    cash: visible.filter(row => row.paymentStatus === 'completed' && row.paymentMethod === 'cash').reduce((sum, row) => sum + Number(row.amount || 0), 0),
    refunded: visible.filter(row => row.paymentStatus === 'refunded').reduce((sum, row) => sum + Number(row.amount || 0), 0),
  } : null;

  const renderCell = (row, key) => {
    const value = row[key];
    if (key === 'member') {
      // Multi-role attendance: detect personType for TRAINER / STAFF / MEMBER badge
      const pType = row.personType || (row.trainer ? 'trainer' : row.user ? 'reception' : 'member');
      const isAttendanceSection = section === 'attendance';

      // For attendance rows, prefer the populated trainer/user over member
      let displayName, displayId, displayPhone, displayDbId, displayPicture;
      if (isAttendanceSection && pType === 'trainer' && row.trainer) {
        const t = row.trainer;
        displayName = t.fullName || row.personName || 'Trainer';
        displayId = t.trainerId || row.personCode || '';
        displayPhone = '';
        displayDbId = t._id;
        displayPicture = t.profilePicture || null;
      } else if (isAttendanceSection && pType === 'reception' && row.user) {
        const u = row.user;
        displayName = u.name || u.email?.split('@')[0] || row.personName || 'Staff';
        displayId = row.personCode || 'STAFF';
        displayPhone = u.email || '';
        displayDbId = null;
        displayPicture = null;
      } else {
        displayName = value?.fullName || (typeof value === 'string' ? value : row.personName || 'Unknown member');
        displayId = value?.memberId || row.personCode || '';
        displayPhone = value?.mobileNumber || '';
        displayDbId = value?._id || (typeof value === 'object' ? value?._id : null);
        displayPicture = value?.profilePicture || row.profilePicture || (typeof value === 'object' ? value?.profilePicture : null) || null;
      }

      const roleBadgeClass = pType === 'trainer' ? 'role-badge-trainer' : pType === 'reception' ? 'role-badge-staff' : 'role-badge-member';
      const roleBadgeText = pType === 'trainer' ? 'TRAINER' : pType === 'reception' ? 'STAFF' : 'MEMBER';

      return (
        <div className="attendance-member-cell">
          <MemberAvatarCell
            picture={displayPicture}
            name={displayName}
            pType={pType}
          />
          <div className="attendance-member-meta">
            {displayDbId && pType === 'member' ? (
              <button
                type="button"
                className="attendance-member-name-btn"
                onClick={() => openMemberProfile({ member: { _id: displayDbId } })}
                title="View Member Profile"
              >
                {displayName}
              </button>
            ) : (
              <b className="attendance-person-name">{displayName}</b>
            )}
            <div className="attendance-member-subtags">
              {displayId && <span className="member-id-capsule">{displayId}</span>}
              {isAttendanceSection && <span className={`attendee-role-badge ${roleBadgeClass}`}>{roleBadgeText}</span>}
              {displayPhone && !isAttendanceSection && <span className="member-phone-text">{displayPhone}</span>}
            </div>
          </div>
        </div>
      );
    }
    if (key === 'trainer') {
      const name = value?.fullName || (typeof value === 'string' ? value : 'Trainer');
      const trainerId = value?.trainerId || '';
      const picture = value?.profilePicture || null;
      return (
        <div className="attendance-member-cell trainer-cell">
          <MemberAvatarCell picture={picture} name={name} pType="trainer" />
          <div className="attendance-member-meta">
            <b className="trainer-name">{name}</b>
            <div className="attendance-member-subtags">
              {trainerId && <span className="member-id-capsule trainer-id">{trainerId}</span>}
              {value?.specialization && <span className="luxury-spec-pill">{value.specialization}</span>}
            </div>
          </div>
        </div>
      );
    }
    if (key === 'user' && typeof value === 'object') {
      const name = value?.name || value?.email || 'User';
      const picture = value?.profilePicture || null;
      return (
        <div className="attendance-member-cell user-cell">
          <MemberAvatarCell picture={picture} name={name} pType="reception" />
          <div className="attendance-member-meta">
            <b>{name}</b>
            <small className="user-email-text">{value?.email || ''}</small>
          </div>
        </div>
      );
    }
    if (key === 'fullName') {
      const name = value || 'Unnamed';
      const showSubId = !columns.includes('memberId') && !columns.includes('trainerId');
      const showSubPhone = !columns.includes('mobileNumber');
      const subId = showSubId ? (row.memberId || row.trainerId || '') : '';
      const subPhone = showSubPhone ? (row.mobileNumber || row.user?.email || row.email || '') : '';
      const memberDbId = row._id || null;
      const pType = section === 'trainers' ? 'trainer' : 'member';
      const picture = row.profilePicture || null;
      return (
        <div className="attendance-member-cell">
          <MemberAvatarCell
            picture={picture}
            name={name}
            pType={pType}
          />
          <div className="attendance-member-meta">
            {section === 'members' ? (
              <button
                type="button"
                className="attendance-member-name-btn"
                onClick={() => memberDbId && openMemberProfile(row)}
                title="View Member Profile"
                style={{ whiteSpace: 'nowrap' }}
              >
                {name}
              </button>
            ) : (
              <b className="attendance-person-name" style={{ whiteSpace: 'nowrap' }}>{name}</b>
            )}
            {(subId || subPhone) ? (
              <div className="attendance-member-subtags">
                {subId && <span className="member-id-capsule">{subId}</span>}
                {subPhone && <span className="member-phone-text">{subPhone}</span>}
              </div>
            ) : null}
          </div>
        </div>
      );
    }
    if (key === 'memberId' || key === 'trainerId') {
      if (!value) return <span className="text-muted">—</span>;
      return <span className="member-id-capsule">{value}</span>;
    }
    if (key === 'mobileNumber') {
      if (!value) return <span className="text-muted">—</span>;
      return <span className="member-phone-text">{value}</span>;
    }
    if (key === 'fitnessGoal') {
      const rawGoal = String(value || row.member?.fitnessGoal || 'general_fitness');
      const goal = rawGoal.replace(/_/g, ' ');
      const titleGoal = goal.charAt(0).toUpperCase() + goal.slice(1);
      return (
        <span className={`luxury-goal-pill ${rawGoal.toLowerCase().replace(/_/g, '-')}`}>
          <Target size={12} /> {titleGoal}
        </span>
      );
    }
    if (key === 'dailyGymTime') {
      const timeStr = value || row.dailyGymTime || (row.timeSlot ? `${row.timeSlot.startTime} – ${row.timeSlot.endTime} (${row.timeSlot.name})` : 'Flexible Timing');
      return (
        <span className="luxury-daily-time-pill">
          <Clock3 size={12} /> {timeStr}
        </span>
      );
    }
    if (key === 'membershipPlan') {
      const planName = value?.name || (typeof value === 'string' ? value : 'Standard Plan');
      const duration = value?.duration ? `${value.duration}M` : '';
      return (
        <div className="luxury-plan-cell">
          <span className="luxury-plan-badge">{planName}</span>
          {duration && <span className="luxury-duration-pill">{duration}</span>}
        </div>
      );
    }
    if (key === 'pendingAmount') {
      const amt = Number(value || 0);
      if (amt > 0) {
        return (
          <span className="payment-due-capsule">
            <AlertCircle size={12} /> ₹{amt.toLocaleString('en-IN')} Due
          </span>
        );
      }
      return (
        <span className="payment-paid-capsule">
          <CheckCircle2 size={12} /> Paid
        </span>
      );
    }
    if (key === 'specialization') {
      if (!value) return <span className="text-muted">—</span>;
      return <span className="luxury-spec-pill">{value}</span>;
    }
    if (key === 'experience') {
      if (value === undefined || value === null || value === '') return <span className="text-muted">—</span>;
      return <span className="luxury-exp-pill">{value} Yrs Exp</span>;
    }
    if (key === 'convenientTimings') {
      if (Array.isArray(value) && value.length) {
        return (
          <div className="session-pill-cluster">
            {value.map(t => (
              <span key={t} className={`session-pill ${t.toLowerCase()}`}>
                <span className="session-pill-dot" />
                <span className="session-pill-label">{label(t)}</span>
              </span>
            ))}
          </div>
        );
      }
      return <span className="text-muted">—</span>;
    }
    if (section === 'availability' && key === 'dayOfWeek') {
      const d = String(value || '').toUpperCase();
      return <span className="schedule-day-badge">{d}</span>;
    }
    if (key === 'requestStatus') {
      if (row.pendingRequest || value === 'pending') {
        const p = row.pendingRequest;
        return (
          <span
            className="schedule-pending-status-pill"
            title={p ? `Requested ${displayClock(p.startTime)} – ${displayClock(p.endTime)}${p.reason ? `: ${p.reason}` : ''}` : 'Pending Admin Approval'}
          >
            <Clock3 size={12} /> Pending Admin
          </span>
        );
      }
      return (
        <span className="schedule-active-status-pill">
          <CheckCircle2 size={12} /> Live / Active
        </span>
      );
    }
    if (key === 'receiptNumber') {
      if (!value) return <span className="text-muted">—</span>;
      return <span className="receipt-capsule">{value}</span>;
    }
    if (key === 'transactionId') {
      if (!value) return <span className="text-muted">—</span>;
      return <span className="txn-id-text">{value}</span>;
    }
    if (section === 'payments' && key === 'amount') {
      const pendingBal = Number(row.membership?.pendingAmount || 0);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
          <strong className="luxury-currency-amount">₹{Number(value || 0).toLocaleString('en-IN')}</strong>
          {pendingBal > 0 && row.paymentStatus !== 'pending' && (
            <small style={{ color: '#fbbf24', fontSize: '11px', fontWeight: 600 }}>
              Bal: ₹{pendingBal.toLocaleString('en-IN')} due
            </small>
          )}
        </div>
      );
    }
    if (key === 'paymentMethod') {
      const method = String(value || '').toLowerCase();
      const methodLabel = method === 'online_gateway' ? 'Razorpay' : method === 'cash' ? 'Cash Counter' : method === 'upi' ? 'UPI' : method === 'card' ? 'Card' : label(method || 'unknown');
      return (
        <span className={`payment-method-pill ${method}`}>
          <span className="method-dot" />
          <span>{methodLabel}</span>
        </span>
      );
    }
    if (key === 'whatsappStatus') {
      const status = value || 'Not Sent';
      return <span className={`whatsapp-status-badge ${status.toLowerCase().replace(/\s+/g, '-')}`}>{status}</span>;
    }
    if (key === 'role') {
      const r = String(value || '').toLowerCase();
      return <span className={`luxury-role-badge ${r}`}>{label(r)}</span>;
    }
    if (section === 'audit' && key === 'action') {
      const act = String(value || '').toUpperCase();
      const actClass = act.toLowerCase();
      return <span className={`luxury-audit-badge ${actClass}`}>{act}</span>;
    }
    if (section === 'audit' && key === 'changes') {
      if (!value || typeof value !== 'object') return <span className="text-muted">—</span>;
      const details = value.details && typeof value.details === 'object' ? value.details : null;
      const summary = details
        ? Object.entries(details)
          .slice(0, 4)
          .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`)
          .join(' · ')
        : (Array.isArray(value.submittedFields) && value.submittedFields.length
          ? value.submittedFields.join(', ')
          : (value.path || '—'));
      return <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.78)' }}>{summary || '—'}</span>;
    }
    if (['startDate', 'endDate'].includes(key)) {
      if (!value) return <span className="text-muted">—</span>;
      const d = new Date(value);
      if (isNaN(d.getTime())) return String(value);
      return (
        <span className="clean-date-cell">
          {d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
        </span>
      );
    }
    if (['assignedAt', 'createdAt', 'timestamp', 'updatedAt'].includes(key)) {
      if (!value) return <span className="text-muted">—</span>;
      const d = new Date(value);
      if (isNaN(d.getTime())) return String(value);
      return (
        <div className="attendance-clock-cell">
          <span className="clock-digits">{d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</span>
          <small className="clock-calendar">{d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small>
        </div>
      );
    }
    if (['startTime', 'endTime', 'openTime', 'closeTime'].includes(key)) {
      if (!value) return <span className="text-muted">—</span>;
      return <span className="clock-digits">{displayClock(value)}</span>;
    }
    if (key === 'timeSlot') {
      const slotName = value?.name || (typeof value === 'object' ? `${value.startTime} - ${value.endTime}` : value);
      return <span className="slot-name-badge">{slotName || 'General Slot'}</span>;
    }
    if (section === 'slots' && key === 'currentCapacity') {
      const max = row.maxCapacity || row.capacity || 0;
      return <span className="slot-capacity-capsule">{value} / {max} Members</span>;
    }
    if (section === 'attendance') {
      if (key === 'sessionName') {
        const session = String(value || 'morning').toLowerCase();
        return (
          <span className={`luxury-session-pill ${session}`}>
            <span className="session-dot" />
            <span className="session-text">{session.toUpperCase()}</span>
          </span>
        );
      }
      if (key === 'checkInTime') {
        if (!value) {
          if (row.attendanceStatus === 'absent' && row.attendanceDate) {
            const d = new Date(row.attendanceDate);
            return (
              <div className="attendance-clock-cell">
                <span className="clock-digits text-muted">Not Checked In</span>
                <small className="clock-calendar">{d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</small>
              </div>
            );
          }
          return <span className="text-muted">—</span>;
        }
        const d = new Date(value);
        return (
          <div className="attendance-clock-cell">
            <span className="clock-digits">{d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
            <small className="clock-calendar">{d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</small>
          </div>
        );
      }
      if (key === 'checkOutTime') {
        const isOpen = Boolean(row.sessionOpen || (!row.checkOutTime && row.attendanceStatus === 'present'));
        if (isOpen) {
          return (
            <span className="training-active-pill">
              <span className="workout-radar-dot" />
              <span>Training Active</span>
            </span>
          );
        }
        if (!value) return <span className="text-muted">—</span>;
        const d = new Date(value);
        return (
          <div className="attendance-clock-cell">
            <span className="clock-digits">{d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
            <small className="clock-calendar">{d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</small>
          </div>
        );
      }
      if (key === 'duration') {
        const isOpen = Boolean(row.sessionOpen || (!row.checkOutTime && row.attendanceStatus === 'present'));
        if (isOpen) {
          const checkIn = new Date(row.checkInTime).getTime();
          const mins = Math.max(0, Math.round((Date.now() - checkIn) / 60000));
          const hrs = Math.floor(mins / 60);
          const rem = mins % 60;
          const formatted = hrs > 0 ? `${hrs}h ${rem}m` : `${mins}m`;
          return (
            <span className="gym-time-pill live">
              <Flame size={12} className="time-flame-icon" />
              <span>Active ({formatted})</span>
            </span>
          );
        }
        const formatted = valueText(value, 'duration');
        return (
          <span className="gym-time-pill completed">
            <span>{formatted}</span>
          </span>
        );
      }
      if (key === 'attendanceStatus') {
        if (row.attendanceStatus === 'absent') {
          return (
            <span className="studio-status-pill absent">
              <span className="status-signal-dot" />
              <span>ABSENT</span>
            </span>
          );
        }
        const isOpen = Boolean(row.sessionOpen || (!row.checkOutTime && row.attendanceStatus === 'present'));
        return (
          <span className={`studio-status-pill ${isOpen ? 'active-studio' : 'completed'}`}>
            <span className={`status-signal-dot ${isOpen ? 'pulse' : ''}`} />
            <span>{isOpen ? 'ACTIVE IN STUDIO' : 'COMPLETED'}</span>
          </span>
        );
      }
      if (key === 'deviceId') {
        const isBio = String(value || '').toLowerCase().includes('mfs') || String(value || '').toLowerCase().includes('bio');
        return (
          <span className={`terminal-device-pill ${isBio ? 'biometric' : 'manual'}`}>
            {isBio ? <><Fingerprint size={12} className="terminal-icon" /> Biometric (MFS500)</> : (value || 'Manual Counter')}
          </span>
        );
      }
    }
    if (section === 'notifications' && key === 'message') {
      const relatedData = row.relatedData || {};
      if (relatedData.memberId && relatedData.memberName) {
        return <div className="notification-text">{value}</div>;
      }
      return value;
    }
    if (section === 'plans') {
      if (key === 'duration') {
        const num = Number(value);
        const text = num === 1 ? '1 Month' : num === 12 ? '12 Months (1 Year)' : `${num} Months`;
        return <span className="luxury-duration-pill">{text}</span>;
      }
      if (key === 'price') {
        return <strong className="luxury-currency-amount">₹{Number(value || 0).toLocaleString('en-IN')}</strong>;
      }
    }
    if (key === 'sessionName') {
      const session = String(value || 'morning').toLowerCase();
      return (
        <span className={`luxury-session-pill ${session}`}>
          <span className="session-dot" />
          <span className="session-text">{session.toUpperCase()}</span>
        </span>
      );
    }
    if (section === 'settings') {
      if (key === 'key') {
        return <span className="settings-key-badge">{String(value)}</span>;
      }
      if (key === 'value') {
        if (typeof value === 'boolean') {
          return (
            <span className={`luxury-status-pill ${value ? 'active' : 'inactive'}`}>
              <span className="status-dot" />
              <span>{value ? 'Enabled' : 'Disabled'}</span>
            </span>
          );
        }
        return <strong className="settings-value-text">{String(value)}</strong>;
      }
      if (key === 'category') {
        return <span className="luxury-spec-pill">{String(value).toUpperCase()}</span>;
      }
      if (key === 'description') {
        return <span className="settings-desc-text">{String(value || '—')}</span>;
      }
    }
    if (['status', 'paymentStatus', 'registrationStatus', 'attendanceStatus', 'membershipStatus'].includes(key)) {
      const raw = String(value || 'unknown').toLowerCase();
      const cleanClass = raw.replace(/\s+/g, '_');
      return (
        <span className={`luxury-status-pill ${cleanClass}`}>
          <span className="status-dot" />
          <span>{label(raw)}</span>
        </span>
      );
    }
    return valueText(value, key, section);
  };
  const help = sectionHelp[section];
  const trainerForm = action?.url?.startsWith('/trainers');
  const calendarOnly = event => {
    event.preventDefault();
    event.currentTarget.showPicker?.();
  };
  return <div className="dash-content operations">
    {help && <section className="section-guide" aria-label={`${help[0]} purpose`}>
      <div><span>Purpose</span><h2>{help[0]}</h2><p>{help[1]}</p></div>
      <ol>{help[2].map((step, index) => <li key={step}><b>{index + 1}</b>{step}</li>)}</ol>
    </section>}
    {section === 'attendance' && staff && (
      <div className="attendance-kiosk-notice-banner">
        <div className="kiosk-notice-info">
          <div className="kiosk-notice-pill">
            <Fingerprint size={16} />
            <span>BIOMETRIC TERMINAL ACTIVE</span>
          </div>
          <h3>Biometric Attendance Kiosk</h3>
          <p>
            Member fingerprint punches are captured exclusively at the dedicated Attendance Kiosk. Reception staff can review records, track live occupancy, or perform manual check-in/out below.
          </p>
        </div>
        <button
          type="button"
          className="outline-btn kiosk-open-btn"
          onClick={() => window.open('/kiosk', '_blank')}
          title="Open Biometric Attendance Kiosk in New Tab"
        >
          <Fingerprint size={15} /> Open Attendance Kiosk
        </button>
      </div>
    )}
    {section === 'members' && staff && (
      <div className="member-search-container">
        <div className="member-search-bar">
          <div className="member-search-input-wrap">
            <Search size={17} className="member-search-icon" />
            <input
              type="text"
              value={memberSearch}
              onChange={e => handleSearchChange(e.target.value)}
              placeholder="Search by Member ID (e.g. GYM1087), Full Name, Mobile Number, or scan Fingerprint..."
              className="member-search-input"
            />
            {memberSearch && (
              <button
                type="button"
                className="member-search-clear"
                onClick={() => handleSearchChange('')}
                title="Clear search"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <button
            type="button"
            className={`member-fingerprint-search-btn ${isScanningFingerprint ? 'scanning' : ''}`}
            onClick={handleFingerprintSearch}
            disabled={isScanningFingerprint}
            title="Scan member's finger on biometric reader to identify them"
          >
            {isScanningFingerprint ? (
              <>
                <Loader2 size={16} className="spin" />
                <span>Scanning Finger...</span>
              </>
            ) : (
              <>
                <Fingerprint size={16} />
                <span>Search by Fingerprint</span>
              </>
            )}
          </button>
        </div>

        {fingerprintScanMessage && (
          <div className={`fingerprint-search-alert ${fingerprintScanMessage.type}`}>
            {fingerprintScanMessage.type === 'success' ? (
              <CheckCircle2 size={16} />
            ) : (
              <AlertCircle size={16} />
            )}
            <span>{fingerprintScanMessage.text}</span>
            <button
              type="button"
              className="alert-close-btn"
              onClick={() => setFingerprintScanMessage(null)}
              title="Dismiss notification"
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>
    )}

    {filterableSections.includes(section) && section !== 'attendance' && (
      <div className="section-filter-bar">
        <div className="filter-bar-header">
          <SlidersHorizontal size={14} />
          <span>Filter</span>
        </div>

        {/* Section: Members */}
        {section === 'members' && (
          <>
            <div className="filter-item">
              <label>Registration</label>
              <select value={filters.status} onChange={e => handleFilterChange('status', e.target.value)}>
                <option value="all">All Registrations</option>
                <option value="active">Active</option>
                <option value="pending_registration">Pending Registration</option>
                <option value="pending_payment">Pending Payment</option>
                <option value="pending_biometric">Pending Biometric</option>
                <option value="suspended">Suspended</option>
                <option value="expired">Expired</option>
              </select>
            </div>
            <div className="filter-item">
              <label>Membership</label>
              <select value={filters.membershipStatus} onChange={e => handleFilterChange('membershipStatus', e.target.value)}>
                <option value="all">All Memberships</option>
                <option value="active">Active Plan</option>
                <option value="expired">Expired</option>
                <option value="frozen">Frozen</option>
                <option value="none">No Plan</option>
              </select>
            </div>
            <div className="filter-item">
              <label>Biometric</label>
              <select value={filters.biometricStatus || 'all'} onChange={e => handleFilterChange('biometricStatus', e.target.value)}>
                <option value="all">All Biometrics</option>
                <option value="enrolled">Fingerprint Enrolled</option>
                <option value="unenrolled">Not Enrolled</option>
              </select>
            </div>
          </>
        )}

        {/* Section: Trainers */}
        {section === 'trainers' && (
          <>
            <div className="filter-item">
              <label>Status</label>
              <select value={filters.status} onChange={e => handleFilterChange('status', e.target.value)}>
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="on_leave">On Leave</option>
              </select>
            </div>
            <div className="filter-item">
              <label>Gender</label>
              <select value={filters.gender} onChange={e => handleFilterChange('gender', e.target.value)}>
                <option value="all">All Genders</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>
            <div className="filter-item">
              <label>Specialization</label>
              <select value={filters.specialization} onChange={e => handleFilterChange('specialization', e.target.value)}>
                <option value="all">All Specializations</option>
                <option value="strength">Strength & Conditioning</option>
                <option value="cardio">Cardio & Weight Loss</option>
                <option value="functional">HIIT & Functional</option>
                <option value="yoga">Yoga & Mobility</option>
              </select>
            </div>
          </>
        )}

        {/* Section: Memberships */}
        {['memberships', 'membership'].includes(section) && (
          <>
            <div className="filter-item">
              <label>Status</label>
              <select value={filters.status} onChange={e => handleFilterChange('status', e.target.value)}>
                <option value="all">All Statuses</option>
                <option value="active">Active</option>
                <option value="pending">Pending</option>
                <option value="expired">Expired</option>
                <option value="frozen">Frozen</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
            <div className="filter-item">
              <label>Payment</label>
              <select value={filters.paymentStatus} onChange={e => handleFilterChange('paymentStatus', e.target.value)}>
                <option value="all">All Payment Statuses</option>
                <option value="paid">Fully Paid</option>
                <option value="pending">Pending</option>
                <option value="partial">Partial</option>
                <option value="overdue">Overdue</option>
              </select>
            </div>
            <div className="filter-item">
              <label>Plan</label>
              <select value={filters.plan} onChange={e => handleFilterChange('plan', e.target.value)}>
                <option value="all">All Plans</option>
                <option value="weight">Weight Training</option>
                <option value="cardio">Cardio & Weight</option>
                <option value="personal">Personal Training</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="half-yearly">Half-Yearly</option>
                <option value="yearly">Yearly</option>
                <option value="basic">Basic Plan</option>
                <option value="standard">Standard Plan</option>
                <option value="premium">Premium Plan</option>
                <option value="annual">Annual Plan</option>
              </select>
            </div>
          </>
        )}

        {/* Section: Attendance */}
        {section === 'attendance' && (
          <>
            <div className="filter-item">
              <label>Session</label>
              <select value={filters.session} onChange={e => handleFilterChange('session', e.target.value)}>
                <option value="all">All Sessions</option>
                <option value="morning">Morning (5AM–12PM)</option>
                <option value="afternoon">Afternoon (12PM–4PM)</option>
                <option value="evening">Evening (4PM–10PM)</option>
              </select>
            </div>
            <div className="filter-item">
              <label>Status</label>
              <select value={filters.attendanceStatus} onChange={e => handleFilterChange('attendanceStatus', e.target.value)}>
                <option value="all">All Statuses</option>
                <option value="present">Present</option>
                <option value="late">Late Arrival</option>
                <option value="early_leave">Early Departure</option>
                <option value="absent">Absent</option>
              </select>
            </div>
            <div className="filter-presets-group">
              <button type="button" className={`filter-preset-btn ${datePreset === 'today' ? 'active' : ''}`} onClick={() => applyDatePreset('today')}>Today</button>
              <button type="button" className={`filter-preset-btn ${datePreset === 'yesterday' ? 'active' : ''}`} onClick={() => applyDatePreset('yesterday')}>Yesterday</button>
              <button type="button" className={`filter-preset-btn ${datePreset === '7days' ? 'active' : ''}`} onClick={() => applyDatePreset('7days')}>Last 7d</button>
              <button type="button" className={`filter-preset-btn ${datePreset === 'month' ? 'active' : ''}`} onClick={() => applyDatePreset('month')}>This Month</button>
            </div>
          </>
        )}

        {/* Section: Payments */}
        {section === 'payments' && (
          <>
            <div className="filter-item">
              <label>Status</label>
              <select value={filters.paymentStatus} onChange={e => handleFilterChange('paymentStatus', e.target.value)}>
                <option value="all">All Statuses</option>
                <option value="completed">Completed</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed</option>
                <option value="refunded">Refunded</option>
              </select>
            </div>
            <div className="filter-item">
              <label>Method</label>
              <select value={filters.paymentMethod} onChange={e => handleFilterChange('paymentMethod', e.target.value)}>
                <option value="all">All Methods</option>
                <option value="cash">Cash Counter</option>
                <option value="online_gateway">Online (Razorpay)</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
              </select>
            </div>
            <div className="filter-presets-group">
              <button type="button" className={`filter-preset-btn ${datePreset === 'today' ? 'active' : ''}`} onClick={() => applyDatePreset('today')}>Today</button>
              <button type="button" className={`filter-preset-btn ${datePreset === 'month' ? 'active' : ''}`} onClick={() => applyDatePreset('month')}>This Month</button>
            </div>
          </>
        )}

        {/* Section: Slots & Allocations */}
        {['slots', 'slotAllocations', 'allocations'].includes(section) && (
          <div className="filter-item">
            <label>Status</label>
            <select value={filters.status} onChange={e => handleFilterChange('status', e.target.value)}>
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        )}

        {/* Section: Users */}
        {section === 'users' && (
          <>
            <div className="filter-item">
              <label>Role</label>
              <select value={filters.role} onChange={e => handleFilterChange('role', e.target.value)}>
                <option value="all">All Roles</option>
                <option value="admin">Administrator</option>
                <option value="reception">Reception Staff</option>
              </select>
            </div>
            <div className="filter-item">
              <label>Status</label>
              <select value={filters.status} onChange={e => handleFilterChange('status', e.target.value)}>
                <option value="all">All Statuses</option>
                <option value="active">Active Account</option>
                <option value="inactive">Inactive Account</option>
              </select>
            </div>
          </>
        )}

        {/* Right side: Clear filter + Count badge */}
        <div className="filter-bar-actions">
          {activeFilterCount > 0 && (
            <button type="button" className="filter-clear-btn" onClick={resetAllFilters}>
              <RotateCcw size={12} /> Clear ({activeFilterCount})
            </button>
          )}
          <span className="filter-results-badge">
            Showing <b>{visible.length}</b> {pagination?.total ? `of ${pagination.total}` : 'records'}
          </span>
        </div>
      </div>
    )}
    {section === 'attendance' ? (
      <div className="attendance-luxury-toolbar attendance-unified-toolbar">
        <div className="attendance-toolbar-row">
          <div className="attendance-toolbar-left">
            <div className="attendance-date-range-bar">
              <label className="attendance-date-label">
                <span className="date-tag">FROM</span>
                <input
                  aria-label="From date"
                  type="date"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  onKeyDown={event => event.preventDefault()}
                  onPaste={event => event.preventDefault()}
                  onClick={calendarOnly}
                />
                <CalendarDays size={14} className="calendar-icon" />
              </label>
              <span className="date-arrow">→</span>
              <label className="attendance-date-label">
                <span className="date-tag">TO</span>
                <input
                  aria-label="To date"
                  type="date"
                  value={endDate}
                  min={startDate}
                  onChange={e => setEndDate(e.target.value)}
                  onKeyDown={event => event.preventDefault()}
                  onPaste={event => event.preventDefault()}
                  onClick={calendarOnly}
                />
                <CalendarDays size={14} className="calendar-icon" />
              </label>
            </div>

            <div className="attendance-select-filters">
              <select
                aria-label="Filter by session"
                value={filters.session}
                onChange={e => handleFilterChange('session', e.target.value)}
              >
                <option value="all">All Sessions</option>
                <option value="morning">Morning (5AM–12PM)</option>
                <option value="afternoon">Afternoon (12PM–4PM)</option>
                <option value="evening">Evening (4PM–10PM)</option>
              </select>
              <select
                aria-label="Filter by status"
                value={filters.attendanceStatus}
                onChange={e => handleFilterChange('attendanceStatus', e.target.value)}
              >
                <option value="all">All Statuses</option>
                <option value="present">Present</option>
                <option value="late">Late Arrival</option>
                <option value="early_leave">Early Departure</option>
                <option value="absent">Absent</option>
              </select>
            </div>
          </div>

          <div className="attendance-toolbar-utils">
            {activeFilterCount > 0 && (
              <button type="button" className="filter-clear-btn" onClick={resetAllFilters}>
                <RotateCcw size={12} /> Clear ({activeFilterCount})
              </button>
            )}
            <button className="outline-btn reload-btn" onClick={() => setRevision(v => v + 1)} title="Refresh records">
              <RefreshCw size={14} /> Reload
            </button>
            <button className="outline-btn export-btn" disabled={!visible.length} onClick={exportRows} title="Download CSV">
              <Download size={14} /> Export CSV
            </button>
          </div>
        </div>

        <div className="attendance-toolbar-bottom">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div className="attendance-date-presets">
              <button
                type="button"
                className={`preset-chip ${datePreset === 'today' ? 'active' : ''}`}
                onClick={() => applyDatePreset('today')}
              >
                Today
              </button>
              <button
                type="button"
                className={`preset-chip ${datePreset === 'yesterday' ? 'active' : ''}`}
                onClick={() => applyDatePreset('yesterday')}
              >
                Yesterday
              </button>
              <button
                type="button"
                className={`preset-chip ${datePreset === '7days' ? 'active' : ''}`}
                onClick={() => applyDatePreset('7days')}
              >
                7 Days
              </button>
              <button
                type="button"
                className={`preset-chip ${datePreset === 'month' ? 'active' : ''}`}
                onClick={() => applyDatePreset('month')}
              >
                Month
              </button>
            </div>
            <span className="filter-results-badge">
              Showing <b>{visible.length}</b> {pagination?.total ? `of ${pagination.total}` : 'records'}
            </span>
          </div>
          {staff && (
            <div className="attendance-toolbar-right">
              <button
                className="lime-btn action-checkin-btn"
                onClick={() => begin('Manual check-in', 'post', '/attendance/manual-checkin', [member, field('notes', 'Entry reason')])}
              >
                <Plus size={15} /> Check in member
              </button>
              <button
                className="outline-btn action-checkout-btn"
                onClick={() => begin('Manual check-out', 'post', '/attendance/manual-checkout', [member, field('notes', 'Exit reason')])}
              >
                Check out member
              </button>
              <button
                className="kiosk-launcher-btn"
                onClick={() => window.open('/kiosk', '_blank')}
                title="Launch Biometric Attendance Kiosk Terminal in New Tab"
              >
                <Fingerprint size={16} className="kiosk-icon-glow" />
                <span>Open Kiosk</span>
                <span className="kiosk-arrow">↗</span>
              </button>
            </div>
          )}
        </div>
      </div>
    ) : (
      <div className="luxury-toolbar operation-tools">
        <div className="luxury-toolbar-left">
          {section === 'reports' && (
            <label className="report-type-filter">
              <span>Report</span>
              <select value={report} onChange={e => setReport(e.target.value)}>
                {reportTypes.map(type => <option key={type} value={type}>{reportLabels[type]}</option>)}
              </select>
            </label>
          )}
          {['reports', 'payments'].includes(section) && (
            <div className="attendance-date-range-bar">
              <label className="attendance-date-label">
                <span className="date-tag">FROM</span>
                <input aria-label="From date" type="date" value={startDate} onChange={e => setStartDate(e.target.value)} onKeyDown={event => event.preventDefault()} onPaste={event => event.preventDefault()} onClick={calendarOnly} />
                <CalendarDays size={14} className="calendar-icon" />
              </label>
              <span className="date-arrow">→</span>
              <label className="attendance-date-label">
                <span className="date-tag">TO</span>
                <input aria-label="To date" type="date" value={endDate} min={startDate} onChange={e => setEndDate(e.target.value)} onKeyDown={event => event.preventDefault()} onPaste={event => event.preventDefault()} onClick={calendarOnly} />
                <CalendarDays size={14} className="calendar-icon" />
              </label>
            </div>
          )}
          <button className="outline-btn reload-btn" onClick={() => setRevision(v => v + 1)}>
            <RefreshCw size={14} /> Reload
          </button>
          <button className="outline-btn export-btn" disabled={!visible.length} onClick={exportRows}>
            <Download size={14} /> Export CSV
          </button>
        </div>

        <div className="luxury-toolbar-right">
          {section === 'members' && staff && (
            <button className="lime-btn" onClick={() => nav('/register')}>
              <Plus size={16} /> Register member
            </button>
          )}
          {definition?.create && createAllowed && (
            <button className="lime-btn" onClick={() => begin('Create ' + label(section), 'post', definition.url, definition.create)}>
              <Plus size={16} /> Create {label(section)}
            </button>
          )}
          {section === 'availability' && user.role === 'trainer' && (
            <button
              className="lime-btn"
              disabled={busy}
              onClick={() => begin(
                'Request Working Day Schedule',
                'post',
                '/trainer-availabilities/request-change',
                [
                  field('dayOfWeek', 'Day of week', 'select', days),
                  field('startTime', 'Start time', 'time'),
                  field('endTime', 'End time', 'time'),
                  { ...field('breakStartTime', 'Break start (optional)', 'time'), optional: true },
                  { ...field('breakEndTime', 'Break end (optional)', 'time'), optional: true },
                  field('maxClients', 'Maximum clients', 'number'),
                  field('reason', 'Reason for Admin review', 'text'),
                ],
                {},
                {
                  trainerId: user.profile?._id || user._id,
                  dayOfWeek: 'monday',
                  startTime: '06:00',
                  endTime: '18:00',
                  maxClients: 10,
                  isActive: true,
                }
              )}
            >
              <Plus size={15} /> Request Working Day
            </button>
          )}
          {section === 'notifications' && isAdmin && (
            <>
              <button className="outline-btn" disabled={busy} onClick={async () => {
                setBusy(true); setError('');
                try {
                  await api.post('/notifications/membership-expiry-reminder');
                  setNotice('Expiry reminders sent successfully!');
                  setRevision(v => v + 1);
                } catch (err) {
                  setError(err.response?.data?.error || 'Failed to send expiry reminders');
                } finally {
                  setBusy(false);
                }
              }}>Send expiry reminders</button>
              <button className="outline-btn" disabled={busy} onClick={async () => {
                setBusy(true); setError('');
                try {
                  await api.post('/notifications/payment-due-reminder');
                  setNotice('Payment due reminders sent successfully!');
                  setRevision(v => v + 1);
                } catch (err) {
                  setError(err.response?.data?.error || 'Failed to send payment due reminders');
                } finally {
                  setBusy(false);
                }
              }}>Send due reminders</button>
            </>
          )}
          {section === 'settings' && isAdmin && (
            <button
              className="lime-btn"
              disabled={busy}
              onClick={async () => {
                setBusy(true); setError(''); setNotice('');
                try {
                  await api.post('/settings/initialize');
                  setNotice('Default settings initialized successfully!');
                  setRevision(v => v + 1);
                } catch (err) {
                  setError(err.response?.data?.error || 'Failed to initialize settings');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> Initialize defaults
            </button>
          )}
        </div>
      </div>
    )}
    {section === 'slots' && <p>Each time slot applies every day the gym is open. Members select it once during registration.</p>}
    {error && <div className="error-message management-message" role="alert">{error}</div>}
    {notice && <p role="status">{notice}</p>}
    {section === 'availability' && user.role === 'trainer' && rows.some(r => r.pendingRequest) && (
      <div className="trainer-pending-schedule-banner">
        <Clock3 size={18} className="text-lime" />
        <div className="banner-text">
          <strong>Schedule Change Request Pending Admin Review</strong>
          <p>You have submitted availability change requests awaiting administrative approval. Your current live hours remain active on the gym floor until approved.</p>
        </div>
      </div>
    )}
    {section === 'availability' && isAdmin && scheduleRequests.length > 0 && (
      <div className="admin-schedule-requests-card">
        <div className="requests-card-header">
          <Clock3 size={18} className="text-lime" />
          <div>
            <h4>Pending Trainer Availability Requests ({scheduleRequests.length})</h4>
            <p>Trainers requested schedule updates that require administrative approval before taking effect.</p>
          </div>
        </div>
        <div className="requests-list">
          {scheduleRequests.map((req) => (
            <div key={req._id} className="schedule-request-item">
              <div className="request-trainer-meta">
                <b>{req.trainer?.fullName}</b>
                <span className="member-id-capsule">{req.trainer?.trainerId}</span>
                <span className="request-day-tag">{req.dayOfWeek?.toUpperCase()}</span>
              </div>
              <div className="request-timing-meta">
                <span className="request-time-pill">
                  <Clock3 size={12} /> {displayClock(req.startTime)} – {displayClock(req.endTime)}
                </span>
                {req.breakStartTime && (
                  <small className="request-break-text">Break: {displayClock(req.breakStartTime)} – {displayClock(req.breakEndTime)}</small>
                )}
                {req.reason && <p className="request-reason-text">"{req.reason}"</p>}
              </div>
              <div className="request-action-btns">
                <button
                  type="button"
                  className="lime-btn btn-sm"
                  disabled={busy}
                  onClick={() => handleApproveScheduleRequest(req._id)}
                >
                  <Check size={13} /> Approve & Apply
                </button>
                <button
                  type="button"
                  className="outline-btn btn-sm btn-destructive"
                  disabled={busy}
                  onClick={() => handleRejectScheduleRequest(req._id)}
                >
                  <X size={13} /> Decline
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    )}
    {paymentMetrics && <section className="payment-summary-grid">
      <article><span>Total collected</span><strong>{valueText(paymentMetrics.collected, 'amount')}</strong><small>{visible.length} transactions shown</small></article>
      <article><span>UPI / Card</span><strong>{valueText(paymentMetrics.upiCard, 'amount')}</strong><small>Completed UPI &amp; card payments</small></article>
      <article><span>Cash</span><strong>{valueText(paymentMetrics.cash, 'amount')}</strong><small>Completed counter payments</small></article>
      <article><span>Refunded</span><strong>{valueText(paymentMetrics.refunded, 'amount')}</strong><small>Refunded transaction value</small></article>
    </section>}
    {summary && section === 'reports' && <section className="report-summary">{summaryItems(summary).map(item => <article key={item.key}><span>{label(item.label)}</span><strong>{valueText(item.value, item.key)}</strong></article>)}</section>}
    {action && <div className="operation-modal" role="dialog" aria-modal="true" aria-label={action.title}>
      <form className={`registration-form operation-form ${trainerForm ? 'trainer-operation-form' : ''}`} onSubmit={submit}>
        <div className="operation-form-head">
          <div>
            <span>{trainerForm ? 'TRAINER PROFILE' : action.title?.includes('Schedule') ? 'SCHEDULE REQUEST' : 'MANAGEMENT ACTION'}</span>
            <h2>{action.title}</h2>
          </div>
          <button
            type="button"
            className="operation-modal-close"
            onClick={() => { setAction(null); setError(''); }}
            title="Cancel and Close"
            aria-label="Close dialog"
          >
            <X size={18} />
          </button>
          {trainerForm && <p>Complete the trainer’s profile, login access and preferred schedule.</p>}
        </div>
        <div className="operation-form-scroll-body">
          {error && <p role="alert" className="error-message">{error}</p>}
          {!action.fields.length && <p>Confirm this action. It will be recorded against your account.</p>}
          <div className="form-grid">{action.fields.map(f => <Fragment key={f.name}>
            {trainerForm && trainerSectionTitles[f.name] && <div className="trainer-form-section"><h3>{trainerSectionTitles[f.name][0]}</h3><p>{trainerSectionTitles[f.name][1]}</p></div>}
            <label className={`operation-field field-${f.name} ${['days', 'checks', 'checkbox'].includes(f.type) ? 'full-width' : ''} ${f.type === 'checkbox' ? 'operation-checkbox-field' : ''}`}>{f.label}
              {f.type === 'sessions' ? <div className="session-inputs">
                {(values.sessions || []).map((session, index) => <div className="session-row" key={index}>
                  {['name', 'startTime', 'endTime'].map(key => <input key={key} aria-label={`Session ${index + 1} ${label(key)}`} required type={key === 'name' ? 'text' : 'time'} value={session[key] || ''} onChange={e => setValues({ ...values, sessions: values.sessions.map((current, i) => i === index ? { ...current, [key]: e.target.value } : current) })} />)}
                  <button type="button" className="outline-btn" onClick={() => setValues({ ...values, sessions: values.sessions.filter((_, i) => i !== index) })}>Remove session</button>
                </div>)}
                <button type="button" className="outline-btn" onClick={() => setValues({ ...values, sessions: [...(values.sessions || []), { name: '', startTime: '', endTime: '' }] })}>Add session</button>
              </div> : f.type === 'readonly' ? <input type="text" readOnly value={values[f.name] ?? ''} style={{ opacity: 0.85, cursor: 'default' }} /> : f.type === 'select' || choices[f.type] ? <select required={f.options !== true} value={values[f.name] || ''} onChange={e => changeField(f, e.target.value)}>
                <option value="">Select {f.label}</option>{(choices[f.type] || f.options || []).map(option => typeof option === 'string' ? <option key={option} value={option}>{label(option)}</option> :
                  <option key={option._id} value={option._id}>{choiceText(option, f.type)}</option>)}
              </select> : f.type === 'days' || f.type === 'checks' ? <div className="day-options">{(f.type === 'days' ? days : f.options).map(d => <label key={d}><input type="checkbox" checked={(values[f.name] || []).includes(d)} onChange={e => setValues({ ...values, [f.name]: e.target.checked ? [...(values[f.name] || []), d] : values[f.name].filter(x => x !== d) })} />{label(d)}</label>)}</div> :
                <input type={['optional', 'list'].includes(f.type) || ['members', 'trainers', 'slots', 'plans', 'memberships'].includes(f.type) ? 'text' : f.type}
                  required={!f.optional && !['optional', 'checkbox'].includes(f.type)} min={f.type === 'number' ? 0 : undefined} step={f.type === 'number' ? 'any' : undefined}
                  minLength={f.type === 'password' ? section === 'users' ? 12 : 8 : undefined} maxLength={f.type === 'password' ? 72 : undefined}
                  checked={f.type === 'checkbox' ? Boolean(values[f.name]) : undefined} value={f.type === 'checkbox' ? undefined : values[f.name] ?? ''}
                  onChange={e => changeField(f, f.type === 'checkbox' ? e.target.checked : e.target.value)} />}</label></Fragment>)}</div>
          {action.url === '/attendance/manual-checkin' && values.memberId && <div className={`member-slot-preview ${memberSlot === null ? 'missing' : ''}`}>
            <span>Assigned gym time</span>
            {slotLoading ? <strong>Checking member slot…</strong> : memberSlot?.timeSlot
              ? <><strong>Daily · {displayClock(memberSlot.timeSlot.startTime)} – {displayClock(memberSlot.timeSlot.endTime)}</strong><small>{memberSlot.timeSlot.name}</small></>
              : <><strong>No active time slot assigned</strong><small>Assign a slot before checking this member in.</small></>}
          </div>}
        </div>
        <div className="form-actions operation-form-actions">
          <button type="button" className="outline-btn modal-cancel-btn" disabled={busy} onClick={() => { setAction(null); setError(''); }}>Cancel</button>
          <button className="lime-btn modal-confirm-btn" disabled={busy || optionsLoading}>{busy ? 'Saving…' : optionsLoading ? 'Loading…' : 'Confirm'}</button>
        </div>
      </form>
    </div>}
    {details && (
      <MemberProfileModal
        member={details}
        onClose={() => setDetails(null)}
        onUpdate={(updated) => {
          setDetails(updated);
          setRevision(v => v + 1);
        }}
      />
    )}
    {planMember && (
      <MemberPlanModal
        member={planMember}
        onClose={() => setPlanMember(null)}
        onViewFullProfile={(m) => {
          setPlanMember(null);
          openMemberProfile(m);
        }}
      />
    )}
    {fingerprintMember && (
      <MemberFingerprintModal
        member={fingerprintMember}
        user={user}
        onClose={() => setFingerprintMember(null)}
        onUpdated={() => setRevision(v => v + 1)}
      />
    )}
    {receipt && (
      <PaymentReceipt
        payment={receipt}
        onClose={() => setReceipt(null)}
        onPaymentUpdate={(updated) => {
          setRows((prev) => prev.map((r) => (r._id === updated._id ? { ...r, ...updated } : r)));
          setReceipt(updated);
        }}
      />
    )}
    <AttendancePopup popup={attendancePopup} onClose={() => setAttendancePopup(null)} />
    {section === 'attendance' && (
      <div className="attendance-luxury-segmented-bar">
        <div className="attendance-segmented-tabs">
          <button
            type="button"
            className={`luxury-tab-item ${attendanceTab === 'all' ? 'active' : ''}`}
            onClick={() => { setAttendanceTab('all'); setPage(1); }}
          >
            <span>All Attendance Records</span>
            <span className="tab-pill-badge">{rows.length}</span>
          </button>
          <button
            type="button"
            className={`luxury-tab-item live-pulse ${attendanceTab === 'active' ? 'active' : ''}`}
            onClick={() => { setAttendanceTab('active'); setPage(1); }}
          >
            <span className="beacon-ping" />
            <span>Currently Active in Studio</span>
            <span className="tab-pill-badge live">
              {rows.filter(r => Boolean(r.sessionOpen || (!r.checkOutTime && r.attendanceStatus === 'present'))).length}
            </span>
          </button>
        </div>

        <div className="attendance-session-meter">
          <div className="session-pill morning">
            <span className="session-pill-dot" />
            <span className="session-pill-label">Morning</span>
            <span className="session-pill-val">{rows.filter(r => (r.sessionName || '').toLowerCase() === 'morning').length}</span>
          </div>
          <div className="session-pill afternoon">
            <span className="session-pill-dot" />
            <span className="session-pill-label">Afternoon</span>
            <span className="session-pill-val">{rows.filter(r => (r.sessionName || '').toLowerCase() === 'afternoon').length}</span>
          </div>
          <div className="session-pill evening">
            <span className="session-pill-dot" />
            <span className="session-pill-label">Evening</span>
            <span className="session-pill-val">{rows.filter(r => (r.sessionName || '').toLowerCase() === 'evening').length}</span>
          </div>
        </div>
      </div>
    )}
    {loading ? (
      <TableSkeleton rows={8} cols={columns.length + (showActions ? 1 : 0)} showHeader={false} />
    ) : user.role === 'member' && section === 'profile' ? (
      <MemberProfileShowcase
        member={visible[0] || user?.profile}
        onEdit={() => begin('Edit profile', 'put', definition.url, definition.edit, visible[0] || user?.profile)}
        onBiometrics={() => nav('/member/biometrics')}
      />
    ) : user.role === 'member' && section === 'coach' ? (
      <MemberCoachShowcase
        allocation={visible[0]}
        onExplorePlans={() => nav('/member/membership')}
      />
    ) : user.role === 'member' && section === 'schedule' ? (
      <MemberSlotShowcase
        allocation={visible[0]}
        onManageSlot={() => nav('/member/membership')}
      />
    ) : user.role === 'member' && section === 'notifications' ? (
      <MemberNotificationsShowcase
        notifications={visible}
        onMarkRead={async (row) => {
          try {
            await api.patch(`/notifications/${row._id}/read`);
            setRevision(v => v + 1);
          } catch { }
        }}
      />
    ) : (
      <section className={`table-card ${section === 'reports' ? 'report-table-card' : ''} ${section === 'payments' ? 'payments-table-card' : ''} ${section === 'attendance' ? 'attendance-table-card' : ''} ${['membership', 'memberships'].includes(section) ? 'membership-table-card' : ''} ${user.role}-table-card`}>
        <div className="table-scroll" ref={tableScrollRef}>
          <table className={`${section}-table ${user.role}-table`}>
            <thead>
              <tr>
                {columns.map(key => <th key={key} className={`col-${key}`}>{label(key, section)}</th>)}
                {showActions && <th className="col-actions">Actions</th>}
              </tr>
              <tr className="table-filter-row">
                {columns.map(key => {
                  if (dateFilterCols.has(key)) {
                    return (
                      <th key={`${key}-filter`} className={`col-${key}`}>
                        <input
                          type="date"
                          className="th-filter-input"
                          value={columnFilters[key] || ''}
                          onChange={e => handleColumnFilterChange(key, e.target.value)}
                          aria-label={`Filter by ${label(key, section)}`}
                        />
                      </th>
                    );
                  }
                  if (key === 'pendingAmount') {
                    return (
                      <th key={`${key}-filter`} className={`col-${key}`}>
                        <select
                          className="th-filter-select"
                          value={columnFilters[key] || 'all'}
                          onChange={e => handleColumnFilterChange(key, e.target.value)}
                          aria-label={`Filter by ${label(key, section)}`}
                        >
                          <option value="all">All</option>
                          <option value="due">Due (&gt; ₹0)</option>
                          <option value="paid">Cleared (₹0)</option>
                        </select>
                      </th>
                    );
                  }
                  if (selectFilterCols.has(key)) {
                    const opts = [...new Set(rows.map(r => String(r[key] ?? '').trim()).filter(Boolean))];
                    return (
                      <th key={`${key}-filter`} className={`col-${key}`}>
                        <select
                          className="th-filter-select"
                          value={columnFilters[key] || 'all'}
                          onChange={e => handleColumnFilterChange(key, e.target.value)}
                          aria-label={`Filter by ${label(key, section)}`}
                        >
                          <option value="all">All</option>
                          {opts.map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      </th>
                    );
                  }
                  return (
                    <th key={`${key}-filter`} className={`col-${key}`}>
                      <input
                        type="search"
                        className="th-filter-input"
                        placeholder={`Filter ${label(key, section).toLowerCase()}...`}
                        value={columnFilters[key] || ''}
                        onChange={e => handleColumnFilterChange(key, e.target.value)}
                        aria-label={`Filter by ${label(key, section)}`}
                      />
                    </th>
                  );
                })}
                {showActions && (
                  <th className="col-actions">
                    {Object.keys(columnFilters).length > 0 && (
                      <button
                        type="button"
                        className="th-filter-clear"
                        onClick={() => setColumnFilters({})}
                      >
                        Clear
                      </button>
                    )}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {displayedRows.length ? displayedRows.map((row, i) => (
                <tr key={row._id || row.slotId || i}>
                  {columns.map(key => <td key={key} className={`col-${key}`}>{renderCell(row, key)}</td>)}
                  {showActions && (
                    <td className="col-actions">
                      <div className="row-actions">
                        <ActionMenu actions={rowActions(row)} />
                      </div>
                    </td>
                  )}
                </tr>
              )) : (
                <tr>
                  <td className="empty-table" colSpan={columns.length + (showActions ? 1 : 0)}>No records found for the selected filters.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>)}
    {(pagination || totalPages > 1) && <div className="form-actions"><button className="outline-btn" disabled={currentPage <= 1} onClick={() => setPage(v => Math.max(1, v - 1))}>Previous</button><span>Page {currentPage} of {totalPages} • {totalRecords} records</span><button className="outline-btn" disabled={currentPage >= totalPages} onClick={() => setPage(v => Math.min(totalPages, v + 1))}>Next</button></div>}
  </div>;
}

function ActionMenu({ actions = [] }) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, right: 0, dropUp: false });
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e) => {
      if (
        triggerRef.current?.contains(e.target) ||
        menuRef.current?.contains(e.target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onEsc = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => setOpen(false);

    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  const items = actions.filter(Boolean);
  if (!items.length) return null;
  if (items.length === 1) return items[0];

  const handleToggle = () => {
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const tableBox = triggerRef.current.closest('.table-card, .table-wrap, table');
      const tableRect = tableBox?.getBoundingClientRect();
      const estimatedHeight = Math.max(260, items.length * 48 + 40);
      const spaceBelowViewport = window.innerHeight - rect.bottom;
      const spaceBelowTable = tableRect ? tableRect.bottom - rect.bottom : spaceBelowViewport;
      const shouldDropUp =
        (spaceBelowViewport < estimatedHeight || spaceBelowTable < 140) &&
        rect.top > 180;
      setMenuPos({
        top: shouldDropUp ? rect.top - 6 : rect.bottom + 6,
        right: Math.max(12, window.innerWidth - rect.right),
        dropUp: shouldDropUp,
      });
    }
    setOpen((v) => !v);
  };

  return (
    <div className="action-dropdown" ref={triggerRef}>
      <button
        type="button"
        className={`action-dropdown-trigger${open ? ' open' : ''}`}
        onClick={handleToggle}
        aria-expanded={open}
      >
        <span>Actions</span>
        <ChevronDown size={14} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className={`luxury-action-menu${menuPos.dropUp ? ' drop-up' : ''}`}
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              right: `${menuPos.right}px`,
              transform: menuPos.dropUp ? 'translateY(-100%)' : 'none',
            }}
            onClick={() => setOpen(false)}
          >
            {items}
          </div>,
          document.body
        )}
    </div>
  );
}

function MemberProfileShowcase({ member, onEdit, onBiometrics }) {
  if (!member) return null;
  const height = Number(member.height) || 0;
  const weight = Number(member.weight) || 0;
  let bmi = null;
  let bmiCategory = '—';
  if (height > 0 && weight > 0) {
    const val = weight / ((height / 100) * (height / 100));
    bmi = val.toFixed(1);
    if (val < 18.5) bmiCategory = 'Underweight';
    else if (val <= 24.9) bmiCategory = 'Healthy Weight';
    else if (val <= 29.9) bmiCategory = 'Overweight';
    else bmiCategory = 'Obese';
  }

  const goal = (member.fitnessGoal || 'general_fitness').replaceAll('_', ' ');

  const [showDpLightbox, setShowDpLightbox] = useState(false);

  return (
    <div className="member-profile-showcase">
      <div className="member-showcase-card profile-hero-card">
        <div className="profile-hero-left">
          <div className="profile-avatar-aura">
            {member.profilePicture ? (
              <img
                src={member.profilePicture}
                alt={member.fullName || 'Member'}
                className="profile-hero-img dp-clickable-avatar"
                title="Click to view full photo"
                onClick={() => setShowDpLightbox(true)}
              />
            ) : (
              <div className="profile-hero-initials">{member.avatarInitials || member.fullName?.[0] || 'M'}</div>
            )}
          </div>
          <div className="profile-hero-meta">
            <div className="profile-name-row">
              <h2>{member.fullName || 'Member Profile'}</h2>
              <span className="member-id-pill"><Award size={13} /> {member.memberId || 'GYM MEMBER'}</span>
            </div>
            <p className="profile-subtitle">Vino Fitness Studio · Active Athlete Pass</p>
            <div className="profile-badge-row">
              <span className={`luxury-status-pill ${member.membershipStatus || 'active'}`}>
                <span className="status-dot" />
                <span>{member.membershipStatus || 'active'}</span>
              </span>
              <span className="profile-tier-badge">
                <Sparkles size={12} /> {member.latestMembership?.membershipPlan?.name || 'Studio Member'}
              </span>
            </div>
          </div>
        </div>
        <div className="profile-hero-actions">
          <button type="button" className="lime-btn" onClick={onEdit}>
            <Edit3 size={15} />
            <span>Edit Profile</span>
          </button>
          <button type="button" className="outline-btn" onClick={onBiometrics}>
            <Fingerprint size={15} />
            <span>Biometric ID</span>
          </button>
        </div>
      </div>

      <div className="profile-metrics-grid">
        <div className="profile-metric-tile">
          <div className="metric-head">
            <HeartPulse size={16} className="text-lime" />
            <span>BODY METRICS</span>
          </div>
          <div className="metric-body-duo">
            <div>
              <strong>{height || '—'}</strong>
              <small>Height (cm)</small>
            </div>
            <div className="metric-sep" />
            <div>
              <strong>{weight || '—'}</strong>
              <small>Weight (kg)</small>
            </div>
          </div>
        </div>

        <div className="profile-metric-tile">
          <div className="metric-head">
            <Flame size={16} className="text-lime" />
            <span>BODY MASS INDEX</span>
          </div>
          <div className="metric-bmi-body">
            <strong>{bmi || '—'}</strong>
            <span className={`bmi-tag ${bmiCategory.toLowerCase().replace(/\s+/g, '-')}`}>
              {bmiCategory}
            </span>
          </div>
        </div>

        <div className="profile-metric-tile">
          <div className="metric-head">
            <Dumbbell size={16} className="text-lime" />
            <span>FITNESS TARGET</span>
          </div>
          <div className="metric-goal-body">
            <strong>{goal.toUpperCase()}</strong>
            <small>Personal Training Focus</small>
          </div>
        </div>
      </div>

      <div className="profile-info-sections">
        <div className="profile-info-card">
          <div className="info-card-head">
            <User size={16} className="text-lime" />
            <h4>Contact Details</h4>
          </div>
          <div className="info-rows">
            <div className="info-row">
              <span className="info-label"><Phone size={13} /> Mobile</span>
              <span className="info-val">{member.mobileNumber || 'Not provided'}</span>
            </div>
            <div className="info-row">
              <span className="info-label"><MapPin size={13} /> Address</span>
              <span className="info-val">{member.address || 'Studio Registered Address'}</span>
            </div>
          </div>
        </div>

        <div className="profile-info-card">
          <div className="info-card-head">
            <ShieldCheck size={16} className="text-lime" />
            <h4>Emergency Contact</h4>
          </div>
          <div className="info-rows">
            <div className="info-row">
              <span className="info-label"><User size={13} /> Contact Name</span>
              <span className="info-val">{member.emergencyContactName || 'Not recorded'}</span>
            </div>
            <div className="info-row">
              <span className="info-label"><Phone size={13} /> Emergency Phone</span>
              <span className="info-val">{member.emergencyContactPhone || 'Not recorded'}</span>
            </div>
          </div>
        </div>
      </div>
      <AvatarLightbox
        src={showDpLightbox ? member.profilePicture : null}
        title={member.fullName || 'Member Profile'}
        subtitle={member.memberId || 'Profile Picture'}
        onClose={() => setShowDpLightbox(false)}
      />
    </div>
  );
}

function MemberCoachShowcase({ allocation, onExplorePlans }) {
  const trainer = allocation?.trainer;

  if (!allocation || !trainer) {
    return (
      <div className="member-showcase-card coach-empty-card">
        <div className="coach-empty-icon-aura">
          <Dumbbell size={36} className="coach-glow-icon" />
        </div>
        <div className="coach-empty-content">
          <span className="coach-badge-label">VINO FITNESS STUDIO · PERSONAL COACHING</span>
          <h3>1-on-1 Certified Personal Trainer</h3>
          <p>
            You currently do not have a dedicated personal coach allocated. Enhance your workout progression, learn biomechanically optimal lifting techniques, and get personalized nutrition plans with our certified trainers.
          </p>
          <div className="coach-perks-row">
            <div className="perk-chip"><Check size={13} /> Progressive Overload Programs</div>
            <div className="perk-chip"><Check size={13} /> Biomechanical Form Checks</div>
            <div className="perk-chip"><Check size={13} /> Caloric &amp; Macro Nutrition</div>
          </div>
          <div className="coach-cta-row">
            <button type="button" className="lime-btn" onClick={onExplorePlans}>
              <CreditCard size={15} />
              <span>Explore Plans with Personal Trainer</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="member-showcase-card coach-active-card">
      <div className="coach-active-head">
        <div className="coach-avatar-aura">
          <div className="coach-avatar-initials">{trainer.fullName?.[0] || 'T'}</div>
        </div>
        <div className="coach-active-meta">
          <div className="coach-name-row">
            <h3>{trainer.fullName}</h3>
            <span className="luxury-status-pill active"><span className="status-dot" /><span>Assigned</span></span>
          </div>
          <p className="coach-spec"><Award size={14} className="text-lime" /> {trainer.specialization || 'Certified Strength Coach'}</p>
          <div className="coach-stats-line">
            <span><strong>{trainer.experience || '3+'}</strong> years experience</span>
            <span className="meta-sep">•</span>
            <span>Trainer ID: <strong>{trainer.trainerId || 'TR001'}</strong></span>
          </div>
        </div>
      </div>
      <div className="coach-schedule-info">
        <div className="info-item">
          <span>ASSIGNMENT DATE</span>
          <strong>{allocation.startDate ? new Date(allocation.startDate).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : 'Active'}</strong>
        </div>
        <div className="info-item">
          <span>STATUS</span>
          <strong className="text-lime">Active Coaching Pass</strong>
        </div>
      </div>
      <AvatarLightbox
        src={showDpLightbox ? member.profilePicture : null}
        title={member.fullName || 'Member Profile'}
        subtitle={member.memberId || 'Profile Picture'}
        onClose={() => setShowDpLightbox(false)}
      />
    </div>
  );
}

function MemberSlotShowcase({ allocation, onManageSlot }) {
  const slot = allocation?.timeSlot;

  if (!allocation || !slot) {
    return (
      <div className="member-showcase-card slot-empty-card">
        <div className="slot-empty-icon-aura">
          <Clock size={36} className="slot-glow-icon" />
        </div>
        <div className="slot-empty-content">
          <span className="slot-badge-label">STUDIO SESSION RESERVATION</span>
          <h3>No Dedicated Time Slot Assigned</h3>
          <p>
            You haven't reserved your daily studio workout time slot yet. Reserving a dedicated slot ensures guaranteed access to the weight training floor and turnstile punch entry.
          </p>
          <div className="slot-timings-grid">
            <div className="timing-box">
              <span className="timing-title">Morning Early</span>
              <strong>05:00 AM – 07:00 AM</strong>
            </div>
            <div className="timing-box">
              <span className="timing-title">Morning Peak</span>
              <strong>07:00 AM – 09:30 AM</strong>
            </div>
            <div className="timing-box">
              <span className="timing-title">Evening Primetime</span>
              <strong>05:00 PM – 09:30 PM</strong>
            </div>
          </div>
          <div className="slot-cta-row">
            <button type="button" className="lime-btn" onClick={onManageSlot}>
              <Clock size={15} />
              <span>Select Time Slot in My Membership</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="member-showcase-card slot-active-card">
      <div className="slot-active-badge">
        <span className="slot-badge-dot" />
        <span>RESERVED DAILY GYM ACCESS</span>
      </div>
      <div className="slot-time-hero">
        <Clock size={28} className="text-lime" />
        <div className="slot-time-val">
          <h2>{displayClock(slot.startTime)} – {displayClock(slot.endTime)}</h2>
          <p>{slot.name || 'Assigned Daily Slot'} · Daily Recurring Access</p>
        </div>
      </div>
      <div className="slot-details-grid">
        <div className="slot-detail-box">
          <span>VALIDITY</span>
          <strong>Daily on All Open Gym Days</strong>
        </div>
        <div className="slot-detail-box">
          <span>TURNSTILE CHECK-IN</span>
          <strong className="text-lime">Biometric Touchless Scanner</strong>
        </div>
        <div className="slot-detail-box">
          <span>ENTRY WINDOW</span>
          <strong>15 Mins Before Slot Time</strong>
        </div>
      </div>
      <div className="slot-actions-bar">
        <button type="button" className="outline-btn" onClick={onManageSlot}>
          <SlidersHorizontal size={14} />
          <span>Switch or Change Slot in Membership</span>
        </button>
      </div>
      <AvatarLightbox
        src={showDpLightbox ? member.profilePicture : null}
        title={member.fullName || 'Member Profile'}
        subtitle={member.memberId || 'Profile Picture'}
        onClose={() => setShowDpLightbox(false)}
      />
    </div>
  );
}

function MemberNotificationsShowcase({ notifications = [], onMarkRead }) {
  if (!notifications.length) {
    return (
      <div className="member-showcase-card notifications-empty-card">
        <div className="notif-empty-icon-aura">
          <CheckCircle2 size={36} className="text-lime" />
        </div>
        <h3>All Caught Up</h3>
        <p>You have no pending studio notifications. Reminders regarding renewals, payments, and studio hours will appear here.</p>
      </div>
    );
  }

  return (
    <div className="member-notifications-container">
      {notifications.map((n) => (
        <div key={n._id} className={`member-notification-card ${!n.isRead ? 'unread' : 'read'}`}>
          <div className="notif-card-icon">
            <Bell size={18} className={!n.isRead ? 'text-lime' : 'text-muted'} />
          </div>
          <div className="notif-card-content">
            <div className="notif-card-head">
              <h4>{n.title || 'Studio Notification'}</h4>
              <span className="notif-card-date">
                {n.createdAt ? new Date(n.createdAt).toLocaleDateString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
              </span>
            </div>
            <p className="notif-card-message">{n.message}</p>
          </div>
          <div className="notif-card-action">
            {!n.isRead ? (
              <button
                type="button"
                className="outline-btn notif-read-btn"
                onClick={() => onMarkRead(n)}
                title="Mark as read"
              >
                <Check size={14} />
                <span>Mark read</span>
              </button>
            ) : (
              <span className="notif-read-badge">Read</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
function localInput(value) {
  if (!value) return '';
  const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
