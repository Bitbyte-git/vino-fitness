import { useEffect, useState } from 'react';
import { api } from '../services';
import { hashPassword } from '../utils/crypto';
import { INDIA_STATES_DISTRICTS, INDIAN_STATES, isPincodeValidForState } from '../utils/indiaLocations';
import { UserPlus, Calendar, CreditCard, CheckCircle2, AlertCircle, Loader2, RotateCcw } from 'lucide-react';

const addMonths = (dateStr, months) => {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.getDate();
  d.setMonth(d.getMonth() + Number(months || 1));
  if (d.getDate() < day) d.setDate(0);
  return d.toISOString().slice(0, 10);
};

const todayStr = () => new Date().toISOString().slice(0, 10);

const initialForm = () => {
  const today = todayStr();
  return {
    fullName: '',
    email: '',
    password: '',
    mobileNumber: '',
    dateOfBirth: '',
    gender: 'male',
    doorNo: '',
    streetName: '',
    landmark: '',
    state: 'Tamil Nadu',
    district: 'Salem',
    pincode: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    height: '',
    weight: '',
    fitnessGoal: 'general_fitness',
    planId: '',
    slotId: '',
    trainerId: '',
    paymentDate: today,
    startDate: today,
    endDate: addMonths(today, 1),
    admissionFee: '0',
    discountAmount: '0',
    discountReason: '',
    paymentModeType: 'full', // full | part | unpaid
    amountPaid: '',
    paymentMethod: 'cash',
    notes: '',
  };
};

export default function AddOldMember({ onSuccessRedirect }) {
  const [form, setForm] = useState(initialForm);
  const [plans, setPlans] = useState([]);
  const [slots, setSlots] = useState([]);
  const [trainers, setTrainers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    const loadOptions = async () => {
      setFetching(true);
      try {
        const [plansRes, slotsRes, trainersRes] = await Promise.all([
          api.get('/membership-plans'),
          api.get('/time-slots'),
          api.get('/trainers'),
        ]);
        if (!active) return;
        const planList = plansRes.data?.data || [];
        const slotList = slotsRes.data?.data || [];
        const trainerList = trainersRes.data?.data?.trainers || trainersRes.data?.data || [];
        setPlans(planList);
        setSlots(slotList);
        setTrainers(trainerList);
        if (planList.length > 0) {
          const firstPlan = planList[0];
          setForm((prev) => {
            const total = Number(firstPlan.price || 0) + Number(prev.admissionFee || 0);
            return {
              ...prev,
              planId: firstPlan._id,
              slotId: slotList[0]?._id || '',
              endDate: addMonths(prev.startDate, firstPlan.duration || 1),
              amountPaid: prev.paymentModeType === 'full' ? String(total) : prev.amountPaid,
            };
          });
        }
      } catch (err) {
        if (active) setError(err.response?.data?.error || 'Failed to load plans, slots, or trainers.');
      } finally {
        if (active) setFetching(false);
      }
    };
    loadOptions();
    return () => { active = false; };
  }, []);

  const selectedPlan = plans.find((p) => p._id === form.planId);
  const planPrice = Number(selectedPlan?.price || 0);
  const admissionFeeNum = Math.max(0, Number(form.admissionFee || 0));
  const grossTotal = Math.round((planPrice + admissionFeeNum) * 100) / 100;
  const maxDiscount = Math.round(grossTotal * 0.8 * 100) / 100;
  const rawDiscountNum = Math.max(0, Number(form.discountAmount || 0));
  const discountExceedsCap = rawDiscountNum > maxDiscount;
  const discountNum = Math.max(0, Math.min(maxDiscount, rawDiscountNum));
  const totalAmount = Math.max(0, Math.round((grossTotal - discountNum) * 100) / 100);
  const paidNum = form.paymentModeType === 'full'
    ? totalAmount
    : form.paymentModeType === 'unpaid'
      ? 0
      : Math.max(0, Math.min(totalAmount, Number(form.amountPaid || 0)));
  const pendingBalance = Math.max(0, Math.round((totalAmount - paidNum) * 100) / 100);

  const updateField = (key, value) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'state') {
        next.district = '';
      }
      if (key === 'planId') {
        const p = plans.find((item) => item._id === value);
        if (p) {
          next.endDate = addMonths(next.startDate, p.duration || 1);
          const newTotal = Number(p.price || 0) + Math.max(0, Number(next.admissionFee || 0));
          if (next.paymentModeType === 'full') next.amountPaid = String(newTotal);
        }
      }
      if (key === 'paymentDate') {
        // Couple payment date with subscription period by default
        next.startDate = value;
        const p = plans.find((item) => item._id === next.planId);
        next.endDate = addMonths(value, p?.duration || 1);
      }
      if (key === 'startDate') {
        const p = plans.find((item) => item._id === next.planId);
        next.endDate = addMonths(value, p?.duration || 1);
      }
      if (key === 'admissionFee' && next.paymentModeType === 'full') {
        const p = plans.find((item) => item._id === next.planId);
        next.amountPaid = String(Number(p?.price || 0) + Math.max(0, Number(value || 0)));
      }
      if (key === 'paymentModeType') {
        const p = plans.find((item) => item._id === next.planId);
        const tot = Number(p?.price || 0) + Math.max(0, Number(next.admissionFee || 0));
        if (value === 'full') next.amountPaid = String(tot);
        else if (value === 'unpaid') next.amountPaid = '0';
        else next.amountPaid = '';
      }
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (form.pincode && !isPincodeValidForState(form.state, form.pincode)) {
      setError(`Pincode ${form.pincode} does not belong to ${form.state}.`);
      return;
    }
    if (discountExceedsCap) {
      setError(`Discount cannot exceed 80% of bill amount (max ₹${maxDiscount.toLocaleString('en-IN')}).`);
      return;
    }

    setLoading(true);
    try {
      const hashedPassword = await hashPassword(form.password);
      const composedAddress = [
        form.doorNo,
        form.streetName,
        form.landmark,
        form.district,
        form.state,
      ].filter(Boolean).join(', ') + (form.pincode ? ` - ${form.pincode}` : '');

      const res = await api.post('/members/legacy', {
        email: form.email,
        password: hashedPassword,
        fullName: form.fullName,
        mobileNumber: form.mobileNumber,
        dateOfBirth: form.dateOfBirth,
        gender: form.gender,
        address: composedAddress,
        addressDetails: {
          doorNo: form.doorNo,
          streetName: form.streetName,
          landmark: form.landmark,
          district: form.district,
          state: form.state,
          pincode: form.pincode,
        },
        emergencyContactName: form.emergencyContactName,
        emergencyContactPhone: form.emergencyContactPhone,
        height: Number(form.height),
        weight: Number(form.weight),
        fitnessGoal: form.fitnessGoal,
        planId: form.planId,
        slotId: form.slotId,
        trainerId: form.trainerId || undefined,
        startDate: form.startDate,
        endDate: form.endDate,
        admissionFee: admissionFeeNum,
        discountAmount: discountNum,
        discountReason: form.discountReason,
        totalAmount,
        amountPaid: paidNum,
        paymentMethod: form.paymentMethod,
        paymentDate: form.paymentDate,
        notes: form.notes,
      });

      setSuccess(res.data?.message || 'Old member added successfully!');
      setForm((prev) => ({
        ...initialForm(),
        planId: prev.planId,
        slotId: prev.slotId,
      }));
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to add old member.');
    } finally {
      setLoading(false);
    }
  };

  if (fetching) {
    return (
      <div className="dash-content">
        <div className="table-card" style={{ padding: '40px', textAlign: 'center' }}>
          <Loader2 size={24} className="spin" />
          <p style={{ marginTop: '10px', color: 'var(--muted)' }}>Loading plans, slots &amp; trainers...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="dash-content">
      <div className="welcome">
        <div>
          <h2>Add Old / Existing Member</h2>
          <p>Onboard legacy gym members with their past payment date, subscription period, admission fee &amp; part/full balance.</p>
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          <button type="button" className="outline-btn" onClick={() => setForm(initialForm())}>
            <RotateCcw size={14} /> Reset
          </button>
          {onSuccessRedirect && (
            <button type="button" className="outline-btn" onClick={onSuccessRedirect}>
              View Members
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="table-card management-message error-message" role="alert" style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertCircle size={16} /> {error}
        </div>
      )}
      {success && (
        <div className="table-card management-message" role="status" style={{ marginBottom: '16px', borderColor: 'rgba(74, 222, 128, 0.4)', color: '#4ade80', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CheckCircle2 size={16} /> {success}
        </div>
      )}

      <form onSubmit={handleSubmit} className="table-card old-member-form">
        <section className="old-member-section">
          <h3 className="old-member-section-title">
            <UserPlus size={18} /> 1. Member &amp; Login Details
          </h3>
          <div className="old-member-grid">
          <label className="form-field-group">
            <span className="form-field-label">Full Name *</span>
            <input required value={form.fullName} onChange={(e) => updateField('fullName', e.target.value)} placeholder="e.g. Karthik Raja" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Email Address *</span>
            <input required type="email" value={form.email} onChange={(e) => updateField('email', e.target.value)} placeholder="member@example.com" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Portal Password *</span>
            <input required type="password" minLength={8} value={form.password} onChange={(e) => updateField('password', e.target.value)} placeholder="Min 8 characters" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Mobile Number *</span>
            <input required maxLength={10} value={form.mobileNumber} onChange={(e) => updateField('mobileNumber', e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="10-digit mobile" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Date of Birth *</span>
            <input required type="date" value={form.dateOfBirth} onChange={(e) => updateField('dateOfBirth', e.target.value)} />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Gender *</span>
            <select value={form.gender} onChange={(e) => updateField('gender', e.target.value)}>
              <option value="male">Male</option>
              <option value="female">Female</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Emergency Contact Name *</span>
            <input required value={form.emergencyContactName} onChange={(e) => updateField('emergencyContactName', e.target.value)} placeholder="Contact person" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Emergency Contact Phone *</span>
            <input required maxLength={10} value={form.emergencyContactPhone} onChange={(e) => updateField('emergencyContactPhone', e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="10-digit phone" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Door No / Flat No</span>
            <input value={form.doorNo} onChange={(e) => updateField('doorNo', e.target.value)} placeholder="e.g. 12/4" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Street Name</span>
            <input value={form.streetName} onChange={(e) => updateField('streetName', e.target.value)} placeholder="e.g. Car Street" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Landmark</span>
            <input value={form.landmark} onChange={(e) => updateField('landmark', e.target.value)} placeholder="e.g. Near Bus Stand" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">State (India)</span>
            <select value={form.state} onChange={(e) => updateField('state', e.target.value)}>
              <option value="">Select State</option>
              {INDIAN_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
          </label>
          <label className="form-field-group">
            <span className="form-field-label">District</span>
            <select value={form.district} disabled={!form.state} onChange={(e) => updateField('district', e.target.value)}>
              <option value="">Select District</option>
              {(INDIA_STATES_DISTRICTS[form.state] || []).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Pincode</span>
            <input maxLength={6} value={form.pincode} onChange={(e) => updateField('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit pincode" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Height (cm) *</span>
            <input required type="number" min={1} max={300} value={form.height} onChange={(e) => updateField('height', e.target.value)} placeholder="172" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Weight (kg) *</span>
            <input required type="number" min={1} max={500} value={form.weight} onChange={(e) => updateField('weight', e.target.value)} placeholder="70" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Fitness Goal *</span>
            <select value={form.fitnessGoal} onChange={(e) => updateField('fitnessGoal', e.target.value)}>
              <option value="general_fitness">General Fitness</option>
              <option value="weight_loss">Weight Loss</option>
              <option value="muscle_gain">Muscle Gain</option>
              <option value="strength">Strength</option>
              <option value="flexibility">Flexibility</option>
            </select>
          </label>
          </div>
        </section>

        <section className="old-member-section">
          <h3 className="old-member-section-title">
            <Calendar size={18} /> 2. Subscription Period &amp; Schedule
          </h3>
          <div className="old-member-grid">
          <label className="form-field-group">
            <span className="form-field-label">Membership Plan *</span>
            <select required value={form.planId} onChange={(e) => updateField('planId', e.target.value)}>
              {plans.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name} — ₹{Number(p.price || 0).toLocaleString('en-IN')} ({p.duration}m)
                </option>
              ))}
            </select>
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Time Slot *</span>
            <select required value={form.slotId} onChange={(e) => updateField('slotId', e.target.value)}>
              {slots.map((s) => (
                <option key={s._id} value={s._id}>
                  {s.name} ({s.startTime} – {s.endTime})
                </option>
              ))}
            </select>
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Trainer (Optional)</span>
            <select value={form.trainerId} onChange={(e) => updateField('trainerId', e.target.value)}>
              <option value="">No Trainer Assigned</option>
              {trainers.map((t) => (
                <option key={t._id} value={t._id}>{t.fullName} ({t.trainerId})</option>
              ))}
            </select>
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Payment Date (Coupled) *</span>
            <input required type="date" value={form.paymentDate} onChange={(e) => updateField('paymentDate', e.target.value)} />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Subscription Start Date *</span>
            <input required type="date" value={form.startDate} onChange={(e) => updateField('startDate', e.target.value)} />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Subscription End Date *</span>
            <input required type="date" value={form.endDate} onChange={(e) => updateField('endDate', e.target.value)} />
          </label>
          </div>
        </section>

        <section className="old-member-section">
          <h3 className="old-member-section-title">
            <CreditCard size={18} /> 3. Admission Fee &amp; Payment (Cash / UPI / Part / Full)
          </h3>
          <div className="old-member-grid">
          <label className="form-field-group">
            <span className="form-field-label">Admission Fee (INR)</span>
            <input type="number" min={0} value={form.admissionFee} onChange={(e) => updateField('admissionFee', e.target.value)} placeholder="0 for old member" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Fee Reduction / Discount (INR) — Max 80% (₹{maxDiscount.toLocaleString('en-IN')})</span>
            <input
              type="number"
              min={0}
              max={maxDiscount}
              step="any"
              value={form.discountAmount}
              onChange={(e) => {
                const raw = e.target.value;
                if (raw !== '' && Number(raw) > maxDiscount) {
                  setError(`Discount cannot exceed 80% of bill amount (max ₹${maxDiscount.toLocaleString('en-IN')}).`);
                } else {
                  setError('');
                }
                updateField('discountAmount', raw);
              }}
              placeholder="0"
            />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Discount Reason (Optional)</span>
            <input value={form.discountReason} onChange={(e) => updateField('discountReason', e.target.value)} placeholder="e.g. Loyalty / Referral discount" />
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Payment Type *</span>
            <select value={form.paymentModeType} onChange={(e) => updateField('paymentModeType', e.target.value)}>
              <option value="full">Full Payment (₹{totalAmount.toLocaleString('en-IN')})</option>
              <option value="part">Part / Instalment Payment</option>
              <option value="unpaid">Pending (₹0 Paid Now)</option>
            </select>
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Mode of Payment *</span>
            <select value={form.paymentMethod} onChange={(e) => updateField('paymentMethod', e.target.value)}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
            </select>
          </label>
          <label className="form-field-group">
            <span className="form-field-label">Amount Paid Now (INR)</span>
            <input
              type="number"
              min={0}
              max={totalAmount}
              disabled={form.paymentModeType !== 'part'}
              value={form.paymentModeType === 'full' ? totalAmount : form.paymentModeType === 'unpaid' ? 0 : form.amountPaid}
              onChange={(e) => updateField('amountPaid', e.target.value)}
              placeholder="Enter instalment amount"
            />
          </label>
          <label className="form-field-group" style={{ gridColumn: '1 / -1' }}>
            <span className="form-field-label">Comments / Payment Notes</span>
            <input
              value={form.notes}
              onChange={(e) => updateField('notes', e.target.value)}
              placeholder="e.g. Old member migrated, paid 1st instalment via UPI on 01-Dec-2026"
            />
          </label>
          </div>
        </section>

        <div className="old-member-summary-bar">
          <div className="old-member-summary-stats">
            <div className="old-member-stat">
              <span>Plan</span>
              <strong>₹{planPrice.toLocaleString('en-IN')}</strong>
            </div>
            <div className="old-member-stat">
              <span>Admission</span>
              <strong>₹{admissionFeeNum.toLocaleString('en-IN')}</strong>
            </div>
            {discountNum > 0 && (
              <div className="old-member-stat">
                <span>Discount</span>
                <strong style={{ color: '#4ade80' }}>-₹{discountNum.toLocaleString('en-IN')}</strong>
              </div>
            )}
            <div className="old-member-stat">
              <span>Total</span>
              <strong style={{ color: 'var(--color-primary, #C6FF00)' }}>₹{totalAmount.toLocaleString('en-IN')}</strong>
            </div>
            <div className="old-member-stat">
              <span>Pending</span>
              <strong style={{ color: pendingBalance > 0 ? '#f87171' : '#4ade80' }}>₹{pendingBalance.toLocaleString('en-IN')}</strong>
            </div>
          </div>
          <button type="submit" className="lime-btn" disabled={loading}>
            {loading ? <Loader2 size={16} className="spin" /> : <UserPlus size={16} />}
            {loading ? 'Saving Member...' : 'Add Old Member'}
          </button>
        </div>
      </form>
    </div>
  );
}
