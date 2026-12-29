import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { ArrowLeft, ArrowRight, Check, Loader2, User, Heart, CreditCard, Calendar, UserCheck, ShieldCheck, Edit3, Clock, Sparkles, Activity, CheckCircle2, Camera, Upload, Trash2, ChevronLeft, ChevronRight, Cloud, CloudUpload, AlertCircle, Eye, EyeOff, Mail, Phone, MapPin, Lock, Dumbbell, Users } from 'lucide-react';
import { registrationService } from '../services';
import { Brand } from '../components/Brand';
import AvatarLightbox from '../components/AvatarLightbox';
import { LuxuryLoader, LuxuryToast } from '../components/LuxuryFeedback';
import { DEFAULT_AVATARS } from '../data';
import { hashPassword } from '../utils/crypto';
import { safeLocalStorage } from '../utils/safeStorage';
import { compressImageIfNeeded } from '../utils/imageCompression';
import { INDIA_STATES_DISTRICTS, INDIAN_STATES, isPincodeValidForState } from '../utils/indiaLocations';
import {
  validateEmail,
  validateRegistrationPassword,
  checkPasswordCriteria,
  validateConfirmPassword,
  validateFirstName,
  validateLastName,
  validatePhone,
  validateEmergencyPhone,
  validateEmergencyName,
  validateDateOfBirth,
  validateGender,
  validateAddress,
  validateHeight,
  validateWeight,
  validateFitnessGoal,
  validateExerciseExperience
} from '../utils/validation';

const STEPS = [
  { id: 'basic', title: 'Basic Details', icon: User },
  { id: 'health', title: 'Health & Fitness', icon: Heart },
  { id: 'plan', title: 'Membership Plan', icon: CreditCard },
  { id: 'slot', title: 'Time Slot', icon: Calendar },
  { id: 'trainer', title: 'Trainer (Optional)', icon: UserCheck },
  { id: 'review', title: 'Review', icon: Check },
];

const REGISTRATION_STORAGE_KEY = 'vino_registration_draft_v1';

const loadLocalDraft = () => {
  try {
    const raw = safeLocalStorage.getItem(REGISTRATION_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const clearRegistrationStorage = () => {
  safeLocalStorage.removeItem(REGISTRATION_STORAGE_KEY);
  safeLocalStorage.removeItem('registrationToken');
  safeLocalStorage.removeItem('registrationTokenTime');
};

export default function Register() {
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const savedDraft = useRef(loadLocalDraft()).current;
  const avatarScrollRef = useRef(null);
  const photoInputRef = useRef(null);
  const [currentStep, setCurrentStep] = useState(() =>
    typeof savedDraft?.currentStep === 'number' ? Math.min(5, Math.max(0, savedDraft.currentStep)) : 0
  );
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState({ title: 'Processing...', subtitle: 'Please wait a moment' });
  const [toast, setToast] = useState(null);
  const [error, setError] = useState('');

  const showSuccess = (title, message) => {
    setToast({ id: Date.now(), title, message });
  };
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarUploadNotice, setAvatarUploadNotice] = useState('');
  const [planProgramFilter, setPlanProgramFilter] = useState('all');
  const [planDurationFilter, setPlanDurationFilter] = useState('all');

  const scrollAvatars = (direction) => {
    if (avatarScrollRef.current) {
      const scrollAmount = direction === 'left' ? -260 : 260;
      avatarScrollRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  const handleCustomPhotoUpload = async (e) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;

    if (!rawFile.type.startsWith('image/')) {
      setError('Please select a valid image file (JPG, PNG, WebP)');
      return;
    }

    setUploadingAvatar(true);
    setError('');
    setAvatarUploadNotice(rawFile.size > 1024 * 1024 ? 'Compressing image to ≤ 1 MB...' : 'Uploading image to Cloudinary...');

    try {
      const file = await compressImageIfNeeded(rawFile);
      const localPreview = URL.createObjectURL(file);
      setBasicData((prev) => ({ ...prev, profilePicture: localPreview }));
      setAvatarUploadNotice('Uploading image to Cloudinary...');

      const formData = new FormData();
      formData.append('avatar', file);

      const response = await registrationService.uploadAvatar(formData);
      const cloudinaryUrl = response.data.data?.url;
      if (cloudinaryUrl) {
        setBasicData((prev) => ({ ...prev, profilePicture: cloudinaryUrl }));
        setAvatarUploadNotice('Image successfully stored in Cloudinary!');
        showSuccess('Photo Uploaded', 'Your profile photo was saved to Cloudinary.');
        setTimeout(() => setAvatarUploadNotice(''), 4500);
      }
    } catch (err) {
      const errMessage = err.response?.data?.error || err.message || 'Failed to upload image to Cloudinary';
      setError(errMessage);
      setAvatarUploadNotice('');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  // Form data (restored from localStorage if available)
  const [basicData, setBasicData] = useState(() => ({
    email: savedDraft?.basicData?.email || '',
    password: '',
    confirmPassword: '',
    firstName: savedDraft?.basicData?.firstName || '',
    lastName: savedDraft?.basicData?.lastName || '',
    dateOfBirth: savedDraft?.basicData?.dateOfBirth || '',
    gender: savedDraft?.basicData?.gender || '',
    mobile: savedDraft?.basicData?.mobile || '',
    address: savedDraft?.basicData?.address || '',
    doorNo: savedDraft?.basicData?.doorNo || '',
    streetName: savedDraft?.basicData?.streetName || '',
    landmark: savedDraft?.basicData?.landmark || '',
    district: savedDraft?.basicData?.district || '',
    state: savedDraft?.basicData?.state || '',
    pincode: savedDraft?.basicData?.pincode || '',
    emergencyContactName: savedDraft?.basicData?.emergencyContactName || '',
    emergencyContactPhone: savedDraft?.basicData?.emergencyContactPhone || '',
    profilePicture: savedDraft?.basicData?.profilePicture || '',
  }));

  const [healthData, setHealthData] = useState(() => ({
    height: savedDraft?.healthData?.height || '',
    weight: savedDraft?.healthData?.weight || '',
    fitnessGoal: savedDraft?.healthData?.fitnessGoal || '',
    exerciseExperience: savedDraft?.healthData?.exerciseExperience || '',
    previousDiseases: savedDraft?.healthData?.previousDiseases || '',
    recentOperations: savedDraft?.healthData?.recentOperations || '',
    healthNotes: savedDraft?.healthData?.healthNotes || '',
    physicalLimitations: savedDraft?.healthData?.physicalLimitations || '',
  }));

  const [plans, setPlans] = useState([]);
  const [admissionFee, setAdmissionFee] = useState(500);
  const [selectedPlans, setSelectedPlans] = useState(() =>
    Array.isArray(savedDraft?.selectedPlans) ? savedDraft.selectedPlans : []
  );
  const selectedPlan = selectedPlans[0] || null;
  const totalPlanPrice = selectedPlans.reduce((sum, p) => sum + Number(p.price || 0), 0);
  const totalSelectedPrice = selectedPlans.length > 0 ? totalPlanPrice + admissionFee : 0;
  const selectedPlansLabel = selectedPlans.map((p) => p.name).join(' + ') + (selectedPlans.length > 0 && admissionFee > 0 ? ` (+ ₹${admissionFee} Admission Fee)` : '');
  const [slots, setSlots] = useState([]);
  const [selectedSlot, setSelectedSlot] = useState(() => savedDraft?.selectedSlot || null);
  const [trainers, setTrainers] = useState([]);
  const [selectedTrainer, setSelectedTrainer] = useState(() => savedDraft?.selectedTrainer || null);
  const [serviceStartDate, setServiceStartDate] = useState(() => savedDraft?.serviceStartDate || new Date().toISOString().split('T')[0]);
  const [completed, setCompleted] = useState(false);
  const [registrationStatus, setRegistrationStatus] = useState('in_progress');
  const [healthConsent, setHealthConsent] = useState(() => Boolean(savedDraft?.healthConsent));
  const [fieldErrors, setFieldErrors] = useState({});
  const [fieldTouched, setFieldTouched] = useState({});
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [dpLightboxOpen, setDpLightboxOpen] = useState(false);

  const todayObj = new Date();
  const todayStr = todayObj.toISOString().split('T')[0];
  const computeServiceEndDate = (startStr, months) => {
    if (!startStr || !months) return null;
    const d = new Date(`${startStr}T00:00:00`);
    if (Number.isNaN(d.getTime())) return null;
    const targetMonth = d.getMonth() + Number(months);
    const result = new Date(d.getFullYear(), targetMonth, d.getDate());
    const expectedMonth = ((targetMonth % 12) + 12) % 12;
    if (result.getMonth() !== expectedMonth) {
      return new Date(d.getFullYear(), targetMonth + 1, 0);
    }
    return result;
  };
  const maxDurationMonths = selectedPlans.reduce((max, p) => Math.max(max, Number(p.duration || 0)), 0);
  const computedEndDate = computeServiceEndDate(serviceStartDate, maxDurationMonths);
  const maxDobDate = new Date(todayObj.getFullYear() - 14, todayObj.getMonth(), todayObj.getDate()).toISOString().split('T')[0];
  const minDobDate = new Date(todayObj.getFullYear() - 100, 0, 1).toISOString().split('T')[0];

  const passwordCriteria = checkPasswordCriteria(basicData.password);

  // Field change handlers with live sanitization and validation on keystroke
  const handleFirstNameChange = (val) => {
    const clean = val.replace(/[^a-zA-Z\s'-]/g, '');
    setBasicData((prev) => ({ ...prev, firstName: clean }));
    setFieldTouched((prev) => ({ ...prev, firstName: true }));
    const err = validateFirstName(clean);
    setFieldErrors((prev) => ({ ...prev, firstName: err }));
  };

  const handleLastNameChange = (val) => {
    const clean = val.replace(/[^a-zA-Z\s'-]/g, '');
    setBasicData((prev) => ({ ...prev, lastName: clean }));
    setFieldTouched((prev) => ({ ...prev, lastName: true }));
    const err = validateLastName(clean);
    setFieldErrors((prev) => ({ ...prev, lastName: err }));
  };

  const handleEmailChange = (val) => {
    setBasicData((prev) => ({ ...prev, email: val }));
    setFieldTouched((prev) => ({ ...prev, email: true }));
    const err = validateEmail(val);
    setFieldErrors((prev) => ({ ...prev, email: err }));
  };

  const handleMobileChange = (val) => {
    const clean = val.replace(/\D/g, '').slice(0, 10);
    setBasicData((prev) => ({ ...prev, mobile: clean }));
    setFieldTouched((prev) => ({ ...prev, mobile: true }));
    const err = validatePhone(clean, 'Mobile number');
    setFieldErrors((prev) => {
      const next = { ...prev, mobile: err };
      if (basicData.emergencyContactPhone) {
        next.emergencyContactPhone = validateEmergencyPhone(basicData.emergencyContactPhone, clean);
      }
      return next;
    });
  };

  const handleDobChange = (val, target) => {
    setBasicData((prev) => ({ ...prev, dateOfBirth: val }));
    setFieldTouched((prev) => ({ ...prev, dateOfBirth: true }));
    if (target?.validity?.badInput) {
      setFieldErrors((prev) => ({ ...prev, dateOfBirth: 'Year must be a valid 4-digit number (e.g. 1995).' }));
      return;
    }
    if (target?.validity?.rangeOverflow) {
      setFieldErrors((prev) => ({ ...prev, dateOfBirth: 'Member must be at least 14 years old to register.' }));
      return;
    }
    if (target?.validity?.rangeUnderflow) {
      setFieldErrors((prev) => ({ ...prev, dateOfBirth: 'Member age cannot exceed 100 years.' }));
      return;
    }
    const err = validateDateOfBirth(val);
    setFieldErrors((prev) => ({ ...prev, dateOfBirth: err }));
  };

  const handleDobBlur = (val, target) => {
    setFieldTouched((prev) => ({ ...prev, dateOfBirth: true }));
    if (target?.validity?.badInput) {
      setFieldErrors((prev) => ({ ...prev, dateOfBirth: 'Year must be a valid 4-digit number (e.g. 1995).' }));
      return;
    }
    if (target?.validity?.rangeOverflow) {
      setFieldErrors((prev) => ({ ...prev, dateOfBirth: 'Member must be at least 14 years old to register.' }));
      return;
    }
    if (target?.validity?.rangeUnderflow) {
      setFieldErrors((prev) => ({ ...prev, dateOfBirth: 'Member age cannot exceed 100 years.' }));
      return;
    }
    const err = validateDateOfBirth(val);
    setFieldErrors((prev) => ({ ...prev, dateOfBirth: err }));
  };

  const handleGenderChange = (val) => {
    setBasicData((prev) => ({ ...prev, gender: val }));
    setFieldTouched((prev) => ({ ...prev, gender: true }));
    const err = validateGender(val);
    setFieldErrors((prev) => ({ ...prev, gender: err }));
  };

  const validateAddressPart = (part, val, stateOverride) => {
    const trimmed = String(val || '').trim();
    const labels = {
      doorNo: 'Door No / Flat No',
      streetName: 'Street Name',
      landmark: 'Location Identity / Landmark',
      district: 'District',
      state: 'State',
      pincode: 'Pincode',
    };
    if (!trimmed) return `${labels[part] || 'This field'} is required.`;
    if (part === 'pincode') {
      if (!/^\d{6}$/.test(trimmed)) return 'Pincode must be a 6-digit number.';
      const activeState = stateOverride !== undefined ? stateOverride : basicData.state;
      if (activeState && !isPincodeValidForState(activeState, trimmed)) {
        return `Pincode ${trimmed} does not belong to ${activeState}.`;
      }
    }
    return '';
  };

  const verifyPincodeWithIndiaPost = async (pin, selectedState, selectedDistrict) => {
    if (!/^\d{6}$/.test(pin) || !selectedState || !isPincodeValidForState(selectedState, pin)) return;
    try {
      const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`);
      if (!res.ok) return;
      const json = await res.json();
      const entry = Array.isArray(json) ? json[0] : null;
      if (!entry) return;
      if (entry.Status === 'Error') {
        setFieldErrors((prev) => ({ ...prev, pincode: `Pincode ${pin} is not a valid Indian pincode.` }));
        return;
      }
      const postOffices = entry.PostOffice || [];
      if (entry.Status === 'Success' && postOffices.length > 0) {
        const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
        const stateMatches = postOffices.some((po) => norm(po.State) === norm(selectedState));
        if (!stateMatches) {
          setFieldErrors((prev) => ({
            ...prev,
            pincode: `Pincode ${pin} belongs to ${postOffices[0].State}, not ${selectedState}.`,
          }));
          return;
        }
        if (selectedDistrict) {
          const distMatches = postOffices.some((po) => {
            const poDist = norm(po.District);
            const selDist = norm(selectedDistrict);
            return poDist === selDist || poDist.includes(selDist) || selDist.includes(poDist);
          });
          if (!distMatches) {
            setFieldErrors((prev) => ({
              ...prev,
              pincode: `Pincode ${pin} belongs to ${postOffices[0].District}, ${postOffices[0].State} — not ${selectedDistrict}.`,
            }));
          }
        }
      }
    } catch {
      // Offline / network blocked: keep synchronous state-prefix validation
    }
  };

  const handleAddressPartChange = (part, rawVal) => {
    const val = part === 'pincode' ? rawVal.replace(/\D/g, '').slice(0, 6) : rawVal;
    const nextState = part === 'state' ? val : basicData.state;
    const nextDistrict = part === 'state' ? '' : (part === 'district' ? val : basicData.district);
    const nextPin = part === 'pincode' ? val : basicData.pincode;

    setBasicData((prev) => {
      const next = { ...prev, [part]: val };
      if (part === 'state') {
        next.district = '';
      }
      const mainParts = [next.doorNo, next.streetName, next.landmark, next.district, next.state]
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .join(', ');
      const pin = String(next.pincode || '').trim();
      next.address = mainParts + (pin ? `${mainParts ? ' - ' : ''}${pin}` : '');
      return next;
    });
    setFieldTouched((prev) => ({
      ...prev,
      [part]: true,
      address: true,
      ...(part === 'state' ? { district: false } : {}),
    }));
    const err = validateAddressPart(part, val, nextState);
    const pinRevalidationErr = (part === 'state' || part === 'district') && nextPin
      ? validateAddressPart('pincode', nextPin, nextState)
      : undefined;
    setFieldErrors((prev) => ({
      ...prev,
      [part]: err,
      ...(part === 'state' ? { district: '' } : {}),
      ...(pinRevalidationErr !== undefined ? { pincode: pinRevalidationErr } : {}),
    }));

    if (nextPin && /^\d{6}$/.test(nextPin) && nextState && isPincodeValidForState(nextState, nextPin)) {
      verifyPincodeWithIndiaPost(nextPin, nextState, nextDistrict);
    }
  };

  const handleEmergencyNameChange = (val) => {
    const clean = val.replace(/[^a-zA-Z\s'-]/g, '');
    setBasicData((prev) => ({ ...prev, emergencyContactName: clean }));
    setFieldTouched((prev) => ({ ...prev, emergencyContactName: true }));
    const err = validateEmergencyName(clean);
    setFieldErrors((prev) => ({ ...prev, emergencyContactName: err }));
  };

  const handleEmergencyPhoneChange = (val) => {
    const clean = val.replace(/\D/g, '').slice(0, 10);
    setBasicData((prev) => ({ ...prev, emergencyContactPhone: clean }));
    setFieldTouched((prev) => ({ ...prev, emergencyContactPhone: true }));
    const err = validateEmergencyPhone(clean, basicData.mobile);
    setFieldErrors((prev) => ({ ...prev, emergencyContactPhone: err }));
  };

  const handlePasswordChange = (val) => {
    setBasicData((prev) => ({ ...prev, password: val }));
    setFieldTouched((prev) => ({ ...prev, password: true }));
    const err = validateRegistrationPassword(val);
    setFieldErrors((prev) => {
      const next = { ...prev, password: err };
      if (basicData.confirmPassword) {
        next.confirmPassword = validateConfirmPassword(val, basicData.confirmPassword);
      }
      return next;
    });
  };

  const handleConfirmPasswordChange = (val) => {
    setBasicData((prev) => ({ ...prev, confirmPassword: val }));
    setFieldTouched((prev) => ({ ...prev, confirmPassword: true }));
    const err = validateConfirmPassword(basicData.password, val);
    setFieldErrors((prev) => ({ ...prev, confirmPassword: err }));
  };

  const handleBlur = (field, validatorFn, ...extraArgs) => {
    setFieldTouched((prev) => ({ ...prev, [field]: true }));
    const val = basicData[field];
    const err = validatorFn(val, ...extraArgs);
    setFieldErrors((prev) => ({ ...prev, [field]: err }));
  };

  const handleHealthBlur = (field, validatorFn) => {
    setFieldTouched((prev) => ({ ...prev, [field]: true }));
    const val = healthData[field];
    const err = validatorFn(val);
    setFieldErrors((prev) => ({ ...prev, [field]: err }));
  };

  // Health fields change handlers
  const handleHeightChange = (val) => {
    setHealthData((prev) => ({ ...prev, height: val }));
    setFieldTouched((prev) => ({ ...prev, height: true }));
    const err = validateHeight(val);
    setFieldErrors((prev) => ({ ...prev, height: err }));
  };

  const handleWeightChange = (val) => {
    setHealthData((prev) => ({ ...prev, weight: val }));
    setFieldTouched((prev) => ({ ...prev, weight: true }));
    const err = validateWeight(val);
    setFieldErrors((prev) => ({ ...prev, weight: err }));
  };

  const handleFitnessGoalChange = (val) => {
    setHealthData((prev) => ({ ...prev, fitnessGoal: val }));
    setFieldTouched((prev) => ({ ...prev, fitnessGoal: true }));
    const err = validateFitnessGoal(val);
    setFieldErrors((prev) => ({ ...prev, fitnessGoal: err }));
  };

  const handleExerciseExperienceChange = (val) => {
    setHealthData((prev) => ({ ...prev, exerciseExperience: val }));
    setFieldTouched((prev) => ({ ...prev, exerciseExperience: true }));
    const err = validateExerciseExperience(val);
    setFieldErrors((prev) => ({ ...prev, exerciseExperience: err }));
  };

  const handleHealthConsentChange = (checked) => {
    setHealthConsent(checked);
    setFieldTouched((prev) => ({ ...prev, healthConsent: true }));
    setFieldErrors((prev) => ({ ...prev, healthConsent: checked ? '' : 'You must consent to health data storage to proceed.' }));
  };

  useEffect(() => {
    loadPlans(true);
    if (savedDraft?.selectedPlans?.[0]?._id) {
      loadSlots(savedDraft.selectedPlans[0]._id);
    }
    if (savedDraft?.selectedSlot?._id) {
      loadTrainers(savedDraft.selectedSlot._id);
    }
    restoreDraft(true); // silent restore on initial mount if pending payment exists
  }, []);

  // Persist every entered field in localStorage until registration is submitted/completed
  useEffect(() => {
    if (['completed', 'pending_payment', 'submitted'].includes(registrationStatus)) {
      clearRegistrationStorage();
      return;
    }
    try {
      const { password, confirmPassword, ...safeBasicData } = basicData;
      safeLocalStorage.setItem(
        REGISTRATION_STORAGE_KEY,
        JSON.stringify({
          basicData: safeBasicData,
          healthData,
          healthConsent,
          selectedPlans,
          selectedSlot,
          selectedTrainer,
          serviceStartDate,
          currentStep,
          updatedAt: Date.now(),
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [basicData, healthData, healthConsent, selectedPlans, selectedSlot, selectedTrainer, serviceStartDate, currentStep, registrationStatus]);

  const restoreDraft = async (silent = false) => {
    const token = safeLocalStorage.getItem('registrationToken');
    if (!token) return;

    try {
      const response = await registrationService.getSummary();
      const draft = response.data?.data;
      if (!draft) return;

      if (['completed', 'pending_payment'].includes(draft.status)) {
        clearRegistrationStorage();
        setRegistrationStatus('in_progress');
        return;
      }

      const details = draft.basicDetails || {};
      const nameParts = (details.fullName || '').trim().split(/\s+/);
      const parsedFirstName = nameParts.length > 1 ? nameParts.slice(0, -1).join(' ') : nameParts[0] || '';
      const parsedLastName = nameParts.length > 1 ? nameParts.slice(-1)[0] : '';

      setBasicData((current) => ({
        ...current,
        email: draft.email || current.email,
        firstName: parsedFirstName || current.firstName,
        lastName: parsedLastName || current.lastName,
        dateOfBirth: details.dateOfBirth?.slice(0, 10) || current.dateOfBirth,
        gender: details.gender || current.gender,
        mobile: details.mobileNumber || current.mobile,
        address: details.address || current.address,
        doorNo: details.addressDetails?.doorNo || current.doorNo,
        streetName: details.addressDetails?.streetName || current.streetName,
        landmark: details.addressDetails?.landmark || current.landmark,
        district: details.addressDetails?.district || current.district,
        state: details.addressDetails?.state || current.state,
        pincode: details.addressDetails?.pincode || current.pincode,
        emergencyContactName: details.emergencyContactName || current.emergencyContactName,
        emergencyContactPhone: details.emergencyContactPhone || current.emergencyContactPhone,
        profilePicture: details.profilePicture || current.profilePicture,
      }));

      if (draft.healthDetails) {
        setHealthData((current) => ({ ...current, ...draft.healthDetails }));
      }
      const draftPlans = draft.selection?.plans?.length
        ? draft.selection.plans
        : (draft.selection?.plan ? [draft.selection.plan] : []);
      const activeSelectedPlans = draftPlans.filter((p) => p && (!p.status || p.status === 'active'));
      const activeSelectedPlan = activeSelectedPlans[0] || null;
      setSelectedPlans(activeSelectedPlans);
      setSelectedSlot(activeSelectedPlan ? (draft.selection?.slot || null) : null);
      setSelectedTrainer(activeSelectedPlan ? (draft.selection?.trainer || null) : null);
      setRegistrationStatus(draft.status);

      if (draft.status === 'completed') {
        clearRegistrationStorage();
        setCurrentStep(5);
        setCompleted(true);
      } else if (draft.status === 'pending_payment') {
        setCurrentStep(5);
        setCompleted(true);
      } else if (activeSelectedPlan && draft.selection?.slot) {
        setCurrentStep(5);
        await loadSlots(activeSelectedPlan._id);
        await loadTrainers(draft.selection.slot?._id);
      } else if (draft.healthDetails?.height) {
        setCurrentStep(2);
      } else if (draft.basicDetails?.fullName) {
        setCurrentStep(1);
      }
    } catch (err) {
      if ([401, 404, 410].includes(err.response?.status)) {
        safeLocalStorage.removeItem('registrationToken');
        safeLocalStorage.removeItem('registrationTokenTime');
      }
      if (!silent) {
        setError(err.response?.data?.error || 'Could not resume the saved registration. Start again.');
      }
    }
  };

  const loadPlans = async (silent = false) => {
    try {
      const response = await registrationService.getPlans();
      const activePlans = (response.data?.data || []).filter((p) => !p.status || p.status === 'active');
      setPlans(activePlans);
      if (Number.isFinite(Number(response.data?.admissionFee))) {
        setAdmissionFee(Math.max(0, Number(response.data.admissionFee)));
      }
    } catch (err) {
      if (!silent) {
        setError(err.response?.data?.error || 'Unable to load membership plans. Please try again.');
      }
    }
  };

  const loadSlots = async (planId) => {
    try {
      const response = await registrationService.getSlots(planId);
      const unique = [];
      const seen = new Set();
      const ordered = [...response.data.data].sort((a, b) => (a.dayOfWeek === 'monday' ? -1 : 0) - (b.dayOfWeek === 'monday' ? -1 : 0));
      for (const item of ordered) {
        const key = `${item.name}|${item.startTime}|${item.endTime}`;
        if (!seen.has(key)) { seen.add(key); unique.push(item); }
      }
      setSlots(unique);
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to load available time slots. Please try again.');
    }
  };

  const loadTrainers = async (slotId) => {
    try {
      const response = await registrationService.getTrainers(slotId);
      setTrainers(response.data.data);
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to load trainers. Please try again.');
    }
  };

  const handleBasicSubmit = async (e) => {
    e.preventDefault();
    setError('');

    // Comprehensive validation across all basic details fields
    const fnErr = validateFirstName(basicData.firstName);
    const lnErr = validateLastName(basicData.lastName);
    const emErr = validateEmail(basicData.email);
    const phErr = validatePhone(basicData.mobile, 'Mobile number');
    const dobErr = validateDateOfBirth(basicData.dateOfBirth);
    const genErr = validateGender(basicData.gender);
    const addErr = validateAddress(basicData.address);
    const doorNoErr = validateAddressPart('doorNo', basicData.doorNo);
    const streetNameErr = validateAddressPart('streetName', basicData.streetName);
    const landmarkErr = validateAddressPart('landmark', basicData.landmark);
    const districtErr = validateAddressPart('district', basicData.district);
    const stateErr = validateAddressPart('state', basicData.state);
    const pinErr = validateAddressPart('pincode', basicData.pincode, basicData.state) ||
      (fieldErrors.pincode && fieldErrors.pincode.includes('belongs to') ? fieldErrors.pincode : '');
    const emgNameErr = validateEmergencyName(basicData.emergencyContactName);
    const emgPhErr = validateEmergencyPhone(basicData.emergencyContactPhone, basicData.mobile);

    const stepErrors = {
      firstName: fnErr,
      lastName: lnErr,
      email: emErr,
      mobile: phErr,
      dateOfBirth: dobErr,
      gender: genErr,
      address: addErr,
      doorNo: doorNoErr,
      streetName: streetNameErr,
      landmark: landmarkErr,
      district: districtErr,
      state: stateErr,
      pincode: pinErr,
      emergencyContactName: emgNameErr,
      emergencyContactPhone: emgPhErr,
    };

    const touchedAll = Object.keys(stepErrors).reduce((acc, k) => ({ ...acc, [k]: true }), {});
    setFieldTouched((prev) => ({ ...prev, ...touchedAll }));
    setFieldErrors((prev) => ({ ...prev, ...stepErrors }));

    const hasAnyError = Object.values(stepErrors).some(Boolean);
    if (hasAnyError) {
      setError('Please resolve all highlighted field errors before proceeding.');
      return;
    }

    showSuccess('Profile Saved', 'Basic details saved. Next: Health & Fitness.');
    setCurrentStep(1);
  };

  const handleHealthSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const hErr = validateHeight(healthData.height);
    const wErr = validateWeight(healthData.weight);
    const gErr = validateFitnessGoal(healthData.fitnessGoal);
    const expErr = validateExerciseExperience(healthData.exerciseExperience);
    const consentErr = healthConsent ? '' : 'You must consent to health data storage to proceed.';

    const healthErrors = {
      height: hErr,
      weight: wErr,
      fitnessGoal: gErr,
      exerciseExperience: expErr,
      healthConsent: consentErr,
    };

    setFieldTouched((prev) => ({
      ...prev,
      height: true,
      weight: true,
      fitnessGoal: true,
      exerciseExperience: true,
      healthConsent: true,
    }));
    setFieldErrors((prev) => ({ ...prev, ...healthErrors }));

    if (Object.values(healthErrors).some(Boolean)) {
      setError('Please resolve all required health fields and provide your consent before proceeding.');
      return;
    }

    setLoadingMessage({ title: 'Loading Plans', subtitle: 'Fetching active studio memberships...' });
    setLoading(true);

    try {
      await loadPlans(false);
      setLoading(false);
      showSuccess('Health Profile Saved', 'Choose your membership package to continue.');
      setCurrentStep(2);
    } catch (err) {
      setLoading(false);
      setError(err.response?.data?.error || err.response?.data?.message || 'Unable to load membership plans.');
    }
  };

  const handlePlanToggle = (plan) => {
    setError('');
    const program = categorizePlanProgram(plan.name);
    setSelectedPlans((prev) => {
      const exists = prev.some((p) => p._id === plan._id);
      if (exists) {
        return prev.filter((p) => p._id !== plan._id);
      }
      // Keep at most 1 tier per program so customer can combine multiple programs cleanly
      const withoutSameProgram = prev.filter((p) => categorizePlanProgram(p.name) !== program);
      return [...withoutSameProgram, plan];
    });
  };

  const handleContinueFromPlans = async () => {
    if (!selectedPlans.length) {
      setError('Please select at least one membership package to continue.');
      return;
    }
    setError('');
    setSelectedSlot(null);
    setSelectedTrainer(null);
    setLoadingMessage({
      title: 'Loading Time Slots',
      subtitle: `Checking availability for ${selectedPlans.length} selected ${selectedPlans.length === 1 ? 'package' : 'packages'}...`,
    });
    setLoading(true);
    try {
      await loadSlots(selectedPlans[0]._id);
      showSuccess(
        `${selectedPlans.length} ${selectedPlans.length === 1 ? 'Package' : 'Packages'} Selected`,
        'Choose your daily studio time slot.'
      );
      setCurrentStep(3);
    } finally {
      setLoading(false);
    }
  };

  const handleSlotSelect = async (slot) => {
    setSelectedSlot(slot);
    setSelectedTrainer(null);
    setLoadingMessage({ title: 'Loading Trainers', subtitle: `Finding coaches for ${slot.name}...` });
    setLoading(true);
    try {
      await loadTrainers(slot._id);
      showSuccess('Time Slot Selected', `${slot.name} (${slot.startTime} – ${slot.endTime}) chosen.`);
      setCurrentStep(4);
    } finally {
      setLoading(false);
    }
  };

  const saveSelection = async (trainer) => {
    setError('');
    setSelectedTrainer(trainer);
    showSuccess('Selections Saved', 'Set your account password and complete registration.');
    setCurrentStep(5);
  };

  const handleTrainerSelect = (trainer) => {
    saveSelection(trainer);
  };

  const handleSkipTrainer = () => {
    saveSelection(null);
  };

  const handleCompleteRegistration = async () => {
    setError('');

    const pwErr = validateRegistrationPassword(basicData.password);
    const cpwErr = validateConfirmPassword(basicData.password, basicData.confirmPassword);
    setFieldTouched((prev) => ({ ...prev, password: true, confirmPassword: true }));
    setFieldErrors((prev) => ({ ...prev, password: pwErr, confirmPassword: cpwErr }));

    if (pwErr || cpwErr) {
      setError('Please create a strong password and confirm it before completing registration.');
      return;
    }

    setLoadingMessage({ title: 'Creating Your Account', subtitle: 'Saving profile, health details & membership...' });
    setLoading(true);

    try {
      const hashedPassword = await hashPassword(basicData.password);
      await registrationService.saveBasicDetails({
        ...basicData,
        password: hashedPassword,
        confirmPassword: hashedPassword,
      });
      await registrationService.saveHealthDetails({ ...healthData, healthConsent });
      await registrationService.saveSelection({
        planId: selectedPlans[0]?._id,
        planIds: selectedPlans.map((p) => p._id),
        slotId: selectedSlot._id,
        trainerId: selectedTrainer?._id,
        startDate: serviceStartDate,
      });
      const result = await registrationService.complete({});
      const payload = result.data?.data || {};
      setRegistrationStatus('submitted');
      clearRegistrationStorage();
      if (payload.user && payload.accessToken) {
        setSession(payload);
        setLoading(false);
        showSuccess('Account Created!', 'Welcome! Complete your payment at reception to activate your membership.');
        navigate('/member/dashboard', { replace: true });
        return;
      }
      setLoading(false);
      setCompleted(true);
      showSuccess('Account Created!', 'Sign in to your member dashboard to complete payment and activate your membership.');
    } catch (err) {
      setLoading(false);
      if (!err.response) {
        setError('Unable to connect to the backend server. Please make sure the server is running on port 5000.');
      } else {
        setError(err.response?.data?.error || err.response?.data?.message || 'Registration failed');
      }
    }
  };

  const renderStep = () => {
    switch (currentStep) {
      case 0:
        return renderBasicDetails();
      case 1:
        return renderHealthDetails();
      case 2:
        return renderPlanSelection();
      case 3:
        return renderSlotSelection();
      case 4:
        return renderTrainerSelection();
      case 5:
        return renderReview();
      default:
        return null;
    }
  };

  const handleChangeMembershipPlan = async () => {
    setLoadingMessage({ title: 'Reopening Plan Selection', subtitle: 'Loading active membership plans...' });
    setLoading(true);
    setError('');
    try {
      await registrationService.reopen();
      setCompleted(false);
      setRegistrationStatus('in_progress');
      await loadPlans();
      showSuccess('Plan Unlocked', 'Select a new membership plan below.');
      setCurrentStep(2);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Unable to change membership plan');
    } finally {
      setLoading(false);
    }
  };
  const renderBasicDetails = () => (
    <form onSubmit={handleBasicSubmit} className="registration-form" noValidate>
      <div className="reg-step-header">
        <h2>Basic Information</h2>
        <p className="reg-step-subtitle">Let's start with your personal details.</p>
      </div>

      <div className="reg-basic-split">
        {/* Left Sub-Card: Profile Picture & Avatar Picker */}
        <aside className="reg-avatar-panel">
          <input
            ref={photoInputRef}
            type="file"
            accept="image/png, image/jpeg, image/jpg, image/webp"
            style={{ display: 'none' }}
            disabled={uploadingAvatar}
            onChange={handleCustomPhotoUpload}
          />
          <div className="reg-avatar-circle-wrap">
            <div className="reg-avatar-dashed-ring">
              {basicData.profilePicture ? (
                <img
                  src={basicData.profilePicture}
                  alt="Selected profile"
                  className="reg-avatar-circle-img dp-clickable-avatar"
                  title="Click to view full photo"
                  onClick={() => setDpLightboxOpen(true)}
                />
              ) : (
                <div className="reg-avatar-circle-initials">
                  {((basicData.firstName?.[0] || '') + (basicData.lastName?.[0] || '')).toUpperCase() || 'VF'}
                </div>
              )}
            </div>
            <button
              type="button"
              className="reg-avatar-cam-badge"
              title="Upload photo"
              disabled={uploadingAvatar}
              onClick={() => photoInputRef.current?.click()}
            >
              <Camera size={14} strokeWidth={2.4} />
            </button>
          </div>

          <h3 className="reg-avatar-title">Profile Picture</h3>
          <p className="reg-avatar-desc">Choose your avatar or upload your own photo.</p>

          <button
            type="button"
            className={`reg-upload-photo-btn ${uploadingAvatar ? 'disabled' : ''}`}
            disabled={uploadingAvatar}
            onClick={() => photoInputRef.current?.click()}
          >
            {uploadingAvatar ? (
              <><Loader2 size={15} className="animate-spin" /> Uploading...</>
            ) : (
              <><Upload size={15} /> Upload Photo</>
            )}
          </button>

          {avatarUploadNotice && (
            <div className="profile-upload-notice-pill" style={{ marginTop: '8px', justifyContent: 'center' }}>
              {uploadingAvatar ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} color="#deff34" />}
              <span>{avatarUploadNotice}</span>
            </div>
          )}

          {basicData.profilePicture && (
            <button
              type="button"
              className="reg-reset-avatar-link"
              onClick={() => setBasicData({ ...basicData, profilePicture: '' })}
            >
              <Trash2 size={12} /> Reset to Initials
            </button>
          )}

          <div className="reg-avatar-or"><span>Or</span></div>

          <div className="reg-avatar-chooser-head">
            <span>Choose an Avatar</span>
            <div className="reg-avatar-arrows">
              <button
                type="button"
                className="reg-carousel-arrow"
                onClick={() => scrollAvatars('left')}
                aria-label="Previous avatars"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                className="reg-carousel-arrow"
                onClick={() => scrollAvatars('right')}
                aria-label="Next avatars"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>

          <div className="reg-avatar-strip" ref={avatarScrollRef}>
            {DEFAULT_AVATARS.map((avatar) => {
              const isSelected = basicData.profilePicture === avatar.url || basicData.profilePicture === avatar.fallbackUrl;
              return (
                <button
                  key={avatar.id}
                  type="button"
                  className={`reg-avatar-tile ${isSelected ? 'selected' : ''}`}
                  onClick={() => setBasicData({ ...basicData, profilePicture: avatar.url })}
                  title={`Select ${avatar.label}`}
                >
                  <img
                    src={avatar.url}
                    alt={avatar.label}
                    onError={(e) => {
                      if (avatar.fallbackUrl && e.currentTarget.src !== avatar.fallbackUrl) {
                        e.currentTarget.src = avatar.fallbackUrl;
                      }
                    }}
                  />
                  {isSelected && (
                    <span className="reg-avatar-tile-check">
                      <Check size={10} strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right Sub-Column: Form Fields */}
        <div className="reg-basic-fields">
          <div className="form-grid">
            {/* First Name */}
            <div className="form-field-group">
              <label className="form-field-label">
                <span>First Name <span className="req-star">*</span></span>
                {fieldTouched.firstName && basicData.firstName && !fieldErrors.firstName && (
                  <span className="field-success-msg" style={{ margin: 0 }}>
                    <Check size={12} /> Valid
                  </span>
                )}
              </label>
              <div className="form-field-input-wrap reg-icon-input">
                <User size={15} className="reg-input-icon" />
                <input
                  type="text"
                  value={basicData.firstName}
                  onChange={e => handleFirstNameChange(e.target.value)}
                  onBlur={() => handleBlur('firstName', validateFirstName)}
                  placeholder="e.g. John"
                  className={fieldTouched.firstName && fieldErrors.firstName ? 'input-has-error' : (fieldTouched.firstName && basicData.firstName && !fieldErrors.firstName ? 'input-is-valid' : '')}
                  required
                />
              </div>
              {fieldTouched.firstName && fieldErrors.firstName && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.firstName}
                </div>
              )}
            </div>

            {/* Last Name */}
            <div className="form-field-group">
              <label className="form-field-label">
                <span>Last Name <span className="req-star">*</span></span>
                {fieldTouched.lastName && basicData.lastName && !fieldErrors.lastName && (
                  <span className="field-success-msg" style={{ margin: 0 }}>
                    <Check size={12} /> Valid
                  </span>
                )}
              </label>
              <div className="form-field-input-wrap reg-icon-input">
                <User size={15} className="reg-input-icon" />
                <input
                  type="text"
                  value={basicData.lastName}
                  onChange={e => handleLastNameChange(e.target.value)}
                  onBlur={() => handleBlur('lastName', validateLastName)}
                  placeholder="e.g. Doe"
                  className={fieldTouched.lastName && fieldErrors.lastName ? 'input-has-error' : (fieldTouched.lastName && basicData.lastName && !fieldErrors.lastName ? 'input-is-valid' : '')}
                  required
                />
              </div>
              {fieldTouched.lastName && fieldErrors.lastName && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.lastName}
                </div>
              )}
            </div>

            {/* Email */}
            <div className="form-field-group">
              <label className="form-field-label">
                <span>Email Address <span className="req-star">*</span></span>
                {fieldTouched.email && basicData.email && !fieldErrors.email && (
                  <span className="field-success-msg" style={{ margin: 0 }}>
                    <Check size={12} /> Valid
                  </span>
                )}
              </label>
              <div className="form-field-input-wrap reg-icon-input">
                <Mail size={15} className="reg-input-icon" />
                <input
                  type="email"
                  value={basicData.email}
                  onChange={e => handleEmailChange(e.target.value)}
                  onBlur={() => handleBlur('email', validateEmail)}
                  placeholder="e.g. name@domain.com"
                  className={fieldTouched.email && fieldErrors.email ? 'input-has-error' : (fieldTouched.email && basicData.email && !fieldErrors.email ? 'input-is-valid' : '')}
                  required
                />
              </div>
              {fieldTouched.email && fieldErrors.email && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.email}
                </div>
              )}
            </div>

            {/* Mobile Number */}
            <div className="form-field-group">
              <label className="form-field-label">
                <span>Mobile Number <span className="req-star">*</span></span>
                {fieldTouched.mobile && basicData.mobile && !fieldErrors.mobile && (
                  <span className="field-success-msg" style={{ margin: 0 }}>
                    <Check size={12} /> Valid
                  </span>
                )}
              </label>
              <div className="form-field-input-wrap reg-icon-input">
                <Phone size={15} className="reg-input-icon" />
                <input
                  type="tel"
                  maxLength={10}
                  value={basicData.mobile}
                  onChange={e => handleMobileChange(e.target.value)}
                  onBlur={() => handleBlur('mobile', validatePhone, 'Mobile number')}
                  placeholder="e.g. 9876543210"
                  className={fieldTouched.mobile && fieldErrors.mobile ? 'input-has-error' : (fieldTouched.mobile && basicData.mobile && !fieldErrors.mobile ? 'input-is-valid' : '')}
                  required
                />
              </div>
              {fieldTouched.mobile && fieldErrors.mobile && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.mobile}
                </div>
              )}
            </div>

            {/* Date of Birth */}
            <div className="form-field-group">
              <label className="form-field-label">
                <span>Date of Birth <span className="req-star">*</span></span>
                {fieldTouched.dateOfBirth && basicData.dateOfBirth && !fieldErrors.dateOfBirth && (
                  <span className="field-success-msg" style={{ margin: 0 }}>
                    <Check size={12} /> Valid
                  </span>
                )}
              </label>
              <div className="form-field-input-wrap reg-icon-input">
                <Calendar size={15} className="reg-input-icon" />
                <input
                  type="date"
                  min={minDobDate}
                  max={maxDobDate}
                  value={basicData.dateOfBirth}
                  onChange={e => handleDobChange(e.target.value, e.target)}
                  onBlur={e => handleDobBlur(e.target.value, e.target)}
                  className={fieldTouched.dateOfBirth && fieldErrors.dateOfBirth ? 'input-has-error' : (fieldTouched.dateOfBirth && basicData.dateOfBirth && !fieldErrors.dateOfBirth ? 'input-is-valid' : '')}
                  required
                />
              </div>
              {fieldTouched.dateOfBirth && fieldErrors.dateOfBirth && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.dateOfBirth}
                </div>
              )}
            </div>

            {/* Gender */}
            <div className="form-field-group">
              <label className="form-field-label">
                <span>Gender <span className="req-star">*</span></span>
                {fieldTouched.gender && basicData.gender && !fieldErrors.gender && (
                  <span className="field-success-msg" style={{ margin: 0 }}>
                    <Check size={12} /> Valid
                  </span>
                )}
              </label>
              <div className="form-field-input-wrap reg-icon-input">
                <UserCheck size={15} className="reg-input-icon" />
                <select
                  value={basicData.gender}
                  onChange={e => handleGenderChange(e.target.value)}
                  onBlur={() => handleBlur('gender', validateGender)}
                  className={fieldTouched.gender && fieldErrors.gender ? 'input-has-error' : (fieldTouched.gender && basicData.gender && !fieldErrors.gender ? 'input-is-valid' : '')}
                  required
                >
                  <option value="">Select Gender</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                  <option value="other">Other</option>
                </select>
              </div>
              {fieldTouched.gender && fieldErrors.gender && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.gender}
                </div>
              )}
            </div>

            {/* Detailed Address */}
            <div className="form-field-group">
              <label className="form-field-label">
                <span>Door No / Flat No <span className="req-star">*</span></span>
              </label>
              <div className="form-field-input-wrap reg-icon-input">
                <MapPin size={15} className="reg-input-icon" />
                <input
                  type="text"
                  value={basicData.doorNo}
                  onChange={e => handleAddressPartChange('doorNo', e.target.value)}
                  onBlur={() => handleBlur('doorNo', (v) => validateAddressPart('doorNo', v))}
                  placeholder="e.g. 12/4, Block A"
                  className={fieldTouched.doorNo && fieldErrors.doorNo ? 'input-has-error' : ''}
                />
              </div>
              {fieldTouched.doorNo && fieldErrors.doorNo && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.doorNo}
                </div>
              )}
            </div>

            <div className="form-field-group">
              <label className="form-field-label">
                <span>Street Name <span className="req-star">*</span></span>
              </label>
              <div className="form-field-input-wrap reg-icon-input">
                <MapPin size={15} className="reg-input-icon" />
                <input
                  type="text"
                  value={basicData.streetName}
                  onChange={e => handleAddressPartChange('streetName', e.target.value)}
                  onBlur={() => handleBlur('streetName', (v) => validateAddressPart('streetName', v))}
                  placeholder="e.g. Cross Street, Anna Nagar"
                  className={fieldTouched.streetName && fieldErrors.streetName ? 'input-has-error' : ''}
                />
              </div>
              {fieldTouched.streetName && fieldErrors.streetName && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.streetName}
                </div>
              )}
            </div>

            <div className="form-field-group">
              <label className="form-field-label">
                <span>Location Identity / Landmark <span className="req-star">*</span></span>
              </label>
              <div className="form-field-input-wrap reg-icon-input">
                <MapPin size={15} className="reg-input-icon" />
                <input
                  type="text"
                  value={basicData.landmark}
                  onChange={e => handleAddressPartChange('landmark', e.target.value)}
                  onBlur={() => handleBlur('landmark', (v) => validateAddressPart('landmark', v))}
                  placeholder="e.g. Near New Bus Stand"
                  className={fieldTouched.landmark && fieldErrors.landmark ? 'input-has-error' : ''}
                />
              </div>
              {fieldTouched.landmark && fieldErrors.landmark && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.landmark}
                </div>
              )}
            </div>

            <div className="form-field-group">
              <label className="form-field-label">
                <span>State (India) <span className="req-star">*</span></span>
              </label>
              <div className="form-field-input-wrap">
                <select
                  value={basicData.state}
                  onChange={e => handleAddressPartChange('state', e.target.value)}
                  onBlur={() => handleBlur('state', (v) => validateAddressPart('state', v))}
                  className={fieldTouched.state && fieldErrors.state ? 'input-has-error' : ''}
                >
                  <option value="">Select State / UT</option>
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>
              {fieldTouched.state && fieldErrors.state && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.state}
                </div>
              )}
            </div>

            <div className="form-field-group">
              <label className="form-field-label">
                <span>District <span className="req-star">*</span></span>
              </label>
              <div className="form-field-input-wrap">
                <select
                  value={basicData.district}
                  disabled={!basicData.state}
                  onChange={e => handleAddressPartChange('district', e.target.value)}
                  onBlur={() => handleBlur('district', (v) => validateAddressPart('district', v))}
                  className={fieldTouched.district && fieldErrors.district ? 'input-has-error' : ''}
                >
                  <option value="">{basicData.state ? 'Select District' : 'Select State first'}</option>
                  {(INDIA_STATES_DISTRICTS[basicData.state] || []).map((dist) => (
                    <option key={dist} value={dist}>{dist}</option>
                  ))}
                </select>
              </div>
              {fieldTouched.district && fieldErrors.district && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.district}
                </div>
              )}
            </div>

            <div className="form-field-group">
              <label className="form-field-label">
                <span>Pincode <span className="req-star">*</span></span>
              </label>
              <div className="form-field-input-wrap">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={basicData.pincode}
                  onChange={e => handleAddressPartChange('pincode', e.target.value)}
                  onBlur={() => handleBlur('pincode', (v) => validateAddressPart('pincode', v))}
                  placeholder="e.g. 636004"
                  className={fieldTouched.pincode && fieldErrors.pincode ? 'input-has-error' : ''}
                />
              </div>
              {fieldTouched.pincode && fieldErrors.pincode && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.pincode}
                </div>
              )}
            </div>

            {/* Emergency Contact Name */}
            <div className="form-field-group">
              <label className="form-field-label">
                <span>Emergency Contact Name <span className="req-star">*</span></span>
                {fieldTouched.emergencyContactName && basicData.emergencyContactName && !fieldErrors.emergencyContactName && (
                  <span className="field-success-msg" style={{ margin: 0 }}>
                    <Check size={12} /> Valid
                  </span>
                )}
              </label>
              <div className="form-field-input-wrap reg-icon-input">
                <User size={15} className="reg-input-icon" />
                <input
                  type="text"
                  value={basicData.emergencyContactName}
                  onChange={e => handleEmergencyNameChange(e.target.value)}
                  onBlur={() => handleBlur('emergencyContactName', validateEmergencyName)}
                  placeholder="e.g. Jane Doe"
                  className={fieldTouched.emergencyContactName && fieldErrors.emergencyContactName ? 'input-has-error' : (fieldTouched.emergencyContactName && basicData.emergencyContactName && !fieldErrors.emergencyContactName ? 'input-is-valid' : '')}
                  required
                />
              </div>
              {fieldTouched.emergencyContactName && fieldErrors.emergencyContactName && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.emergencyContactName}
                </div>
              )}
            </div>

            {/* Emergency Contact Phone */}
            <div className="form-field-group">
              <label className="form-field-label">
                <span>Emergency Contact Phone <span className="req-star">*</span></span>
                {fieldTouched.emergencyContactPhone && basicData.emergencyContactPhone && !fieldErrors.emergencyContactPhone && (
                  <span className="field-success-msg" style={{ margin: 0 }}>
                    <Check size={12} /> Valid
                  </span>
                )}
              </label>
              <div className="form-field-input-wrap reg-icon-input">
                <Phone size={15} className="reg-input-icon" />
                <input
                  type="tel"
                  maxLength={10}
                  value={basicData.emergencyContactPhone}
                  onChange={e => handleEmergencyPhoneChange(e.target.value)}
                  onBlur={() => handleBlur('emergencyContactPhone', (val) => validateEmergencyPhone(val, basicData.mobile))}
                  placeholder="10-digit alternate contact"
                  className={fieldTouched.emergencyContactPhone && fieldErrors.emergencyContactPhone ? 'input-has-error' : (fieldTouched.emergencyContactPhone && basicData.emergencyContactPhone && !fieldErrors.emergencyContactPhone ? 'input-is-valid' : '')}
                  required
                />
              </div>
              {fieldTouched.emergencyContactPhone && fieldErrors.emergencyContactPhone && (
                <div className="field-error-msg">
                  <AlertCircle size={13} /> {fieldErrors.emergencyContactPhone}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="form-actions reg-basic-actions">
        <button type="submit" className="lime-btn" disabled={loading}>
          {loading ? <><Loader2 className="animate-spin" size={16} /> Saving...</> : <>Next: Health & Fitness <ArrowRight size={16} /></>}
        </button>
      </div>
    </form>
  );

  const renderHealthDetails = () => {
    const liveBmi = calculateBMI();
    return (
      <form onSubmit={handleHealthSubmit} className="registration-form" noValidate>
        <div className="reg-step-header">
          <span className="reg-step-eyebrow">STEP 02 OF 06 • HEALTH & FITNESS</span>
          <h2>Health & Fitness Information</h2>
          <p className="reg-step-subtitle">Optional medical details may be left blank. Your gym uses these details to support your training; access is restricted to you and authorized administrators.</p>
        </div>

        {liveBmi && (
          <div className="live-bmi-banner">
            <div className="live-bmi-left">
              <Activity size={18} />
              <span>Live Body Mass Index (BMI)</span>
            </div>
            <div className="live-bmi-right">
              <strong>{liveBmi.value}</strong>
              <span className={`live-bmi-badge ${liveBmi.category.toLowerCase()}`}>{liveBmi.category}</span>
            </div>
          </div>
        )}

        <div className={`health-consent-card ${healthConsent ? 'is-consented' : ''} ${fieldTouched.healthConsent && fieldErrors.healthConsent ? 'input-has-error' : ''}`}>
          <label className="health-consent-label" htmlFor="health-consent-input">
            <input
              id="health-consent-input"
              type="checkbox"
              required
              checked={healthConsent}
              onChange={e => handleHealthConsentChange(e.target.checked)}
            />
            <div className="health-consent-text">
              <span className="health-consent-title">Health Data Consent <em className="required-star">*</em></span>
              <span className="health-consent-desc">I consent to the gym storing my health and fitness information for my membership.</span>
            </div>
          </label>
          {fieldTouched.healthConsent && fieldErrors.healthConsent && (
            <div className="field-error-msg" style={{ padding: '0 14px 10px' }}>
              <AlertCircle size={13} /> {fieldErrors.healthConsent}
            </div>
          )}
        </div>

        <div className="form-grid">
          {/* Height */}
          <div className="form-field-group">
            <label className="form-field-label">
              <span>Height (cm) <span className="req-star">*</span></span>
              {fieldTouched.height && healthData.height && !fieldErrors.height && (
                <span className="field-success-msg" style={{ margin: 0 }}>
                  <Check size={12} /> Valid
                </span>
              )}
            </label>
            <div className="form-field-input-wrap">
              <input
                type="number"
                min={100}
                max={250}
                value={healthData.height}
                onChange={e => handleHeightChange(e.target.value)}
                onBlur={() => handleHealthBlur('height', validateHeight)}
                placeholder="e.g. 175"
                className={fieldTouched.height && fieldErrors.height ? 'input-has-error' : (fieldTouched.height && healthData.height && !fieldErrors.height ? 'input-is-valid' : '')}
                required
              />
            </div>
            {fieldTouched.height && fieldErrors.height && (
              <div className="field-error-msg">
                <AlertCircle size={13} /> {fieldErrors.height}
              </div>
            )}
          </div>

          {/* Weight */}
          <div className="form-field-group">
            <label className="form-field-label">
              <span>Weight (kg) <span className="req-star">*</span></span>
              {fieldTouched.weight && healthData.weight && !fieldErrors.weight && (
                <span className="field-success-msg" style={{ margin: 0 }}>
                  <Check size={12} /> Valid
                </span>
              )}
            </label>
            <div className="form-field-input-wrap">
              <input
                type="number"
                min={30}
                max={300}
                value={healthData.weight}
                onChange={e => handleWeightChange(e.target.value)}
                onBlur={() => handleHealthBlur('weight', validateWeight)}
                placeholder="e.g. 70"
                className={fieldTouched.weight && fieldErrors.weight ? 'input-has-error' : (fieldTouched.weight && healthData.weight && !fieldErrors.weight ? 'input-is-valid' : '')}
                required
              />
            </div>
            {fieldTouched.weight && fieldErrors.weight && (
              <div className="field-error-msg">
                <AlertCircle size={13} /> {fieldErrors.weight}
              </div>
            )}
          </div>

          {/* Fitness Goal */}
          <div className="form-field-group">
            <label className="form-field-label">
              <span>Fitness Goal <span className="req-star">*</span></span>
              {fieldTouched.fitnessGoal && healthData.fitnessGoal && !fieldErrors.fitnessGoal && (
                <span className="field-success-msg" style={{ margin: 0 }}>
                  <Check size={12} /> Selected
                </span>
              )}
            </label>
            <div className="form-field-input-wrap">
              <select
                value={healthData.fitnessGoal}
                onChange={e => handleFitnessGoalChange(e.target.value)}
                onBlur={() => handleHealthBlur('fitnessGoal', validateFitnessGoal)}
                className={fieldTouched.fitnessGoal && fieldErrors.fitnessGoal ? 'input-has-error' : (fieldTouched.fitnessGoal && healthData.fitnessGoal && !fieldErrors.fitnessGoal ? 'input-is-valid' : '')}
                required
              >
                <option value="">Select Goal</option>
                <option value="weight_loss">Weight Loss</option>
                <option value="muscle_gain">Muscle Gain</option>
                <option value="strength">Strength</option>
                <option value="general_fitness">General Fitness</option>
                <option value="flexibility">Flexibility</option>
              </select>
            </div>
            {fieldTouched.fitnessGoal && fieldErrors.fitnessGoal && (
              <div className="field-error-msg">
                <AlertCircle size={13} /> {fieldErrors.fitnessGoal}
              </div>
            )}
          </div>

          {/* Exercise Experience */}
          <div className="form-field-group">
            <label className="form-field-label">
              <span>Exercise Experience <span className="req-star">*</span></span>
              {fieldTouched.exerciseExperience && healthData.exerciseExperience && !fieldErrors.exerciseExperience && (
                <span className="field-success-msg" style={{ margin: 0 }}>
                  <Check size={12} /> Selected
                </span>
              )}
            </label>
            <div className="form-field-input-wrap">
              <select
                value={healthData.exerciseExperience}
                onChange={e => handleExerciseExperienceChange(e.target.value)}
                onBlur={() => handleHealthBlur('exerciseExperience', validateExerciseExperience)}
                className={fieldTouched.exerciseExperience && fieldErrors.exerciseExperience ? 'input-has-error' : (fieldTouched.exerciseExperience && healthData.exerciseExperience && !fieldErrors.exerciseExperience ? 'input-is-valid' : '')}
                required
              >
                <option value="">Select Experience</option>
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
                <option value="not_applicable">Not Applicable</option>
              </select>
            </div>
            {fieldTouched.exerciseExperience && fieldErrors.exerciseExperience && (
              <div className="field-error-msg">
                <AlertCircle size={13} /> {fieldErrors.exerciseExperience}
              </div>
            )}
          </div>

          {/* Previous Diseases */}
          <div className="form-field-group">
            <label className="form-field-label">
              <span>Previous Diseases</span>
              <span style={{ fontSize: '11px', color: '#71717a' }}>Optional</span>
            </label>
            <div className="form-field-input-wrap">
              <select
                value={healthData.previousDiseases}
                onChange={e => setHealthData({ ...healthData, previousDiseases: e.target.value })}
              >
                <option value="">None / Not Applicable</option>
                <option value="diabetes">Diabetes</option>
                <option value="hypertension">Hypertension</option>
                <option value="heart_disease">Heart Disease</option>
                <option value="asthma">Asthma</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          {/* Recent Operations */}
          <div className="form-field-group">
            <label className="form-field-label">
              <span>Recent Operations</span>
              <span style={{ fontSize: '11px', color: '#71717a' }}>Optional</span>
            </label>
            <div className="form-field-input-wrap">
              <select
                value={healthData.recentOperations}
                onChange={e => setHealthData({ ...healthData, recentOperations: e.target.value })}
              >
                <option value="">None / Not Applicable</option>
                <option value="yes">Yes</option>
              </select>
            </div>
          </div>

          {/* Health Notes */}
          <div className="form-field-group full-width">
            <label className="form-field-label">
              <span>Health Notes</span>
              <span style={{ fontSize: '11px', color: '#71717a' }}>Optional</span>
            </label>
            <div className="form-field-input-wrap">
              <textarea
                value={healthData.healthNotes}
                onChange={e => setHealthData({ ...healthData, healthNotes: e.target.value })}
                placeholder="Any medical conditions or notes we should be aware of..."
                rows={3}
              />
            </div>
          </div>

          {/* Physical Limitations */}
          <div className="form-field-group full-width">
            <label className="form-field-label">
              <span>Physical Limitations</span>
              <span style={{ fontSize: '11px', color: '#71717a' }}>Optional</span>
            </label>
            <div className="form-field-input-wrap">
              <textarea
                value={healthData.physicalLimitations}
                onChange={e => setHealthData({ ...healthData, physicalLimitations: e.target.value })}
                placeholder="e.g. Lower back pain, shoulder mobility restrictions..."
                rows={3}
              />
            </div>
          </div>
        </div>
        <div className="form-actions">
          <button type="button" className="outline-btn" onClick={() => setCurrentStep(0)}>
            <ArrowLeft /> Back
          </button>
          <button type="submit" className="lime-btn" disabled={loading}>
            {loading ? <><Loader2 className="animate-spin" /> Saving...</> : <>Continue <ArrowRight /></>}
          </button>
        </div>
      </form>
    );
  };

  const categorizePlanProgram = (planName = '') => {
    const lower = planName.toLowerCase();
    if (lower.includes('cardio')) return 'Cardio & Weight Training';
    if (lower.includes('weight')) return 'Weight Training';
    if (lower.includes('personal')) return 'Personal Training';
    return 'Other Programs';
  };

  const getShortTierName = (planName = '', programName = '') => {
    if (!programName || programName === 'Other Programs') return planName;
    const cleaned = planName
      .replace(new RegExp(`^${programName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–—:]?\\s*`, 'i'), '')
      .trim();
    return cleaned || planName;
  };

  const renderPlanSelection = () => {
    const activePlans = plans.filter((p) => !p.status || p.status === 'active');

    const availableDurations = Array.from(new Set(activePlans.map((p) => Number(p.duration))))
      .filter((d) => Number.isFinite(d) && d > 0)
      .sort((a, b) => a - b);

    const programOrder = ['Weight Training', 'Cardio & Weight Training', 'Personal Training', 'Other Programs'];
    const availablePrograms = programOrder.filter((prog) =>
      activePlans.some((p) => categorizePlanProgram(p.name) === prog)
    );

    const filteredPlans = activePlans.filter((p) => {
      const prog = categorizePlanProgram(p.name);
      const matchProgram = planProgramFilter === 'all' || prog === planProgramFilter;
      const matchDuration = planDurationFilter === 'all' || Number(p.duration) === Number(planDurationFilter);
      return matchProgram && matchDuration;
    });

    const groupedSections = availablePrograms
      .map((prog) => ({
        program: prog,
        items: filteredPlans
          .filter((p) => categorizePlanProgram(p.name) === prog)
          .sort((a, b) => (a.duration - b.duration) || (a.price - b.price)),
      }))
      .filter((sec) => sec.items.length > 0);

    return (
      <div className="plan-selection">
        <div className="reg-step-header">
          <span className="reg-step-eyebrow">STEP 03 OF 06 • MEMBERSHIP TIER</span>
          <h2>Select Membership Packages</h2>
          <p className="reg-step-subtitle">Pick one program or combine multiple programs (e.g. Weight Training + Personal Training).</p>
        </div>

        {activePlans.length > 0 && (
          <div className="plan-filters-bar">
            {availablePrograms.length > 1 && (
              <div className="plan-filter-group">
                <span className="plan-filter-label">Program</span>
                <div className="plan-filter-pills">
                  <button
                    type="button"
                    className={`plan-filter-pill ${planProgramFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setPlanProgramFilter('all')}
                  >
                    All Programs
                  </button>
                  {availablePrograms.map((prog) => (
                    <button
                      key={prog}
                      type="button"
                      className={`plan-filter-pill ${planProgramFilter === prog ? 'active' : ''}`}
                      onClick={() => setPlanProgramFilter(prog)}
                    >
                      {prog}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {availableDurations.length > 1 && (
              <div className="plan-filter-group">
                <span className="plan-filter-label">Duration</span>
                <div className="plan-filter-pills">
                  <button
                    type="button"
                    className={`plan-filter-pill ${planDurationFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setPlanDurationFilter('all')}
                  >
                    All Durations
                  </button>
                  {availableDurations.map((dur) => (
                    <button
                      key={dur}
                      type="button"
                      className={`plan-filter-pill ${Number(planDurationFilter) === dur ? 'active' : ''}`}
                      onClick={() => setPlanDurationFilter(String(dur))}
                    >
                      {dur} {dur === 1 ? 'Month' : 'Months'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {!activePlans.length && (
          <div className="reg-empty-state">
            <AlertCircle size={24} />
            <div>
              <strong>No active plans with open slots are currently available</strong>
              <p>Please check back shortly or contact Vino Fitness Studio for assistance.</p>
            </div>
          </div>
        )}

        {activePlans.length > 0 && !groupedSections.length && (
          <div className="reg-empty-state">
            <AlertCircle size={22} />
            <div>
              <strong>No plans match the selected filters</strong>
              <p>Try resetting your program or duration filter to view all available plans.</p>
            </div>
          </div>
        )}

        <div className="plan-program-sections">
          {groupedSections.map(({ program, items }) => (
            <section key={program} className="plan-program-section">
              <div className="plan-program-header">
                <div className="plan-program-title-wrap">
                  <span className="plan-program-icon">
                    {program.includes('Cardio') ? <Activity size={16} /> : program.includes('Personal') ? <Users size={16} /> : <Dumbbell size={16} />}
                  </span>
                  <h3>{program}</h3>
                </div>
                <span className="plan-program-count">{items.length} {items.length === 1 ? 'Plan' : 'Plans'}</span>
              </div>

              <div className="plans-grid">
                {items.map((plan) => {
                  const isSelected = selectedPlans.some((p) => p._id === plan._id);
                  const monthlyRate = plan.duration > 1 ? Math.round(plan.price / plan.duration) : null;
                  const shortTitle = getShortTierName(plan.name, program);
                  return (
                    <div
                      key={plan._id}
                      className={`plan-card ${isSelected ? 'selected' : ''}`}
                      onClick={() => handlePlanToggle(plan)}
                    >
                      <div className="plan-card-top">
                        <span className="plan-duration-pill">
                          {plan.duration} {plan.duration === 1 ? 'Month' : 'Months'}
                        </span>
                        {isSelected && (
                          <span className="card-selected-pill">
                            <Check size={12} strokeWidth={3} /> Added
                          </span>
                        )}
                      </div>
                      <h3>{shortTitle}</h3>
                      <div className="price-block">
                        <p className="price">
                          ₹{Number(plan.price || 0).toLocaleString('en-IN')}
                          <span> / {plan.duration} {plan.duration === 1 ? 'mo' : 'mos'}</span>
                        </p>
                        {monthlyRate && (
                          <span className="monthly-equiv">≈ ₹{monthlyRate.toLocaleString('en-IN')}/month</span>
                        )}
                      </div>
                      <p className="description">{plan.description}</p>
                      <ul>
                        {plan.facilities?.slice(0, 4).map((facility, i) => (
                          <li key={i}><Check size={14} /> <span>{facility}</span></li>
                        ))}
                      </ul>
                      <div className="card-cta-footer">
                        <span>{isSelected ? 'Selected (Click to Remove)' : 'Add Package'}</span>
                        {isSelected ? <Check size={16} /> : <ArrowRight size={16} />}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        {selectedPlans.length > 0 && (
          <div className="plan-selected-bar">
            <div className="plan-selected-bar-info">
              <span className="plan-selected-bar-label">
                SELECTED PACKAGES ({selectedPlans.length})
              </span>
              <div className="plan-selected-chips">
                {selectedPlans.map((p) => (
                  <span key={p._id} className="plan-selected-chip">
                    <span>{p.name} • ₹{Number(p.price || 0).toLocaleString('en-IN')}</span>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handlePlanToggle(p); }}
                      aria-label={`Remove ${p.name}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
            <div className="plan-selected-bar-total">
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', fontSize: '12px', color: 'rgba(255,255,255,0.72)' }}>
                <span>Membership Cost</span>
                <span>₹{totalPlanPrice.toLocaleString('en-IN')}</span>
              </div>
              {admissionFee > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', fontSize: '12px', color: 'rgba(255,255,255,0.72)', marginTop: '2px' }}>
                  <span>Admission Fee (One-Time)</span>
                  <span>₹{admissionFee.toLocaleString('en-IN')}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '16px', marginTop: '6px', paddingTop: '6px', borderTop: '1px solid rgba(255,255,255,0.12)' }}>
                <small style={{ color: '#c6ff00', fontWeight: 700, letterSpacing: '0.06em' }}>TOTAL SUMMARY</small>
                <strong>₹{totalSelectedPrice.toLocaleString('en-IN')}</strong>
              </div>
            </div>
          </div>
        )}

        {selectedPlans.length > 0 && (
          <div
            className="service-start-date-box"
            style={{
              marginTop: '16px',
              padding: '16px',
              borderRadius: '14px',
              background: 'rgba(255,255,255,0.03)',
              border: '1px solid rgba(255,255,255,0.12)',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '14px',
            }}
          >
            <div style={{ flex: '1 1 220px' }}>
              <label
                htmlFor="reg-service-start-date"
                style={{ display: 'block', fontSize: '12px', fontWeight: 700, letterSpacing: '0.06em', color: '#c6ff00', textTransform: 'uppercase', marginBottom: '4px' }}
              >
                Service Start Date
              </label>
              <p style={{ margin: 0, fontSize: '12px', color: 'rgba(255,255,255,0.68)' }}>
                Choose when your membership begins. Plan validity is calculated from this date.
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px' }}>
              <input
                id="reg-service-start-date"
                type="date"
                min={todayStr}
                value={serviceStartDate}
                onChange={(e) => setServiceStartDate(e.target.value || todayStr)}
                style={{
                  background: '#111411',
                  color: '#fff',
                  border: '1px solid rgba(198,255,0,0.35)',
                  borderRadius: '10px',
                  padding: '9px 12px',
                  fontSize: '14px',
                  colorScheme: 'dark',
                }}
              />
              {computedEndDate && (
                <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.82)' }}>
                  <span style={{ color: 'rgba(255,255,255,0.55)' }}>Valid until: </span>
                  <strong style={{ color: '#c6ff00' }}>
                    {computedEndDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </strong>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="outline-btn" onClick={() => setCurrentStep(1)}>
            <ArrowLeft size={16} /> Back
          </button>
          <button
            type="button"
            className="lime-btn"
            disabled={!selectedPlans.length || loading}
            onClick={handleContinueFromPlans}
          >
            {selectedPlans.length > 0
              ? <>Continue with {selectedPlans.length} {selectedPlans.length === 1 ? 'Package' : 'Packages'} (₹{totalSelectedPrice.toLocaleString('en-IN')}) <ArrowRight size={16} /></>
              : <>Select a Package to Continue <ArrowRight size={16} /></>}
          </button>
        </div>
      </div>
    );
  };

  const renderSlotSelection = () => (
    <div className="slot-selection">
      <div className="reg-step-header">
        <span className="reg-step-eyebrow">STEP 04 OF 06 • DAILY SCHEDULE</span>
        <h2>Select Time Slot</h2>
        <p className="reg-step-subtitle">Choose once. This same time applies on all seven days, subject to the gym being open.</p>
      </div>
      {selectedPlans.length > 0 && (
        <div className="reg-context-pill">
          <span>
            {selectedPlans.length === 1 ? 'Plan' : `Packages (${selectedPlans.length})`}:{' '}
            <strong>{selectedPlansLabel}</strong> (₹{totalSelectedPrice.toLocaleString('en-IN')})
          </span>
          <button type="button" onClick={() => setCurrentStep(2)}>Change</button>
        </div>
      )}
      {!slots.length && (
        <div className="reg-empty-state">
          <AlertCircle size={24} />
          <div>
            <strong>No eligible slots are currently available</strong>
            <p>All slots for this plan are full. Please choose another plan or contact the gym.</p>
          </div>
        </div>
      )}
      <div className="slots-grid">
        {slots.map((slot) => {
          const isSelected = selectedSlot?._id === slot._id;
          const current = slot.currentCapacity || 0;
          const max = slot.maxCapacity || 1;
          const spotsLeft = Math.max(0, max - current);
          const fillPct = Math.min(100, Math.round((current / max) * 100));
          return (
            <div
              key={slot._id}
              className={`slot-card ${isSelected ? 'selected' : ''}`}
              onClick={() => handleSlotSelect(slot)}
            >
              <div className="plan-card-top">
                <span className="plan-duration-pill">Every Day</span>
                {isSelected && (
                  <span className="card-selected-pill">
                    <Check size={12} strokeWidth={3} /> Selected
                  </span>
                )}
              </div>
              <h3>{slot.name}</h3>
              <p className="time"><Clock size={15} /> {slot.startTime} – {slot.endTime}</p>
              <div className="slot-capacity-wrap">
                <div className="slot-capacity-meta">
                  <span>{current} / {max} booked</span>
                  <span className="spots-left">{spotsLeft} spots left</span>
                </div>
                <div className="slot-capacity-bar">
                  <div className="slot-capacity-fill" style={{ width: `${fillPct}%` }} />
                </div>
              </div>
              <div className="card-cta-footer">
                <span>{isSelected ? 'Selected Slot' : 'Select Time Slot'}</span>
                {isSelected ? <Check size={16} /> : <ArrowRight size={16} />}
              </div>
            </div>
          );
        })}
      </div>
      <div className="form-actions">
        <button type="button" className="outline-btn" onClick={() => setCurrentStep(2)}>
          <ArrowLeft size={16} /> Back
        </button>
      </div>
    </div>
  );

  const renderTrainerSelection = () => (
    <div className="trainer-selection">
      <div className="reg-step-header">
        <span className="reg-step-eyebrow">STEP 05 OF 06 • COACHING (OPTIONAL)</span>
        <h2>Select Trainer</h2>
        <p className="reg-step-subtitle">Pair with a certified coach for your time slot, or continue self-guided.</p>
      </div>
      {selectedSlot && (
        <div className="reg-context-pill">
          <span>Slot: <strong>{selectedSlot.name}</strong> ({selectedSlot.startTime} – {selectedSlot.endTime})</span>
          <button type="button" onClick={() => setCurrentStep(3)}>Change</button>
        </div>
      )}
      <div className="trainers-grid">
        {trainers.map((trainer) => {
          const isSelected = selectedTrainer?._id === trainer._id;
          return (
            <div
              key={trainer._id}
              className={`trainer-card ${isSelected ? 'selected' : ''}`}
              onClick={() => handleTrainerSelect(trainer)}
            >
              {isSelected && (
                <div className="trainer-selected-corner">
                  <Check size={12} strokeWidth={3} />
                </div>
              )}
              <div className="trainer-avatar">{trainer.avatarInitials || 'TR'}</div>
              <h3>{trainer.fullName}</h3>
              <p className="specialization">{trainer.specialization || 'Certified Coach'}</p>
              <p className="experience">{trainer.experience || 1}+ years experience</p>
              <div className="card-cta-footer">
                <span>{isSelected ? 'Selected Coach' : 'Choose Coach'}</span>
                {isSelected ? <Check size={15} /> : <ArrowRight size={15} />}
              </div>
            </div>
          );
        })}
      </div>
      <div className="form-actions">
        <button type="button" className="outline-btn" onClick={() => setCurrentStep(3)}>
          <ArrowLeft size={16} /> Back
        </button>
        <button type="button" className="outline-btn" onClick={handleSkipTrainer}>
          Continue Without Trainer <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );

  const formatGoal = (goal) => {
    if (!goal) return 'General Fitness';
    const map = {
      muscle_gain: 'Muscle Gain & Strength',
      weight_loss: 'Weight Loss & Fat Burn',
      endurance: 'Endurance & Stamina',
      flexibility: 'Flexibility & Mobility',
      general_fitness: 'General Fitness & Health',
    };
    return map[goal] || goal.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  };

  const formatExperience = (exp) => {
    if (!exp) return 'Beginner';
    const map = {
      beginner: 'Beginner (0 - 1 yr)',
      intermediate: 'Intermediate (1 - 3 yrs)',
      advanced: 'Advanced (3+ yrs)',
    };
    return map[exp] || exp.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  };

  const calculateBMI = () => {
    const h = parseFloat(healthData.height);
    const w = parseFloat(healthData.weight);
    if (!h || !w || h <= 0 || w <= 0) return null;
    const heightInMeters = h / 100;
    const bmiVal = (w / (heightInMeters * heightInMeters)).toFixed(1);
    let category = 'Normal';
    if (bmiVal < 18.5) category = 'Underweight';
    else if (bmiVal >= 25 && bmiVal < 30) category = 'Overweight';
    else if (bmiVal >= 30) category = 'Obese';
    return { value: bmiVal, category };
  };

  const renderReview = () => {
    const bmi = calculateBMI();
    return (
      <div className="review-step">
        <div className="review-header-block">
          <span className="review-step-badge">FINAL STEP 05/05</span>
          <h2>Review Your Registration</h2>
          <p className="review-subtitle">
            Verify your information before completing registration and launching secure checkout.
          </p>
        </div>

        {/* Security & Biometrics Alert Banner */}
        <div className="review-notice-banner">
          <div className="review-notice-icon-box">
            <ShieldCheck size={26} />
          </div>
          <div className="review-notice-body">
            <div className="review-notice-tag">ZERO HARDWARE ENROLLMENT REQUIRED</div>
            <h4>Instant Digital Activation & Secure Razorpay Checkout</h4>
            <p>
              Fingerprint enrollment is not required. Save your registration, then pay securely with Razorpay.
              Your membership activates after payment verification. Capacity is confirmed during activation.
            </p>
          </div>
        </div>

        {/* Review Cards Grid */}
        <div className="review-cards-grid">
          {/* Card 1: Personal Details */}
          <div className="review-card">
            <div className="review-card-head">
              <div className="review-card-title">
                <User size={18} className="review-title-icon" />
                <span>Personal Details</span>
              </div>
              <button
                type="button"
                className="review-edit-btn"
                onClick={() => setCurrentStep(0)}
                title="Edit Personal Details"
              >
                <Edit3 size={13} /> Edit
              </button>
            </div>
            <div className="review-card-body">
              <div className="review-profile-pic-row">
                {basicData.profilePicture ? (
                  <img src={basicData.profilePicture} alt="Profile" className="review-profile-avatar-img" />
                ) : (
                  <div className="review-profile-avatar-placeholder">
                    {((basicData.firstName?.[0] || '') + (basicData.lastName?.[0] || '')).toUpperCase() || 'VF'}
                  </div>
                )}
                <div>
                  <h4 className="review-profile-name">{basicData.firstName} {basicData.lastName}</h4>
                  <span className="review-profile-sub">
                    {basicData.profilePicture ? 'Profile Picture Selected' : 'Default Initials Avatar'}
                  </span>
                </div>
              </div>
              <div className="review-row">
                <span className="review-label">Name</span>
                <span className="review-value review-highlight-val">
                  {basicData.firstName} {basicData.lastName}
                </span>
              </div>
              <div className="review-row">
                <span className="review-label">Email</span>
                <span className="review-value">{basicData.email || '—'}</span>
              </div>
              <div className="review-row">
                <span className="review-label">Mobile</span>
                <span className="review-value">{basicData.mobile || '—'}</span>
              </div>
              <div className="review-row">
                <span className="review-label">DOB</span>
                <span className="review-value">{basicData.dateOfBirth || '—'}</span>
              </div>
              {basicData.gender && (
                <div className="review-row">
                  <span className="review-label">Gender</span>
                  <span className="review-value" style={{ textTransform: 'capitalize' }}>
                    {basicData.gender}
                  </span>
                </div>
              )}
              {basicData.emergencyContactName && (
                <div className="review-row">
                  <span className="review-label">Emergency</span>
                  <span className="review-value">
                    {basicData.emergencyContactName} {basicData.emergencyContactPhone && `(${basicData.emergencyContactPhone})`}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Card 2: Health Details */}
          <div className="review-card">
            <div className="review-card-head">
              <div className="review-card-title">
                <Activity size={18} className="review-title-icon" />
                <span>Health Details</span>
              </div>
              <button
                type="button"
                className="review-edit-btn"
                onClick={() => setCurrentStep(1)}
                title="Edit Health Details"
              >
                <Edit3 size={13} /> Edit
              </button>
            </div>
            <div className="review-card-body">
              {/* Stat Chips */}
              <div className="review-stats-chips">
                <div className="review-stat-chip">
                  <span className="chip-label">HEIGHT</span>
                  <strong>{healthData.height ? `${healthData.height} cm` : '—'}</strong>
                </div>
                <div className="review-stat-chip">
                  <span className="chip-label">WEIGHT</span>
                  <strong>{healthData.weight ? `${healthData.weight} kg` : '—'}</strong>
                </div>
                {bmi && (
                  <div className="review-stat-chip">
                    <span className="chip-label">BMI</span>
                    <strong>{bmi.value} <small>({bmi.category})</small></strong>
                  </div>
                )}
              </div>

              <div className="review-row">
                <span className="review-label">Fitness Goal</span>
                <span className="review-goal-badge">
                  {formatGoal(healthData.fitnessGoal)}
                </span>
              </div>
              <div className="review-row">
                <span className="review-label">Experience</span>
                <span className="review-value">{formatExperience(healthData.exerciseExperience)}</span>
              </div>
              <div className="review-row">
                <span className="review-label">Medical Consent</span>
                <span className="review-consent-pill">
                  <CheckCircle2 size={13} /> Signed & Agreed
                </span>
              </div>
              {healthData.healthNotes && (
                <div className="review-row">
                  <span className="review-label">Health Notes</span>
                  <span className="review-value">{healthData.healthNotes}</span>
                </div>
              )}
            </div>
          </div>

          {/* Card 3: Membership Details */}
          <div className="review-card review-card-plan">
            <div className="review-card-head">
              <div className="review-card-title">
                <Sparkles size={18} className="review-title-icon" />
                <span>Membership</span>
              </div>
              <button
                type="button"
                className="review-edit-btn"
                onClick={() => setCurrentStep(2)}
                title="Change Membership Plan"
              >
                <Edit3 size={13} /> Change
              </button>
            </div>
            <div className="review-card-body">
              <div className="review-plan-banner">
                <div className="plan-name-wrap">
                  <span className="plan-tag">
                    {selectedPlans.length > 1 ? `SELECTED PACKAGES (${selectedPlans.length})` : 'SELECTED PLAN'}
                  </span>
                  <h3>{selectedPlansLabel || 'Membership'}</h3>
                </div>
                <div className="plan-price-wrap">
                  <span className="price-tag">₹{totalSelectedPrice.toLocaleString('en-IN')}</span>
                  <small>Full Access</small>
                </div>
              </div>

              <div className="review-row">
                <span className="review-label">Service Period</span>
                <span className="review-value">
                  {new Date(`${serviceStartDate}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                  {computedEndDate ? ` — ${computedEndDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}` : ''}
                </span>
              </div>

              <div className="review-row">
                <span className="review-label">Requested time slot</span>
                <span className="review-slot-pill">
                  <Clock size={13} /> {selectedSlot?.name || 'Assigned'} ({selectedSlot?.startTime || '10:00'} - {selectedSlot?.endTime || '13:00'})
                </span>
              </div>

              <div className="review-row">
                <span className="review-label">Trainer</span>
                <span className="review-value">
                  {selectedTrainer ? (
                    <span className="review-trainer-name">
                      {selectedTrainer.fullName} ({selectedTrainer.specialization || 'Trainer'})
                    </span>
                  ) : (
                    <span className="review-self-guided">Self-Guided (No Trainer)</span>
                  )}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Order Breakdown / Receipt Summary */}
        <div className="review-receipt-summary">
          <div className="receipt-head">
            <span className="receipt-head-title">SUMMARY RECEIPT</span>
            <span className="receipt-badge">PAY AT GYM RECEPTION</span>
          </div>
          <div className="receipt-lines">
            {selectedPlans.map((pkg) => (
              <div key={pkg._id} className="receipt-line">
                <span>{pkg.name} ({pkg.duration} {pkg.duration === 1 ? 'Month' : 'Months'})</span>
                <span>₹{Number(pkg.price || 0).toLocaleString('en-IN')}</span>
              </div>
            ))}
            {admissionFee > 0 && (
              <div className="receipt-line">
                <span>One-Time Admission Fee (New Member)</span>
                <span>₹{admissionFee.toLocaleString('en-IN')}</span>
              </div>
            )}
            <div className="receipt-line">
              <span>Slot Reservation &amp; Facility Pass</span>
              <span className="receipt-free">Included</span>
            </div>
            <div className="receipt-line">
              <span>Digital Onboarding &amp; Studio Access</span>
              <span className="receipt-free">FREE</span>
            </div>
            <div className="receipt-divider" />
            <div className="receipt-line receipt-total">
              <div>
                <strong>Total Amount Payable</strong>
                <small>Pay via Cash, UPI, or Card at Gym Reception (Full or Part)</small>
              </div>
              <strong className="receipt-price-total">₹{totalSelectedPrice.toLocaleString('en-IN')}</strong>
            </div>
          </div>
        </div>

        {/* Account Password Setup (Final Step) */}
        <div className="review-card" style={{ marginTop: '4px' }}>
          <div className="review-card-head">
            <div className="review-card-title">
              <Lock size={18} className="review-title-icon" />
              <span>Create Account Password</span>
            </div>
            <span className="reg-optional-pill" style={{ color: '#deff34', borderColor: 'rgba(222,255,52,0.3)' }}>Required to Activate</span>
          </div>
          <div className="review-card-body">
            <div className="form-grid" style={{ marginBottom: 0 }}>
              <div className="form-field-group">
                <label className="form-field-label">
                  <span>Create Password <span className="req-star">*</span></span>
                  {fieldTouched.password && basicData.password && !fieldErrors.password && (
                    <span className="field-success-msg" style={{ margin: 0 }}>
                      <Check size={12} /> Strong
                    </span>
                  )}
                </label>
                <div className="form-field-input-wrap reg-icon-input" style={{ position: 'relative' }}>
                  <Lock size={15} className="reg-input-icon" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={basicData.password}
                    onChange={e => handlePasswordChange(e.target.value)}
                    onBlur={() => handleBlur('password', validateRegistrationPassword)}
                    placeholder="At least 8 chars (A-Z, a-z, 0-9, !@#)"
                    className={fieldTouched.password && fieldErrors.password ? 'input-has-error' : (fieldTouched.password && basicData.password && !fieldErrors.password ? 'input-is-valid' : '')}
                    style={{ paddingRight: '40px' }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: '#86868b', cursor: 'pointer', padding: 0 }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {fieldTouched.password && fieldErrors.password && (
                  <div className="field-error-msg">
                    <AlertCircle size={13} /> {fieldErrors.password}
                  </div>
                )}
                {basicData.password && (
                  <div className="password-criteria-box">
                    <div className={`password-criteria-item ${passwordCriteria.minLength ? 'met' : ''}`}>
                      {passwordCriteria.minLength ? <Check size={12} strokeWidth={3} /> : <span>•</span>}
                      At least 8 characters
                    </div>
                    <div className={`password-criteria-item ${passwordCriteria.hasUpper && passwordCriteria.hasLower ? 'met' : ''}`}>
                      {passwordCriteria.hasUpper && passwordCriteria.hasLower ? <Check size={12} strokeWidth={3} /> : <span>•</span>}
                      Upper & lower letters
                    </div>
                    <div className={`password-criteria-item ${passwordCriteria.hasNumber ? 'met' : ''}`}>
                      {passwordCriteria.hasNumber ? <Check size={12} strokeWidth={3} /> : <span>•</span>}
                      At least 1 number
                    </div>
                    <div className={`password-criteria-item ${passwordCriteria.hasSpecial ? 'met' : ''}`}>
                      {passwordCriteria.hasSpecial ? <Check size={12} strokeWidth={3} /> : <span>•</span>}
                      Special char (!@#$...)
                    </div>
                  </div>
                )}
              </div>

              <div className="form-field-group">
                <label className="form-field-label">
                  <span>Confirm Password <span className="req-star">*</span></span>
                  {fieldTouched.confirmPassword && basicData.confirmPassword && !fieldErrors.confirmPassword && (
                    <span className="field-success-msg" style={{ margin: 0 }}>
                      <Check size={12} /> Match
                    </span>
                  )}
                </label>
                <div className="form-field-input-wrap reg-icon-input" style={{ position: 'relative' }}>
                  <Lock size={15} className="reg-input-icon" />
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={basicData.confirmPassword}
                    onChange={e => handleConfirmPasswordChange(e.target.value)}
                    onBlur={() => handleBlur('confirmPassword', (val) => validateConfirmPassword(basicData.password, val))}
                    placeholder="Re-type your password"
                    className={fieldTouched.confirmPassword && fieldErrors.confirmPassword ? 'input-has-error' : (fieldTouched.confirmPassword && basicData.confirmPassword && !fieldErrors.confirmPassword ? 'input-is-valid' : '')}
                    style={{ paddingRight: '40px' }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: '#86868b', cursor: 'pointer', padding: 0 }}
                  >
                    {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {fieldTouched.confirmPassword && fieldErrors.confirmPassword && (
                  <div className="field-error-msg">
                    <AlertCircle size={13} /> {fieldErrors.confirmPassword}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="form-actions review-actions">
          <button type="button" className="outline-btn" onClick={() => setCurrentStep(4)}>
            <ArrowLeft size={16} /> Back
          </button>
          <button
            type="button"
            className="lime-btn review-pay-btn"
            onClick={handleCompleteRegistration}
            disabled={loading || !selectedPlan || !selectedSlot}
          >
            {loading ? (
              <><Loader2 className="animate-spin" size={18} /> Processing Registration...</>
            ) : (
              <><ShieldCheck size={18} /> Complete Registration (₹{totalSelectedPrice.toLocaleString('en-IN')})</>
            )}
          </button>
        </div>

        {/* Security Footer Notes */}
        <div className="review-security-footer">
          <span><ShieldCheck size={13} /> 256-Bit Bank-Grade Encryption</span>
          <span>•</span>
          <span><CreditCard size={13} /> UPI / Cards / NetBanking</span>
          <span>•</span>
          <span><CheckCircle2 size={13} /> Instant Activation</span>
        </div>
      </div>
    );
  };

  const progressPercent = completed
    ? 100
    : Math.round(((currentStep + 1) / STEPS.length) * 100);

  return (
    <main className="auth-page registration-page">
      <LuxuryLoader
        show={loading || uploadingAvatar}
        title={uploadingAvatar ? 'Uploading Photo' : loadingMessage.title}
        subtitle={uploadingAvatar ? 'Storing your profile image securely...' : loadingMessage.subtitle}
      />
      <LuxuryToast toast={toast} onClose={() => setToast(null)} />
      <section className="auth-art">
        <Brand onClick={() => navigate('/')} subtitle="UNISEX FITNESS STUDIO" size="md" />
        <div className="reg-art-body">
          <p className="eyebrow">JOIN VINO FITNESS STUDIO</p>
          <h1>BEGIN YOUR<br /><em>FITNESS JOURNEY.</em></h1>
          <p>Register in minutes and start your transformation at Vino Fitness Studio.</p>
          <div className="reg-art-underline" />

          <div className="reg-art-perks">
            <div className="reg-art-perk-card">
              <span className="reg-art-perk-icon"><Dumbbell size={18} /></span>
              <div>
                <strong>State-of-the-art Equipment</strong>
                <span>Train with the best</span>
              </div>
            </div>
            <div className="reg-art-perk-card">
              <span className="reg-art-perk-icon"><Users size={18} /></span>
              <div>
                <strong>Certified Trainers</strong>
                <span>Expert guidance for real results</span>
              </div>
            </div>
            <div className="reg-art-perk-card">
              <span className="reg-art-perk-icon"><Heart size={18} /></span>
              <div>
                <strong>Flexible Memberships</strong>
                <span>Plans for every fitness goal</span>
              </div>
            </div>
          </div>

          {selectedPlans.length > 0 && (
            <div className="reg-art-plan-preview">
              <span className="reg-art-plan-label">
                {selectedPlans.length > 1 ? `SELECTED PACKAGES (${selectedPlans.length})` : 'SELECTED MEMBERSHIP'}
              </span>
              <div className="reg-art-plan-row">
                <strong>{selectedPlansLabel}</strong>
                <span>₹{totalSelectedPrice.toLocaleString('en-IN')}</span>
              </div>
              {selectedSlot && (
                <small>{selectedSlot.name} • {selectedSlot.startTime} – {selectedSlot.endTime}</small>
              )}
            </div>
          )}
        </div>
      </section>
      <section className="auth-form registration-form-container">
        <div className="reg-top-nav">
          <button type="button" className="back" onClick={() => navigate('/')}>
            <ArrowLeft size={16} /> Back to Home
          </button>
          <div className="reg-top-nav-right">
            <button
              type="button"
              className="reg-login-pill"
              onClick={() => navigate('/login')}
            >
              <span>Already have an account?</span>
              <strong><User size={13} /> Login</strong>
            </button>
          </div>
        </div>

        <div className="reg-main-card">
          <div className="reg-progress-wrap">
            <div className="reg-progress-track">
              <div className="reg-progress-fill" style={{ width: `${progressPercent}%` }} />
            </div>
            <div className="stepper">
              {STEPS.map((step, index) => {
                const isActive = index === currentStep && !completed;
                const isDone = completed || index < currentStep;
                const isClickable = !completed && registrationStatus === 'in_progress' && index < currentStep;
                return (
                  <button
                    key={step.id}
                    type="button"
                    disabled={!isClickable}
                    onClick={() => isClickable && setCurrentStep(index)}
                    className={`step ${isActive ? 'active' : ''} ${isDone ? 'completed' : ''} ${isClickable ? 'clickable' : ''}`}
                  >
                    <step.icon size={16} />
                    <span>{step.title}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="error-message" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <span>{error}</span>
              {completed && registrationStatus !== 'completed' && /unavailable|no longer available/i.test(error) && (
                <button
                  type="button"
                  className="outline-btn"
                  disabled={loading}
                  onClick={handleChangeMembershipPlan}
                  style={{ padding: '6px 14px', fontSize: '12.5px' }}
                >
                  Change Membership Plan
                </button>
              )}
            </div>
          )}

          {completed ? (
            <section className="review-step completed-step">
              <div className="completed-card">
                <div className="completed-icon-wrap">
                  <Check size={44} />
                </div>
                <span className="reg-step-eyebrow" style={{ marginBottom: '6px' }}>
                  {registrationStatus === 'completed' ? 'MEMBERSHIP ACTIVE' : 'STEP 06 OF 06 • SECURE CHECKOUT'}
                </span>
                <h2>{registrationStatus === 'completed' ? 'Membership Activated!' : 'Registration Saved — Ready for Payment'}</h2>
                <p className="completed-desc">
                  {registrationStatus === 'completed'
                    ? 'Your payment has been verified. Welcome to Vino Fitness Studio! Sign in to access your member dashboard.'
                    : 'Your profile has been saved securely. Please complete payment at Gym Reception (Cash / UPI / Card) to activate your membership.'}
                </p>

                {selectedPlans.length > 0 && (
                  <div className="completed-summary-box">
                    <div className="completed-summary-item">
                      <span>{selectedPlans.length > 1 ? 'Membership Packages' : 'Membership Plan'}</span>
                      <strong>{selectedPlansLabel}</strong>
                    </div>
                    <div className="completed-summary-item">
                      <span>Time Slot</span>
                      <strong>{selectedSlot ? `${selectedSlot.name} (${selectedSlot.startTime} – ${selectedSlot.endTime})` : '—'}</strong>
                    </div>
                    <div className="completed-summary-item">
                      <span>Total Payable</span>
                      <strong className="accent-price">₹{totalSelectedPrice.toLocaleString('en-IN')}</strong>
                    </div>
                  </div>
                )}

                <div className="completed-actions">
                  {registrationStatus === 'completed' ? (
                    <button className="lime-btn" onClick={() => navigate('/login')}>
                      Sign in to Member Dashboard <ArrowRight size={16} />
                    </button>
                  ) : (
                    <>
                      <button className="lime-btn" onClick={() => navigate('/login')}>
                        Sign in to Member Dashboard <ArrowRight size={16} />
                      </button>
                      <button className="outline-btn" disabled={loading} onClick={handleChangeMembershipPlan}>
                        <Edit3 size={16} /> Change Membership Plan
                      </button>
                      <button className="outline-btn" disabled={loading} onClick={() => restoreDraft(false)}>
                        Refresh Payment Status
                      </button>
                    </>
                  )}
                </div>
                {registrationStatus !== 'completed' && (
                  <small className="completed-help">
                    If you closed the payment window, click "Pay with Razorpay" above to retry, or change your membership plan anytime before paying.
                  </small>
                )}
              </div>
            </section>
          ) : (
            renderStep()
          )}
        </div>

      </section>
      <AvatarLightbox
        src={dpLightboxOpen ? basicData.profilePicture : null}
        title={`${basicData.firstName} ${basicData.lastName}`.trim() || 'Profile Photo'}
        subtitle="Profile Picture"
        onClose={() => setDpLightboxOpen(false)}
      />
    </main>
  );
}
