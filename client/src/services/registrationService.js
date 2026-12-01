import api from './api';

const withRegistrationToken = () => {
  const token = localStorage.getItem('registrationToken');
  return token ? { headers: { 'X-Registration-Token': token } } : {};
};

export const registrationService = {
  saveBasicDetails: async (data) => {
    const response = await api.post('/registration/basic-details', data, withRegistrationToken());
    if (response.data.data?.registrationToken) {
      localStorage.setItem('registrationToken', response.data.data.registrationToken);
      localStorage.setItem('registrationTokenTime', String(Date.now()));
    }
    return response;
  },
  saveHealthDetails: (data) => api.post('/registration/health-details', data, withRegistrationToken()),
  getPlans: () => api.get('/registration/plans'),
  getSlots: (planId) => api.get('/registration/slots', { params: { planId, dayOfWeek: 'monday' } }),
  getTrainers: (slotId) => api.get('/registration/trainers', { params: { slotId } }),
  checkout: () => api.post('/registration/checkout', {}, withRegistrationToken()),
  verifyPayment: (data) => api.post('/registration/verify-payment', data, withRegistrationToken()),
  cancelCheckout: () => api.post('/registration/cancel-checkout', {}, withRegistrationToken()),
  resume: async (data) => {
    const response = await api.post('/registration/resume', data);
    if (response.data.data?.registrationToken) {
      localStorage.setItem('registrationToken', response.data.data.registrationToken);
      localStorage.setItem('registrationTokenTime', String(Date.now()));
    }
    return response;
  },
  reopen: () => api.post('/registration/reopen', {}, withRegistrationToken()),
  saveSelection: (data) => api.post('/registration/selection', data, withRegistrationToken()),
  getSummary: () => api.get('/registration/summary', withRegistrationToken()),
  complete: (data) => api.post('/registration/complete', data, withRegistrationToken()),
  uploadAvatar: (formDataOrData) => {
    const isFormData = typeof FormData !== 'undefined' && formDataOrData instanceof FormData;
    const baseConfig = withRegistrationToken();
    return api.post('/registration/upload-avatar', formDataOrData, {
      ...baseConfig,
      headers: {
        ...(baseConfig.headers || {}),
        ...(isFormData ? { 'Content-Type': 'multipart/form-data' } : {}),
      },
    });
  },
};
