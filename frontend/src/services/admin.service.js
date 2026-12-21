import api from './api';

export const adminService = {
  async getDashboard(params = {}) {
    const res = await api.get('/admin/dashboard', { params });
    return res.data.data;
  },

  async getFinancialReport(params = {}) {
    const res = await api.get('/admin/reports/financial', {
      params: { ...params, format: 'json' },
    });
    return res.data.data.report;
  },

  async downloadFinancialReport(params = {}, format = 'pdf') {
    const res = await api.get('/admin/reports/financial', {
      params: { ...params, format },
      responseType: 'blob',
    });
    return res.data;
  },

  async getOperationalReport(params = {}) {
    const res = await api.get('/admin/reports/operational', {
      params: { ...params, format: 'json' },
    });
    return res.data.data.report;
  },

  async downloadOperationalReport(params = {}, format = 'pdf') {
    const res = await api.get('/admin/reports/operational', {
      params: { ...params, format },
      responseType: 'blob',
    });
    return res.data;
  },

  async getSettings() {
    const res = await api.get('/admin/settings');
    return res.data.data.settings;
  },

  async updateSettings(payload) {
    const res = await api.patch('/admin/settings', payload);
    return res.data.data.settings;
  },

  async listBackups() {
    const res = await api.get('/admin/backups');
    return res.data.data;
  },

  async createBackup(notes = '') {
    const res = await api.post('/admin/backups', { notes });
    return res.data.data.backup;
  },

  async verifyBackupRestore(id) {
    const res = await api.post(`/admin/backups/${id}/verify-restore`);
    return res.data.data;
  },

  async downloadBackup(id) {
    const res = await api.get(`/admin/backups/${id}/download`, {
      responseType: 'blob',
    });
    return res.data;
  },

  async listUltrasoundTemplates(params = {}) {
    const res = await api.get('/admin/ultrasound-templates', { params });
    return res.data.data.templates || [];
  },

  async getUltrasoundTemplateById(id) {
    const res = await api.get(`/admin/ultrasound-templates/${id}`);
    return res.data.data.template;
  },

  async createUltrasoundTemplate(payload) {
    const res = await api.post('/admin/ultrasound-templates', payload);
    return res.data.data.template;
  },

  async updateUltrasoundTemplate(id, payload) {
    const res = await api.patch(`/admin/ultrasound-templates/${id}`, payload);
    return res.data.data.template;
  },

  async toggleUltrasoundTemplateStatus(id, isActive) {
    const res = await api.patch(`/admin/ultrasound-templates/${id}/status`, { isActive });
    return res.data.data.template;
  },
};
