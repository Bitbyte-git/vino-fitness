import axios from 'axios';
import { safeLocalStorage } from '../utils/safeStorage';

const configuredApiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/+$/, '');
const API_BASE_URL = configuredApiUrl.endsWith('/api') ? configuredApiUrl : `${configuredApiUrl}/api`;
let refreshPromise;
let inMemoryAccessToken = null;

export const setAuthToken = (token) => {
  inMemoryAccessToken = token || null;
};

export const getAuthToken = () => inMemoryAccessToken;

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(
  (config) => {
    config.withCredentials = true;
    if (inMemoryAccessToken) {
      config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    if (!originalRequest) return Promise.reject(error);

    // Registration endpoints and public auth endpoints must never trigger session token refresh
    const isNonAuthRequest = /\/(auth\/(login|register|refresh|me|forgot-password)|registration\/)/.test(originalRequest.url || '');
    if (error.response?.status === 401 && !isNonAuthRequest && !originalRequest._retry) {
      originalRequest._retry = true;
      try {
        const storedRefreshToken = safeLocalStorage.getItem('refreshToken');
        // If there is no stored refresh token, do not attempt to refresh
        if (!storedRefreshToken) {
          setAuthToken(null);
          return Promise.reject(error);
        }

        if (!refreshPromise) {
          refreshPromise = axios.post(
            `${API_BASE_URL}/auth/refresh`,
            { refreshToken: storedRefreshToken },
            { withCredentials: true }
          )
            .then((refreshResponse) => {
              const newAccessToken = refreshResponse.data?.data?.accessToken;
              const newRefreshToken = refreshResponse.data?.data?.refreshToken;
              if (newAccessToken) {
                setAuthToken(newAccessToken);
              }
              if (newRefreshToken) {
                safeLocalStorage.setItem('refreshToken', newRefreshToken);
                safeLocalStorage.setItem('refreshTokenTime', String(Date.now()));
              }
              setTimeout(() => {
                refreshPromise = undefined;
              }, 1000);
              return refreshResponse;
            })
            .catch((refreshError) => {
              setAuthToken(null);
              safeLocalStorage.removeItem('refreshToken');
              safeLocalStorage.removeItem('refreshTokenTime');
              refreshPromise = undefined;
              throw refreshError;
            });
        }
        await refreshPromise;
        if (inMemoryAccessToken) {
          originalRequest.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
        }
        return api(originalRequest);
      } catch (refreshError) {
        setAuthToken(null);
        safeLocalStorage.removeItem('accessToken');
        safeLocalStorage.removeItem('refreshToken');
        safeLocalStorage.removeItem('refreshTokenTime');
        const currentPath = window.location.pathname;
        const isPublicPath = /^\/(login|register|programs|pricing|about|contact|privacy|terms|docs|api-docs)?$/.test(currentPath);
        if (!isPublicPath && !currentPath.startsWith('/login') && !currentPath.startsWith('/register')) {
          window.location.href = '/login';
        }
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);

export default api;

