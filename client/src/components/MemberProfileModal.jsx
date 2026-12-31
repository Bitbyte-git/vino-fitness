import { useState, useEffect, useRef } from 'react';
import AvatarLightbox from './AvatarLightbox';
import { compressImageIfNeeded } from '../utils/imageCompression';
import {
  Activity,
  CalendarDays,
  HeartPulse,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  UserRound,
  X,
  Camera,
  Loader2,
  CreditCard,
  ArrowRight,
  Clock,
  AlertTriangle,
  Edit3,
  Check,
  Save,
  RotateCcw,
  Target,
} from 'lucide-react';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';

const text = value => value === undefined || value === null || value === '' ? 'Not provided' : String(value).replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase());
const date = value => value ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(new Date(value)) : 'Not provided';
const initials = name => String(name || 'Member').split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();

const formatDateInput = (val) => {
  if (!val) return '';
  try {
    const d = new Date(val);
    if (isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
  } catch {
    return '';
  }
};

const Info = ({ icon: Icon, label, value }) => (
  <div className="profile-info-card">
    <div className="profile-info-icon-wrap">
      <Icon size={15} />
    </div>
    <div className="profile-info-content">
      <small className="profile-info-label">{label}</small>
      <strong className="profile-info-value">{value}</strong>
    </div>
  </div>
);

const computeClampedEndDate = (startStr, durationMonths) => {
  if (!startStr || !durationMonths) return null;
  const d = new Date(`${startStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return null;
  const targetMonth = d.getMonth() + Number(durationMonths);
  const res = new Date(d.getFullYear(), targetMonth, d.getDate());
  const expectedMonth = ((targetMonth % 12) + 12) % 12;
  if (res.getMonth() !== expectedMonth) {
    return new Date(d.getFullYear(), targetMonth + 1, 0);
  }
  return res;
};

export default function MemberProfileModal({ member, onClose, onUpdate }) {
  const { user } = useAuth();
  const canEdit = user?.role === 'admin' || user?.role === 'reception';

  const [currentMember, setCurrentMember] = useState(member);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState(false);

  const account = currentMember.user || {};
  const active = currentMember.membershipStatus === 'active' && account.isActive !== false;
  const [profilePic, setProfilePic] = useState(currentMember.profilePicture);
  const [showDpLightbox, setShowDpLightbox] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [membership, setMembership] = useState(currentMember.latestMembership || null);
  const [loadingMembership, setLoadingMembership] = useState(!currentMember.latestMembership);
  const [showPayForm, setShowPayForm] = useState(false);
  const [paySaving, setPaySaving] = useState(false);
  const [payError, setPayError] = useState('');
  const [paySuccess, setPaySuccess] = useState('');
  const [payForm, setPayForm] = useState({
    paymentMethod: 'cash',
    amount: '',
    discountAmount: '0',
    discountReason: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    notes: '',
    cashReceived: false,
  });
  const [editingStartDate, setEditingStartDate] = useState(false);
  const [startDateInput, setStartDateInput] = useState('');
  const [savingStartDate, setSavingStartDate] = useState(false);
  const [startDateError, setStartDateError] = useState('');
  const [startDateSuccess, setStartDateSuccess] = useState('');
  const fileInputRef = useRef(null);
  const modalRef = useRef(null);

  // Form State for Admin Editing
  const [formData, setFormData] = useState({
    fullName: currentMember.fullName || '',
    mobileNumber: currentMember.mobileNumber || '',
    email: account.email || currentMember.email || '',
    dateOfBirth: formatDateInput(currentMember.dateOfBirth),
    gender: currentMember.gender || 'male',
    address: currentMember.address || '',
    emergencyContactName: currentMember.emergencyContactName || '',
    emergencyContactPhone: currentMember.emergencyContactPhone || '',
    height: currentMember.height || '',
    weight: currentMember.weight || '',
    fitnessGoal: currentMember.fitnessGoal || 'general_fitness',
    exerciseExperience: currentMember.exerciseExperience || 'beginner',
    registrationStatus: currentMember.registrationStatus || 'active',
    membershipStatus: currentMember.membershipStatus || 'active',
    healthNotes: currentMember.healthNotes || '',
    physicalLimitations: currentMember.physicalLimitations || '',
  });

  useEffect(() => {
    setCurrentMember(member);
    setProfilePic(member.profilePicture);
    setImgError(false);
    setFormData({
      fullName: member.fullName || '',
      mobileNumber: member.mobileNumber || '',
      email: member.user?.email || member.email || '',
      dateOfBirth: formatDateInput(member.dateOfBirth),
      gender: member.gender || 'male',
      address: member.address || '',
      emergencyContactName: member.emergencyContactName || '',
      emergencyContactPhone: member.emergencyContactPhone || '',
      height: member.height || '',
      weight: member.weight || '',
      fitnessGoal: member.fitnessGoal || 'general_fitness',
      exerciseExperience: member.exerciseExperience || 'beginner',
      registrationStatus: member.registrationStatus || 'active',
      membershipStatus: member.membershipStatus || 'active',
      healthNotes: member.healthNotes || '',
      physicalLimitations: member.physicalLimitations || '',
    });
  }, [member]);

  useEffect(() => {
    if (currentMember.latestMembership) {
      setMembership(currentMember.latestMembership);
      setLoadingMembership(false);
      return;
    }
    const memberId = currentMember._id || currentMember.id;
    if (!memberId) {
      setLoadingMembership(false);
      return;
    }
    let isMounted = true;
    api
      .get(`/memberships/history/${memberId}`)
      .then((res) => {
        if (!isMounted) return;
        const list = res.data?.data || [];
        setMembership(list[0] || null);
      })
      .catch(() => { })
      .finally(() => {
        if (isMounted) setLoadingMembership(false);
      });
    return () => {
      isMounted = false;
    };
  }, [currentMember._id, currentMember.id, currentMember.latestMembership]);

  const now = new Date();
  const endDate = membership?.endDate ? new Date(membership.endDate) : null;
  const isExpired = membership
    ? membership.status === 'expired' || (endDate && endDate < now)
    : false;

  let daysInfo = '';
  if (endDate && !isNaN(endDate.getTime())) {
    const diffMs = endDate.getTime() - now.getTime();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    if (diffDays > 0) {
      daysInfo = `${diffDays} day${diffDays === 1 ? '' : 's'} remaining`;
    } else if (diffDays === 0) {
      daysInfo = 'Expires today';
    } else {
      daysInfo = `Expired ${Math.abs(diffDays)} day${Math.abs(diffDays) === 1 ? '' : 's'} ago`;
    }
  }

  const planName =
    membership?.membershipPlan?.name || membership?.planName || 'Membership Plan';
  const planDuration = membership?.membershipPlan?.duration
    ? `${membership.membershipPlan.duration} ${membership.membershipPlan.durationUnit || 'Months'
    }`
    : '';

  const handlePhotoUpload = async (e) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    setUploading(true);
    setUploadError('');
    try {
      const file = await compressImageIfNeeded(rawFile);
      const formDataUpload = new FormData();
      formDataUpload.append('avatar', file);
      const res = await api.post(`/members/${currentMember._id}/avatar`, formDataUpload, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const updatedPic = res.data?.data?.profilePicture;
      if (updatedPic) {
        setProfilePic(updatedPic);
        const updated = { ...currentMember, profilePicture: updatedPic };
        setCurrentMember(updated);
        onUpdate?.(updated);
      }
    } catch (err) {
      setUploadError(err.response?.data?.error || err.message || 'Failed to upload photo');
    } finally {
      setUploading(false);
    }
  };

  const handleInputChange = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaveError('');
    setSaveSuccess(false);

    try {
      const memberId = currentMember._id || currentMember.id;
      const payload = {
        fullName: formData.fullName.trim(),
        mobileNumber: formData.mobileNumber.trim(),
        gender: formData.gender,
        address: formData.address.trim(),
        emergencyContactName: formData.emergencyContactName.trim(),
        emergencyContactPhone: formData.emergencyContactPhone.trim(),
        height: formData.height ? Number(formData.height) : undefined,
        weight: formData.weight ? Number(formData.weight) : undefined,
        fitnessGoal: formData.fitnessGoal,
        exerciseExperience: formData.exerciseExperience,
        healthNotes: formData.healthNotes?.trim() || '',
        physicalLimitations: formData.physicalLimitations?.trim() || '',
      };
      if (formData.dateOfBirth) {
        payload.dateOfBirth = formData.dateOfBirth;
      }
      if (user?.role === 'admin' && formData.registrationStatus) {
        payload.registrationStatus = formData.registrationStatus;
      }

      const res = await api.put(`/members/${memberId}`, payload);
      const updated = res.data?.data || { ...currentMember, ...payload };
      setCurrentMember(updated);
      setSaveSuccess(true);
      setTimeout(() => {
        setIsEditing(false);
        setSaveSuccess(false);
      }, 700);
      onUpdate?.(updated);
    } catch (err) {
      setSaveError(err.response?.data?.error || 'Failed to update member profile');
    } finally {
      setSaving(false);
    }
  };

  const heightNum = Number(currentMember.height) || 0;
  const weightNum = Number(currentMember.weight) || 0;
  let bmiValue = null;
  let bmiCategory = '';
  if (heightNum > 0 && weightNum > 0) {
    const val = weightNum / ((heightNum / 100) * (heightNum / 100));
    bmiValue = val.toFixed(1);
    if (val < 18.5) bmiCategory = 'Underweight';
    else if (val <= 24.9) bmiCategory = 'Healthy';
    else if (val <= 29.9) bmiCategory = 'Overweight';
    else bmiCategory = 'Obese';
  }

  return (
    <div
      className="member-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`${currentMember.fullName} member profile`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <article ref={modalRef} className="member-profile-modal" style={{ maxWidth: '580px', width: 'min(580px, 94vw)', colorScheme: 'dark' }}>
        {/* Header Hero */}
        <header className="member-profile-hero">
          <button
            className="member-modal-close"
            onClick={onClose}
            aria-label="Close member profile"
            disabled={saving}
          >
            <X size={18} />
          </button>

          <div className="member-profile-avatar-wrap">
            {profilePic && !imgError ? (
              <img
                src={profilePic}
                alt={currentMember.fullName}
                className="member-profile-avatar-img dp-clickable-avatar"
                title="Click to view full photo"
                onClick={() => setShowDpLightbox(true)}
                onError={() => setImgError(true)}
              />
            ) : (
              <div
                className="member-profile-avatar member-avatar-initials"
                style={{
                  background: 'linear-gradient(135deg, rgba(201, 255, 24, 0.18) 0%, rgba(18, 26, 20, 0.95) 100%)',
                  color: 'var(--lime, #c9ff18)',
                  border: '1px solid rgba(201, 255, 24, 0.28)',
                  boxShadow: 'inset 0 0 14px rgba(201, 255, 24, 0.08)',
                }}
              >
                {initials(currentMember.fullName)}
              </div>
            )}
            {canEdit && (
              <button
                type="button"
                className="member-profile-avatar-edit-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || saving}
                title="Upload / Change Member Photo"
                aria-label="Upload photo"
              >
                {uploading ? <Loader2 size={13} className="spin" /> : <Camera size={13} />}
              </button>
            )}
            <input
              type="file"
              ref={fileInputRef}
              onChange={handlePhotoUpload}
              accept="image/*"
              style={{ display: 'none' }}
            />
          </div>

          <div className="member-profile-identity">
            <span className="member-profile-tag">MEMBER PROFILE</span>
            <h2>{currentMember.fullName}</h2>
            <div className="member-profile-meta-chips">
              <span className="member-id-capsule">{currentMember.memberId || 'GYM-NEW'}</span>
              <span className="meta-sep">•</span>
              <span className="joined-date-text">Joined {date(currentMember.createdAt)}</span>
            </div>
            {uploadError && <small className="avatar-upload-err">{uploadError}</small>}
          </div>
        </header>
        {isEditing ? (
          /* ================= EDIT MODE (ADMIN / RECEPTION) ================= */
          <form className="member-profile-edit-form" onSubmit={handleSaveProfile}>
            <div className="member-edit-head-notice">
              <div className="edit-notice-badge">
                <Edit3 size={15} />
                <span>EDITING MEMBER DETAILS</span>
              </div>
              <p>Update member personal identity, emergency contacts, or fitness profile.</p>
            </div>

            {saveError && (
              <div className="alert-error profile-alert">
                <AlertTriangle size={15} />
                <span>{saveError}</span>
              </div>
            )}
            {saveSuccess && (
              <div className="alert-success profile-alert">
                <Check size={15} />
                <span>Profile details saved successfully!</span>
              </div>
            )}

            <div className="member-edit-form-grid">
              {/* Personal Identity */}
              <div className="member-form-section-title">
                <UserRound size={15} />
                <span>PERSONAL INFORMATION</span>
              </div>

              <label className="luxury-field-label">
                <span className="field-tag">FULL NAME *</span>
                <input
                  type="text"
                  required
                  value={formData.fullName}
                  onChange={(e) => handleInputChange('fullName', e.target.value)}
                  className="luxury-form-input"
                  placeholder="Enter full name"
                />
              </label>

              <label className="luxury-field-label">
                <span className="field-tag">MOBILE NUMBER *</span>
                <input
                  type="tel"
                  required
                  value={formData.mobileNumber}
                  onChange={(e) => handleInputChange('mobileNumber', e.target.value)}
                  className="luxury-form-input"
                  placeholder="10-digit mobile"
                />
              </label>

              <label className="luxury-field-label">
                <span className="field-tag">DATE OF BIRTH</span>
                <input
                  type="date"
                  value={formData.dateOfBirth}
                  onChange={(e) => handleInputChange('dateOfBirth', e.target.value)}
                  className="luxury-form-input"
                />
              </label>

              <label className="luxury-field-label">
                <span className="field-tag">GENDER</span>
                <select
                  value={formData.gender}
                  onChange={(e) => handleInputChange('gender', e.target.value)}
                  className="luxury-form-select"
                >
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label className="luxury-field-label full-width">
                <span className="field-tag">ADDRESS</span>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => handleInputChange('address', e.target.value)}
                  className="luxury-form-input"
                  placeholder="Residential address"
                />
              </label>

              {/* Body & Fitness Metrics */}
              <div className="member-form-section-title">
                <Activity size={15} />
                <span>BODY & FITNESS METRICS</span>
              </div>

              <label className="luxury-field-label">
                <span className="field-tag">HEIGHT (CM)</span>
                <input
                  type="number"
                  min="50"
                  max="260"
                  step="0.5"
                  value={formData.height}
                  onChange={(e) => handleInputChange('height', e.target.value)}
                  className="luxury-form-input"
                  placeholder="e.g. 175"
                />
              </label>

              <label className="luxury-field-label">
                <span className="field-tag">WEIGHT (KG)</span>
                <input
                  type="number"
                  min="20"
                  max="300"
                  step="0.5"
                  value={formData.weight}
                  onChange={(e) => handleInputChange('weight', e.target.value)}
                  className="luxury-form-input"
                  placeholder="e.g. 70"
                />
              </label>

              <label className="luxury-field-label">
                <span className="field-tag">FITNESS GOAL</span>
                <select
                  value={formData.fitnessGoal}
                  onChange={(e) => handleInputChange('fitnessGoal', e.target.value)}
                  className="luxury-form-select"
                >
                  <option value="general_fitness">General Fitness</option>
                  <option value="weight_loss">Weight Loss</option>
                  <option value="muscle_gain">Muscle Gain</option>
                  <option value="strength">Strength & Conditioning</option>
                  <option value="flexibility">Flexibility & Mobility</option>
                </select>
              </label>

              <label className="luxury-field-label">
                <span className="field-tag">EXERCISE EXPERIENCE</span>
                <select
                  value={formData.exerciseExperience}
                  onChange={(e) => handleInputChange('exerciseExperience', e.target.value)}
                  className="luxury-form-select"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                  <option value="not_applicable">Not Applicable</option>
                </select>
              </label>

              {/* Emergency Contact */}
              <div className="member-form-section-title">
                <ShieldCheck size={15} />
                <span>EMERGENCY CONTACT</span>
              </div>

              <label className="luxury-field-label">
                <span className="field-tag">CONTACT PERSON NAME</span>
                <input
                  type="text"
                  value={formData.emergencyContactName}
                  onChange={(e) => handleInputChange('emergencyContactName', e.target.value)}
                  className="luxury-form-input"
                  placeholder="Contact person"
                />
              </label>

              <label className="luxury-field-label">
                <span className="field-tag">EMERGENCY PHONE</span>
                <input
                  type="tel"
                  value={formData.emergencyContactPhone}
                  onChange={(e) => handleInputChange('emergencyContactPhone', e.target.value)}
                  className="luxury-form-input"
                  placeholder="Emergency contact phone"
                />
              </label>

              {/* Admin Registration Status */}
              {user?.role === 'admin' && (
                <>
                  <div className="member-form-section-title">
                    <ShieldCheck size={15} />
                    <span>ADMIN ACCOUNT STATUS</span>
                  </div>

                  <label className="luxury-field-label full-width">
                    <span className="field-tag">REGISTRATION STATUS</span>
                    <select
                      value={formData.registrationStatus}
                      onChange={(e) => handleInputChange('registrationStatus', e.target.value)}
                      className="luxury-form-select"
                    >
                      <option value="active">Active</option>
                      <option value="pending_registration">Pending Registration</option>
                      <option value="pending_payment">Pending Payment</option>
                      <option value="suspended">Suspended</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </label>
                </>
              )}

              {/* Health Notes */}
              <div className="member-form-section-title">
                <HeartPulse size={15} />
                <span>HEALTH & WELLNESS NOTES (OPTIONAL)</span>
              </div>

              <label className="luxury-field-label full-width">
                <span className="field-tag">MEDICAL CONDITIONS / HEALTH NOTES</span>
                <textarea
                  rows={2}
                  value={formData.healthNotes}
                  onChange={(e) => handleInputChange('healthNotes', e.target.value)}
                  className="luxury-form-textarea"
                  placeholder="Previous conditions, surgeries, or limitations..."
                />
              </label>
            </div>

            <footer className="member-profile-footer" style={{ position: 'relative', marginTop: 'auto' }}>
              <button
                type="button"
                className="outline-btn cancel-edit-btn"
                disabled={saving}
                onClick={() => {
                  setIsEditing(false);
                  setSaveError('');
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="lime-btn save-profile-btn"
                disabled={saving}
              >
                {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
                <span>{saving ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </footer>
          </form>
        ) : (
          /* ================= VIEW MODE ================= */
          <>
            {/* Body Metrics Grid */}
            <section className="member-profile-metrics">
              <div className="metric-box">
                <small>HEIGHT</small>
                <strong>{currentMember.height ? `${currentMember.height} cm` : '—'}</strong>
              </div>
              <div className="metric-box">
                <small>WEIGHT</small>
                <strong>{currentMember.weight ? `${currentMember.weight} kg` : '—'}</strong>
              </div>
              <div className="metric-box">
                <small>BODY BMI</small>
                <strong>{bmiValue ? `${bmiValue}  ${bmiCategory}` : '—'}</strong>
              </div>
              <div className="metric-box">
                <small>{user?.role === 'trainer' ? 'STUDIO STATUS' : 'EXPERIENCE'}</small>
                <strong>{user?.role === 'trainer' ? (active ? 'Active' : text(currentMember.membershipStatus || 'Inactive')) : text(currentMember.exerciseExperience)}</strong>
              </div>
            </section>

            <div className="member-profile-body">
              {/* Trainer Coaching Focus OR Admin Membership Plan Section */}
              {user?.role === 'trainer' ? (
                <section className="member-profile-section trainer-coaching-section">
                  <div className="member-section-title">
                    <Target size={17} className="text-lime" />
                    <div>
                      <h3>Training Purpose & Daily Gym Schedule</h3>
                      <p>Member workout objective, reserved time window, and experience level</p>
                    </div>
                  </div>
                  <div className="trainer-coaching-grid">
                    <div className="coaching-focus-box">
                      <span className="coaching-focus-label">PRIMARY PURPOSE / GOAL</span>
                      <div className="coaching-goal-val">
                        <Target size={18} className="text-lime" />
                        <strong>{text(currentMember.fitnessGoal || 'General Fitness')}</strong>
                      </div>
                    </div>
                    <div className="coaching-focus-box">
                      <span className="coaching-focus-label">DAILY GYM ACCESS TIME</span>
                      <div className="coaching-time-val">
                        <Clock size={18} className="text-lime" />
                        <strong>{currentMember.dailyGymTime || 'Flexible Timing'}</strong>
                      </div>
                    </div>
                    <div className="coaching-focus-box">
                      <span className="coaching-focus-label">LIFTING / FITNESS EXPERIENCE</span>
                      <div className="coaching-exp-val">
                        <Activity size={18} className="text-lime" />
                        <strong>{text(currentMember.exerciseExperience || 'Beginner')}</strong>
                      </div>
                    </div>
                  </div>
                </section>
              ) : (
                <section className="member-profile-section member-plan-profile-section">
                  <div className="member-section-title">
                    <CreditCard size={17} />
                    <div>
                      <h3>Latest Membership Plan</h3>
                      <p>Active plan subscription and validity dates</p>
                    </div>
                  </div>

                  {loadingMembership ? (
                    <div className="member-plan-loading-state">
                      <Loader2 size={18} className="spin" />
                      <span>Loading membership plan...</span>
                    </div>
                  ) : membership ? (
                    <div className={`attendance-popup-plan-card ${isExpired ? 'expired' : 'active'}`}>
                      <div className="attendance-popup-plan-header">
                        <div className="attendance-popup-plan-title">
                          <CreditCard size={16} className="plan-icon" />
                          <span className="plan-display-name">{planName}</span>
                          {planDuration && (
                            <span className="plan-duration-pill">{planDuration}</span>
                          )}
                        </div>
                        <div className="plan-status-pills">
                          <span className={`attendance-popup-plan-status ${isExpired ? 'expired' : 'active'}`}>
                            {isExpired ? 'EXPIRED' : (membership.status || 'ACTIVE').toUpperCase()}
                          </span>
                          {membership.paymentStatus && (
                            <span className={`plan-pay-pill ${membership.paymentStatus}`}>
                              {membership.paymentStatus.toUpperCase()}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="attendance-popup-plan-dates">
                        <div className="plan-date-col">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span className="plan-date-label">Plan From Date</span>
                            {canEdit && (
                              <span
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  background: Math.max(0, 1 - Number(membership.startDateEditCount || 0)) > 0
                                    ? 'rgba(198,255,0,0.14)'
                                    : 'rgba(255,255,255,0.07)',
                                  color: Math.max(0, 1 - Number(membership.startDateEditCount || 0)) > 0
                                    ? '#c6ff00'
                                    : 'rgba(255,255,255,0.5)',
                                  border: Math.max(0, 1 - Number(membership.startDateEditCount || 0)) > 0
                                    ? '1px solid rgba(198,255,0,0.35)'
                                    : '1px solid rgba(255,255,255,0.12)',
                                }}
                              >
                                {Math.max(0, 1 - Number(membership.startDateEditCount || 0))} edit remaining
                              </span>
                            )}
                          </div>
                          {editingStartDate && canEdit ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px' }}>
                              <input
                                type="date"
                                value={startDateInput}
                                disabled={savingStartDate}
                                onChange={(e) => setStartDateInput(e.target.value)}
                                style={{
                                  height: '34px',
                                  borderRadius: '8px',
                                  border: '1px solid rgba(198,255,0,0.45)',
                                  background: '#101410',
                                  color: '#fff',
                                  padding: '0 8px',
                                  fontSize: '13px',
                                  colorScheme: 'dark',
                                }}
                              />
                              <div style={{ display: 'flex', gap: '6px' }}>
                                <button
                                  type="button"
                                  className="lime-btn"
                                  style={{ padding: '4px 10px', fontSize: '11px' }}
                                  disabled={savingStartDate || !startDateInput}
                                  onClick={async () => {
                                    setSavingStartDate(true);
                                    setStartDateError('');
                                    setStartDateSuccess('');
                                    try {
                                      const res = await api.patch(`/memberships/${membership._id}/start-date`, {
                                        startDate: startDateInput,
                                      });
                                      const updatedMembership = res.data?.data;
                                      if (updatedMembership) {
                                        setMembership(updatedMembership);
                                        const updatedMember = { ...currentMember, latestMembership: updatedMembership };
                                        setCurrentMember(updatedMember);
                                        onUpdate?.(updatedMember);
                                      }
                                      setEditingStartDate(false);
                                      setStartDateSuccess('Plan From Date updated (0 edits remaining).');
                                    } catch (err) {
                                      setStartDateError(err.response?.data?.error || 'Failed to update start date');
                                    } finally {
                                      setSavingStartDate(false);
                                    }
                                  }}
                                >
                                  {savingStartDate ? <Loader2 size={11} className="spin" /> : <Check size={11} />}
                                  <span>{savingStartDate ? 'Saving...' : 'Save'}</span>
                                </button>
                                <button
                                  type="button"
                                  className="outline-btn"
                                  style={{ padding: '4px 10px', fontSize: '11px' }}
                                  disabled={savingStartDate}
                                  onClick={() => {
                                    setEditingStartDate(false);
                                    setStartDateError('');
                                  }}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <strong className="plan-date-val">
                                {date(membership.startDate)}
                              </strong>
                              {canEdit && membership.status !== 'cancelled' && Math.max(0, 1 - Number(membership.startDateEditCount || 0)) > 0 && (
                                <button
                                  type="button"
                                  className="outline-btn"
                                  style={{ padding: '3px 8px', fontSize: '11px', height: 'auto' }}
                                  onClick={() => {
                                    setStartDateError('');
                                    setStartDateSuccess('');
                                    setStartDateInput(formatDateInput(membership.startDate));
                                    setEditingStartDate(true);
                                  }}
                                  title="Edit Plan From Date (1-time edit)"
                                >
                                  <Edit3 size={11} /> Edit
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="plan-date-divider">
                          <ArrowRight size={15} />
                        </div>
                        <div className="plan-date-col">
                          <span className="plan-date-label">Ended Date {editingStartDate ? '(Auto-calculated)' : ''}</span>
                          <strong className={`plan-date-val ${isExpired ? 'expired' : 'active'}`}>
                            {editingStartDate && startDateInput
                              ? (() => {
                                const dur = Number(membership.membershipPlan?.duration || 1);
                                const calc = computeClampedEndDate(startDateInput, dur);
                                return calc ? date(calc) : date(membership.endDate);
                              })()
                              : date(membership.endDate)}
                          </strong>
                        </div>
                      </div>
                      {startDateError && (
                        <div style={{ marginTop: '8px', padding: '7px 10px', borderRadius: '8px', background: 'rgba(248,113,113,0.12)', border: '1px solid rgba(248,113,113,0.35)', color: '#f87171', fontSize: '12px' }}>
                          {startDateError}
                        </div>
                      )}
                      {startDateSuccess && (
                        <div style={{ marginTop: '8px', padding: '7px 10px', borderRadius: '8px', background: 'rgba(74,222,128,0.12)', border: '1px solid rgba(74,222,128,0.35)', color: '#4ade80', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Check size={13} /> {startDateSuccess}
                        </div>
                      )}

                      {daysInfo && (
                        <div className={`plan-days-info ${isExpired ? 'expired' : 'active'}`}>
                          <Clock size={13} />
                          <span>{daysInfo}</span>
                        </div>
                      )}

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', marginTop: '12px', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', fontSize: '12px' }}>
                          <span>
                            <span style={{ color: 'rgba(255,255,255,0.55)' }}>Total: </span>
                            <strong style={{ color: '#fff' }}>₹{Number(membership.totalAmount ?? 0).toLocaleString('en-IN')}</strong>
                          </span>
                          <span>
                            <span style={{ color: 'rgba(255,255,255,0.55)' }}>Paid: </span>
                            <strong style={{ color: '#4ade80' }}>₹{Number(membership.amountPaid ?? 0).toLocaleString('en-IN')}</strong>
                          </span>
                          <span>
                            <span style={{ color: 'rgba(255,255,255,0.55)' }}>Pending: </span>
                            <strong style={{ color: Number(membership.pendingAmount || 0) > 0 ? '#f87171' : '#4ade80' }}>
                              ₹{Number(membership.pendingAmount ?? 0).toLocaleString('en-IN')}
                            </strong>
                          </span>
                        </div>
                        {canEdit && Number(membership.pendingAmount || 0) > 0 && (
                          <button
                            type="button"
                            className="lime-btn"
                            style={{ padding: '7px 14px', fontSize: '12px' }}
                            onClick={() => {
                              setPayError('');
                              setPaySuccess('');
                              setPayForm({
                                paymentMethod: 'cash',
                                amount: String(membership.pendingAmount ?? ''),
                                discountAmount: '0',
                                discountReason: '',
                                paymentDate: new Date().toISOString().slice(0, 10),
                                notes: '',
                                cashReceived: false,
                              });
                              setShowPayForm((v) => !v);
                            }}
                          >
                            <CreditCard size={13} />
                            <span>{showPayForm ? 'Hide Payment Form' : 'Update / Record Payment'}</span>
                          </button>
                        )}
                      </div>

                      {paySuccess && (
                        <div style={{ marginTop: '10px', padding: '8px 12px', borderRadius: '8px', background: 'rgba(74,222,128,0.12)', border: '1px solid rgba(74,222,128,0.35)', color: '#4ade80', fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Check size={14} /> {paySuccess}
                        </div>
                      )}

                      {canEdit && showPayForm && Number(membership.pendingAmount || 0) > 0 && (
                        <div
                          style={{
                            marginTop: '12px',
                            padding: '14px',
                            borderRadius: '12px',
                            background: 'rgba(255,255,255,0.03)',
                            border: '1px solid rgba(198,255,0,0.25)',
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                            gap: '10px',
                          }}
                        >
                          {payError && (
                            <div style={{ gridColumn: '1 / -1', padding: '8px 10px', borderRadius: '8px', background: 'rgba(248,113,113,0.12)', border: '1px solid rgba(248,113,113,0.35)', color: '#f87171', fontSize: '12px' }}>
                              {payError}
                            </div>
                          )}
                          <label className="form-field-group">
                            <span className="form-field-label">Payment Method</span>
                            <select
                              value={payForm.paymentMethod}
                              onChange={(e) => setPayForm((p) => ({ ...p, paymentMethod: e.target.value }))}
                              style={{ height: '38px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.16)', background: '#101410', color: '#fff', padding: '0 10px', fontSize: '13px' }}
                            >
                              <option value="cash">Cash</option>
                              <option value="upi">UPI</option>
                              <option value="card">Card</option>
                            </select>
                          </label>
                          <label className="form-field-group">
                            <span className="form-field-label">
                              Fee Reduction / Discount (INR) — Max 80%
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={(() => {
                                const orig = Number(membership.totalAmount || 0) + Number(membership.discountAmount || 0);
                                const cap = Math.max(0, Math.round((orig * 0.8 - Number(membership.discountAmount || 0)) * 100) / 100);
                                return Math.min(Number(membership.pendingAmount || 0), cap);
                              })()}
                              step="any"
                              value={payForm.discountAmount}
                              onWheel={(e) => e.currentTarget.blur()}
                              onChange={(e) => {
                                const raw = e.target.value;
                                const orig = Number(membership.totalAmount || 0) + Number(membership.discountAmount || 0);
                                const cap = Math.max(0, Math.round((orig * 0.8 - Number(membership.discountAmount || 0)) * 100) / 100);
                                const maxAllowed = Math.min(Number(membership.pendingAmount || 0), cap);
                                const disc = Math.max(0, Math.min(maxAllowed, Number(raw || 0)));
                                if (raw !== '' && Number(raw) > maxAllowed) {
                                  setPayError(`Discount cannot exceed 80% of bill amount (max ₹${maxAllowed.toLocaleString('en-IN')}).`);
                                } else {
                                  setPayError('');
                                }
                                const netDue = Math.max(0, Math.round((Number(membership.pendingAmount || 0) - disc) * 100) / 100);
                                setPayForm((p) => ({
                                  ...p,
                                  discountAmount: raw,
                                  amount: String(netDue),
                                }));
                              }}
                              placeholder="0"
                              style={{ height: '38px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.16)', background: '#101410', color: '#fff', padding: '0 10px', fontSize: '13px' }}
                            />
                          </label>
                          <label className="form-field-group">
                            <span className="form-field-label">Discount Reason (Optional)</span>
                            <input
                              type="text"
                              value={payForm.discountReason}
                              onChange={(e) => setPayForm((p) => ({ ...p, discountReason: e.target.value }))}
                              placeholder="e.g. Fee concession"
                              style={{ height: '38px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.16)', background: '#101410', color: '#fff', padding: '0 10px', fontSize: '13px' }}
                            />
                          </label>
                          <label className="form-field-group">
                            <span className="form-field-label">Amount (INR)</span>
                            <input
                              type="number"
                              min={0}
                              max={Math.max(0, Number(membership.pendingAmount || 0) - Math.max(0, Number(payForm.discountAmount || 0)))}
                              step="any"
                              value={payForm.amount}
                              onWheel={(e) => e.currentTarget.blur()}
                              onChange={(e) => setPayForm((p) => ({ ...p, amount: e.target.value }))}
                              style={{ height: '38px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.16)', background: '#101410', color: '#fff', padding: '0 10px', fontSize: '13px' }}
                            />
                          </label>
                          <label className="form-field-group">
                            <span className="form-field-label">Payment Date</span>
                            <input
                              type="date"
                              value={payForm.paymentDate}
                              onChange={(e) => setPayForm((p) => ({ ...p, paymentDate: e.target.value }))}
                              style={{ height: '38px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.16)', background: '#101410', color: '#fff', padding: '0 10px', fontSize: '13px', colorScheme: 'dark' }}
                            />
                          </label>
                          <label className="form-field-group">
                            <span className="form-field-label">Notes / Reference</span>
                            <input
                              type="text"
                              value={payForm.notes}
                              onChange={(e) => setPayForm((p) => ({ ...p, notes: e.target.value }))}
                              placeholder="Optional reference"
                              style={{ height: '38px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.16)', background: '#101410', color: '#fff', padding: '0 10px', fontSize: '13px' }}
                            />
                          </label>
                          <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'rgba(255,255,255,0.85)', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={payForm.cashReceived}
                              onChange={(e) => setPayForm((p) => ({ ...p, cashReceived: e.target.checked }))}
                            />
                            <span>I confirm payment has been received</span>
                          </label>
                          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                            <button
                              type="button"
                              className="outline-btn"
                              style={{ padding: '7px 14px', fontSize: '12px' }}
                              disabled={paySaving}
                              onClick={() => setShowPayForm(false)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="lime-btn"
                              style={{ padding: '7px 14px', fontSize: '12px' }}
                              disabled={paySaving}
                              onClick={async () => {
                                const amt = Number(payForm.amount || 0);
                                const disc = Math.max(0, Number(payForm.discountAmount || 0));
                                const orig = Number(membership.totalAmount || 0) + Number(membership.discountAmount || 0);
                                const cap = Math.max(0, Math.round((orig * 0.8 - Number(membership.discountAmount || 0)) * 100) / 100);
                                const maxAllowed = Math.min(Number(membership.pendingAmount || 0), cap);
                                if (disc > maxAllowed) {
                                  setPayError(`Discount cannot exceed 80% of bill amount (max ₹${maxAllowed.toLocaleString('en-IN')}).`);
                                  return;
                                }
                                if (!Number.isFinite(amt) || amt < 0 || (amt === 0 && disc <= 0)) {
                                  setPayError('Enter a valid payment amount or discount greater than 0.');
                                  return;
                                }
                                if (!payForm.cashReceived) {
                                  setPayError('Please confirm that the payment has been received.');
                                  return;
                                }
                                setPaySaving(true);
                                setPayError('');
                                try {
                                  const memberId = currentMember._id || currentMember.id;
                                  const idempotencyKey = (typeof crypto !== 'undefined' && crypto.randomUUID)
                                    ? crypto.randomUUID()
                                    : `pay-${memberId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
                                  await api.post('/payments', {
                                    memberId,
                                    membershipId: membership._id,
                                    paymentMethod: payForm.paymentMethod,
                                    amount: amt,
                                    discountAmount: disc > 0 ? disc : undefined,
                                    discountReason: disc > 0 && payForm.discountReason?.trim() ? payForm.discountReason.trim() : undefined,
                                    paymentDate: payForm.paymentDate || undefined,
                                    notes: payForm.notes?.trim() || undefined,
                                    cashReceived: true,
                                  }, {
                                    headers: { 'Idempotency-Key': idempotencyKey },
                                  });
                                  const histRes = await api.get(`/memberships/history/${memberId}`);
                                  const latest = histRes.data?.data?.[0] || membership;
                                  setMembership(latest);
                                  const updatedMember = {
                                    ...currentMember,
                                    latestMembership: latest,
                                    membershipStatus: latest.status === 'active' ? 'active' : currentMember.membershipStatus,
                                  };
                                  setCurrentMember(updatedMember);
                                  onUpdate?.(updatedMember);
                                  setShowPayForm(false);
                                  setPaySuccess(`Payment of ₹${amt.toLocaleString('en-IN')} recorded.`);
                                } catch (err) {
                                  setPayError(err.response?.data?.error || 'Failed to record payment');
                                } finally {
                                  setPaySaving(false);
                                }
                              }}
                            >
                              {paySaving ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
                              <span>{paySaving ? 'Saving...' : 'Confirm Payment'}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="member-plan-empty-banner">
                      <AlertTriangle size={16} className="text-coral" />
                      <span>No active membership plan currently registered for this member.</span>
                    </div>
                  )}
                </section>
              )}

              {/* Personal Information */}
              <section className="member-profile-section">
                <div className="member-section-title">
                  <UserRound size={17} />
                  <div>
                    <h3>Personal Information</h3>
                    <p>Identity and account details</p>
                  </div>
                </div>
                <div className="member-info-grid">
                  <Info icon={Mail} label="Email Address" value={account.email || currentMember.email || 'Not provided'} />
                  <Info icon={Phone} label="Mobile Number" value={currentMember.mobileNumber || 'Not provided'} />
                  <Info icon={CalendarDays} label="Date of Birth" value={date(currentMember.dateOfBirth)} />
                  <Info icon={UserRound} label="Gender" value={text(currentMember.gender)} />
                  <Info icon={MapPin} label="Address" value={currentMember.address || 'Not provided'} />
                  <Info icon={ShieldCheck} label="Registration" value={text(currentMember.registrationStatus)} />
                </div>
              </section>

              {/* Emergency Contact */}
              <section className="member-profile-section">
                <div className="member-section-title">
                  <ShieldCheck size={17} />
                  <div>
                    <h3>Emergency Contact</h3>
                    <p>Primary contact in case of emergency</p>
                  </div>
                </div>
                <div className="member-info-grid compact">
                  <Info icon={UserRound} label="Contact Name" value={currentMember.emergencyContactName || 'Not provided'} />
                  <Info icon={Phone} label="Contact Phone" value={currentMember.emergencyContactPhone || 'Not provided'} />
                </div>
              </section>

              {/* Health Notes (if present) */}
              {['previousDiseases', 'recentOperations', 'healthNotes', 'physicalLimitations'].some(key => currentMember[key] !== undefined && currentMember[key] !== '') && (
                <section className="member-profile-section health-section">
                  <div className="member-section-title">
                    <HeartPulse size={17} />
                    <div>
                      <h3>Health and Fitness Notes</h3>
                      <p>Wellness and physical limitation information</p>
                    </div>
                  </div>
                  <div className="health-note-grid">
                    <div>
                      <small>PREVIOUS CONDITIONS</small>
                      <p>{text(currentMember.previousDiseases)}</p>
                    </div>
                    <div>
                      <small>RECENT OPERATIONS</small>
                      <p>{text(currentMember.recentOperations)}</p>
                    </div>
                    <div>
                      <small>HEALTH NOTES</small>
                      <p>{currentMember.healthNotes || 'None recorded'}</p>
                    </div>
                    <div>
                      <small>PHYSICAL LIMITATIONS</small>
                      <p>{currentMember.physicalLimitations || 'None recorded'}</p>
                    </div>
                  </div>
                  {currentMember.healthConsentAt && (
                    <p className="health-consent">
                      <Activity size={14} /> Consent recorded on {date(currentMember.healthConsentAt)}
                    </p>
                  )}
                </section>
              )}
            </div>

            {/* Footer */}
            <footer className="member-profile-footer" style={{ position: 'relative', marginTop: 'auto' }}>
              <span className="footer-role-notice">
                <ShieldCheck size={13} /> Member data visible according to role.
              </span>
              <div className="footer-action-buttons">
                {canEdit && (
                  <button
                    type="button"
                    className="outline-btn edit-member-btn"
                    onClick={() => {
                      setIsEditing(true);
                      setSaveError('');
                      modalRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                  >
                    <Edit3 size={13} />
                    <span>Edit Profile</span>
                  </button>
                )}
                <button className="lime-btn done-btn" onClick={onClose}>
                  Done
                </button>
              </div>
            </footer>
          </>
        )}
      </article>
      <AvatarLightbox
        src={showDpLightbox && !imgError ? profilePic : null}
        title={currentMember.fullName}
        subtitle={currentMember.memberId || 'Member Profile'}
        onClose={() => setShowDpLightbox(false)}
      />
    </div >
  );
}
