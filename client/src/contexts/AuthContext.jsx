import { createContext, useContext, useState, useEffect } from 'react';
import { authService } from '../services';
import { setAuthToken, getAuthToken } from '../services/api';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkAuth();
  }, []);

  const checkAuth = async () => {
    try {
      const storedRefreshToken = localStorage.getItem('refreshToken');
      // If we have a stored refresh token and no in-memory access token, restore session
      if (storedRefreshToken && !getAuthToken()) {
        try {
          const refreshRes = await authService.refreshToken({ refreshToken: storedRefreshToken });
          const newAccessToken = refreshRes.data?.data?.accessToken;
          const newRefreshToken = refreshRes.data?.data?.refreshToken;
          if (newAccessToken) setAuthToken(newAccessToken);
          if (newRefreshToken) {
            localStorage.setItem('refreshToken', newRefreshToken);
            localStorage.setItem('refreshTokenTime', String(Date.now()));
          }
        } catch (_) {
          localStorage.removeItem('refreshToken');
          localStorage.removeItem('refreshTokenTime');
        }
      }

      const response = await authService.getMe();
      const userData = response.data?.data?.user;
      setUser(userData || null);
    } catch (error) {
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  const login = async (credentials) => {
    const response = await authService.login(credentials);
    const { user: userData, accessToken, refreshToken } = response.data.data;
    
    if (accessToken) {
      setAuthToken(accessToken);
    }
    // Retain refresh token in localStorage for session persistence (minimum 2 days, up to 30 days)
    if (refreshToken) {
      localStorage.setItem('refreshToken', refreshToken);
      localStorage.setItem('refreshTokenTime', String(Date.now()));
    }
    setUser(userData);
    
    return userData;
  };

  const logout = async () => {
    window.dispatchEvent(new Event('pulsefit:auth-stopping'));
    try {
      await authService.logout();
    } catch (error) {
      console.error('Logout error:', error);
    }
    setAuthToken(null);
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('refreshTokenTime');
    setUser(null);
  };

  const register = async (data) => {
    const response = await authService.register(data);
    const { user: userData, accessToken, refreshToken } = response.data.data;
    
    if (accessToken) {
      setAuthToken(accessToken);
    }
    if (refreshToken) {
      localStorage.setItem('refreshToken', refreshToken);
      localStorage.setItem('refreshTokenTime', String(Date.now()));
    }
    setUser(userData);
    
    return userData;
  };

  const value = {
    user,
    loading,
    login,
    logout,
    register,
    isAuthenticated: !!user,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

