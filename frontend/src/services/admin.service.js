import api from './api';

const inflightExpiryRequests = new Map();
const expiryAlertsCache = new Map();
const EXPIRY_CACHE_TTL_MS = 2500;

export const clearExpiryAlertsCache = () => {
  inflightExpiryRequests.clear();
  expiryAlertsCache.clear();
};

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

  async downloadExcelBackup() {
    const res = await api.get('/admin/backups/export/excel', {
      responseType: 'blob',
    });
    return res.data;
  },

  async downloadPdfBackupReport() {
    const res = await api.get('/admin/backups/export/pdf', {
      responseType: 'blob',
    });
    return res.data;
  },

  async previewBackupRestore(id, payload = {}) {
    const res = await api.post(`/admin/backups/${id}/restore-preview`, payload);
    return res.data.data;
  },

  async previewUploadedBackupRestore(payload) {
    const res = await api.post('/admin/backups/restore-preview-upload', payload);
    return res.data.data;
  },

  async executeBackupRestore(id, payload) {
    const res = await api.post(`/admin/backups/${id}/restore`, payload);
    return res.data.data;
  },

  async executeUploadedBackupRestore(payload) {
    const res = await api.post('/admin/backups/restore-upload', payload);
    return res.data.data;
  },

  async getResetSummary() {
    const res = await api.get('/admin/data/reset-summary');
    return res.data.data;
  },

  async executeDataReset(payload) {
    const res = await api.post('/admin/data/reset', payload);
    return res.data.data;
  },

  async getDeveloperAccess() {
    const res = await api.get('/admin/developer');
    return res.data.data;
  },

  async toggleDeveloperAccess(id, isActive) {
    const res = await api.patch(`/admin/developer/${id}/status`, { isActive });
    return res.data.data.account;
  },

  async getDeveloperSystemStatus() {
    const res = await api.get('/developer/status');
    return res.data.data;
  },

  async getDeveloperAuditLogs() {
    const res = await api.get('/developer/audit');
    return res.data.data.logs || [];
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

  async getExpiryAlerts(params = {}) {
    const key = JSON.stringify(params || {});
    const cached = expiryAlertsCache.get(key);
    if (cached && Date.now() - cached.ts < EXPIRY_CACHE_TTL_MS) {
      return cached.data;
    }
    if (inflightExpiryRequests.has(key)) {
      return inflightExpiryRequests.get(key);
    }
    const promise = api
      .get('/admin/expiry-alerts', { params })
      .then((res) => {
        const data = res.data.data;
        expiryAlertsCache.set(key, { data, ts: Date.now() });
        return data;
      })
      .finally(() => {
        inflightExpiryRequests.delete(key);
      });
    inflightExpiryRequests.set(key, promise);
    return promise;
  },

  async getExpirySettings() {
    const res = await api.get('/admin/expiry-settings');
    return res.data.data.settings;
  },

  async updateExpirySettings(payload) {
    const res = await api.patch('/admin/expiry-settings', payload);
    clearExpiryAlertsCache();
    return res.data.data.settings;
  },

  async resetExpirySettings() {
    const res = await api.post('/admin/expiry-settings/reset');
    clearExpiryAlertsCache();
    return res.data.data.settings;
  },

  async getDrugStockProfitReport(params = {}) {
    const res = await api.get('/admin/reports/drug-stock-profit', {
      params: { ...params, format: 'json' },
    });
    return res.data.data.report;
  },

  async downloadDrugStockProfitReport(params = {}, format = 'pdf') {
    const res = await api.get('/admin/reports/drug-stock-profit', {
      params: { ...params, format },
      responseType: 'blob',
    });
    return res.data;
  },

  async migrateDrugCostSnapshots({ dryRun = true } = {}) {
    const res = await api.post('/admin/reports/drug-stock-profit/migrate-costs', { dryRun });
    return res.data.data;
  },
};
