import api from './api';

export const userService = {
  async listUsers(params = {}) {
    const res = await api.get('/users', { params });
    return {
      ...res.data.data,
      meta: res.data.meta,
    };
  },

  async getUserDetails(id) {
    const res = await api.get(`/users/${id}`);
    return res.data.data;
  },

  async createUser(payload) {
    const res = await api.post('/users', payload);
    return res.data.data.user;
  },

  async updateUser(id, payload) {
    const res = await api.patch(`/users/${id}`, payload);
    return res.data.data.user;
  },

  async renameUsername(id, newUsername) {
    const res = await api.patch(`/users/${id}/rename`, { newUsername });
    return res.data.data.user;
  },

  async updateUserStatus(id, isActive) {
    const res = await api.patch(`/users/${id}/status`, { isActive });
    return res.data.data.user;
  },

  async resetPassword(id, payload) {
    const res = await api.post(`/users/${id}/reset-password`, payload);
    return res.data.data;
  },

  async listAuditLogs(params = {}) {
    const res = await api.get('/audit-logs', { params });
    return {
      ...res.data.data,
      meta: res.data.meta,
    };
  },
};
