import api from './api';

export const authService = {
  async login(credentials) {
    const res = await api.post('/auth/login', credentials);
    return res.data.data;
  },

  async changePassword(payload) {
    const res = await api.post('/auth/change-password', payload);
    return res.data.data;
  },

  async changeUsername(payload) {
    const res = await api.post('/auth/change-username', payload);
    return res.data.data;
  },

  async refresh() {
    const res = await api.post('/auth/refresh');
    return res.data.data;
  },

  async logout() {
    const res = await api.post('/auth/logout');
    return res.data;
  },

  async getMe() {
    const res = await api.get('/auth/me');
    return res.data.data;
  },

  async updatePreferences(prefs) {
    const res = await api.patch('/auth/preferences', prefs);
    return res.data.data;
  },

  async getHealth() {
    const res = await api.get('/health');
    return res.data.data;
  },
};
