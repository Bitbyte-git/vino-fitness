/**
 * Strict Data Validation Utility for Vino Fitness Studio
 * Enforces real-time validation for Login & Registration forms
 */

// Email regex matching standard RFC 5322 format
export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// Indian mobile number: 10 digits starting with 6, 7, 8, or 9
export const PHONE_REGEX = /^[6-9]\d{9}$/;

export function validateEmail(email) {
  if (!email || !email.trim()) {
    return 'Email address is required.';
  }
  const clean = email.trim();
  if (clean.length > 254) {
    return 'Email address cannot exceed 254 characters.';
  }
  if (!EMAIL_REGEX.test(clean)) {
    return 'Enter a valid email address (e.g. name@domain.com).';
  }
  return '';
}

export function validateLoginPassword(password) {
  if (!password) {
    return 'Password is required.';
  }
  if (password.length < 6) {
    return 'Password must be at least 6 characters.';
  }
  return '';
}

export function checkPasswordCriteria(password = '') {
  return {
    minLength: password.length >= 8,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[!@#$%^&*(),.?":{}|<>]/.test(password),
  };
}

export function validateRegistrationPassword(password) {
  if (!password) {
    return 'Password is required.';
  }
  if (password.length < 8) {
    return 'Password must be at least 8 characters.';
  }
  if (password.length > 72) {
    return 'Password cannot exceed 72 characters.';
  }
  const criteria = checkPasswordCriteria(password);
  if (!criteria.hasUpper) {
    return 'Must include at least 1 uppercase letter (A-Z).';
  }
  if (!criteria.hasLower) {
    return 'Must include at least 1 lowercase letter (a-z).';
  }
  if (!criteria.hasNumber) {
    return 'Must include at least 1 number (0-9).';
  }
  if (!criteria.hasSpecial) {
    return 'Must include at least 1 special character (!@#$%^&*).';
  }
  return '';
}

export function validateConfirmPassword(password, confirmPassword) {
  if (!confirmPassword) {
    return 'Please confirm your password.';
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return '';
}

export function validateFirstName(name) {
  if (!name || !name.trim()) {
    return 'First name is required.';
  }
  const clean = name.trim();
  if (clean.length < 2) {
    return 'First name must be at least 2 characters.';
  }
  if (clean.length > 50) {
    return 'First name cannot exceed 50 characters.';
  }
  if (!/^[a-zA-Z\s'-]+$/.test(clean)) {
    return 'First name can only contain letters.';
  }
  return '';
}

export function validateLastName(name) {
  if (!name || !name.trim()) {
    return 'Last name is required.';
  }
  const clean = name.trim();
  if (clean.length < 1) {
    return 'Last name is required.';
  }
  if (clean.length > 50) {
    return 'Last name cannot exceed 50 characters.';
  }
  if (!/^[a-zA-Z\s'-]+$/.test(clean)) {
    return 'Last name can only contain letters.';
  }
  return '';
}

export function validatePhone(phone, fieldName = 'Mobile number') {
  if (!phone || !phone.trim()) {
    return `${fieldName} is required.`;
  }
  const digits = phone.replace(/\D/g, '');
  if (digits.length !== 10) {
    return `${fieldName} must be exactly 10 digits.`;
  }
  if (!/^[6-9]/.test(digits)) {
    return `${fieldName} must start with 6, 7, 8, or 9.`;
  }
  return '';
}

export function validateEmergencyPhone(phone, memberPhone) {
  const err = validatePhone(phone, 'Emergency contact phone');
  if (err) return err;
  const p1 = String(phone).replace(/\D/g, '');
  const p2 = String(memberPhone || '').replace(/\D/g, '');
  if (p1 && p2 && p1 === p2) {
    return 'Emergency phone cannot be the same as your personal mobile.';
  }
  return '';
}

export function validateEmergencyName(name) {
  if (!name || !name.trim()) {
    return 'Emergency contact name is required.';
  }
  const clean = name.trim();
  if (clean.length < 2) {
    return 'Emergency contact name must be at least 2 characters.';
  }
  if (clean.length > 100) {
    return 'Emergency contact name cannot exceed 100 characters.';
  }
  if (!/^[a-zA-Z\s'-]+$/.test(clean)) {
    return 'Emergency contact name can only contain letters.';
  }
  return '';
}

export function validateDateOfBirth(dob) {
  if (!dob || typeof dob !== 'string' || !dob.trim()) {
    return 'Date of birth is required.';
  }
  const clean = dob.trim();
  const parts = clean.split('-');
  if (parts.length !== 3) {
    return 'Please enter a valid date of birth (YYYY-MM-DD).';
  }

  const [yearStr, monthStr, dayStr] = parts;

  // Strict 4-digit numeric year validation
  if (!/^\d{4}$/.test(yearStr)) {
    return 'Year must be exactly 4 numeric digits (e.g. 1995).';
  }

  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const day = parseInt(dayStr, 10);

  if (isNaN(year) || isNaN(month) || isNaN(day)) {
    return 'Please enter a valid date of birth.';
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return 'Please enter a valid calendar date.';
  }

  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return 'Please enter a valid calendar date.';
  }

  const today = new Date();
  if (date >= today) {
    return 'Date of birth must be in the past.';
  }

  let age = today.getFullYear() - date.getFullYear();
  const m = today.getMonth() - date.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < date.getDate())) {
    age--;
  }

  if (age < 14) {
    return 'Member must be at least 14 years old to register.';
  }
  if (age > 100) {
    return 'Member age cannot exceed 100 years.';
  }

  return '';
}

export function validateGender(gender) {
  if (!gender || !['male', 'female', 'other'].includes(gender)) {
    return 'Please select your gender.';
  }
  return '';
}

export function validateAddress(address) {
  if (address && address.length > 500) {
    return 'Address cannot exceed 500 characters.';
  }
  return '';
}

export function validateHeight(height) {
  if (!height && height !== 0 && height !== '') {
    return 'Height is required.';
  }
  if (String(height).trim() === '') {
    return 'Height is required.';
  }
  const h = Number(height);
  if (isNaN(h) || h < 100 || h > 250) {
    return 'Height must be between 100 cm and 250 cm.';
  }
  return '';
}

export function validateWeight(weight) {
  if (!weight && weight !== 0 && weight !== '') {
    return 'Weight is required.';
  }
  if (String(weight).trim() === '') {
    return 'Weight is required.';
  }
  const w = Number(weight);
  if (isNaN(w) || w < 30 || w > 300) {
    return 'Weight must be between 30 kg and 300 kg.';
  }
  return '';
}

export function validateFitnessGoal(goal) {
  if (!goal) {
    return 'Please select your primary fitness goal.';
  }
  return '';
}

export function validateExerciseExperience(exp) {
  if (!exp) {
    return 'Please select your exercise experience level.';
  }
  return '';
}

export function validateOtp(otp) {
  if (!otp) {
    return 'OTP is required.';
  }
  const clean = String(otp).replace(/\D/g, '');
  if (clean.length !== 6) {
    return 'OTP must be exactly 6 digits.';
  }
  return '';
}
