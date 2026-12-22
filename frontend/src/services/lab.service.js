import api from './api';

export const labService = {
  async getDashboard() {
    const res = await api.get('/lab/dashboard');
    return res.data.data;
  },

  async listRequests(params = {}) {
    const res = await api.get('/lab/requests', { params });
    return { ...res.data.data, meta: res.data.meta };
  },

  async listHistoricalReports(params = {}) {
    const res = await api.get('/lab/history/reports', { params });
    return { ...res.data.data, meta: res.data.meta };
  },

  async searchHistoryPatients(params = {}) {
    const res = await api.get('/lab/history/patients', { params });
    return res.data.data;
  },

  async getRequestDetails(id) {
    const res = await api.get(`/lab/requests/${id}`);
    return res.data.data;
  },

  async collectSample(id, payload) {
    const res = await api.post(`/lab/requests/${id}/collect-sample`, payload);
    return res.data.data.labRequest;
  },

  async startTesting(id) {
    const res = await api.post(`/lab/requests/${id}/start-testing`);
    return res.data.data.labRequest;
  },

  async saveResult(id, payload) {
    const res = await api.post(`/lab/requests/${id}/results`, payload);
    return res.data.data.result;
  },

  async generateInterpretation(id, payload) {
    const res = await api.post(`/lab/requests/${id}/generate-interpretation`, payload);
    return res.data.data.interpretation;
  },

  async getTestTemplateHistory(testId) {
    const res = await api.get(`/lab/catalog/tests/${testId}/history`);
    return res.data.data;
  },

  async getOpdDoctors() {
    const res = await api.get('/lab/opd-doctors');
    return res.data.data.doctors || [];
  },

  async finalizeReport(id, payload = { recipientMode: 'ALL', recipientDoctorIds: [] }) {
    const res = await api.post(`/lab/requests/${id}/finalize`, payload);
    return {
      labRequest: res.data.data.labRequest,
      message: res.data.message,
    };
  },

  async amendResult(id, payload) {
    const res = await api.post(`/lab/requests/${id}/amend`, payload);
    return res.data.data.result;
  },

  async downloadReportPdf(id) {
    const res = await api.get(`/lab/requests/${id}/report-pdf`, {
      responseType: 'blob',
    });
    return res.data;
  },

  async getCatalog({ includeInactive = false } = {}) {
    const res = await api.get('/lab/catalog', {
      params: includeInactive ? { includeInactive: 'true' } : undefined,
    });
    return res.data.data;
  },

  async createCategory(payload) {
    const res = await api.post('/lab/catalog/categories', payload);
    return res.data.data.category;
  },

  async updateCategory(id, payload) {
    const res = await api.patch(`/lab/catalog/categories/${id}`, payload);
    return res.data.data.category;
  },

  async deleteCategory(id) {
    const res = await api.delete(`/lab/catalog/categories/${id}`);
    return res.data.data;
  },

  async createTestType(payload) {
    const res = await api.post('/lab/catalog/tests', payload);
    return res.data.data.test;
  },

  async updateTestType(id, payload) {
    const res = await api.patch(`/lab/catalog/tests/${id}`, payload);
    return res.data.data.test;
  },

  async deleteTestType(id) {
    const res = await api.delete(`/lab/catalog/tests/${id}`);
    return res.data.data;
  },

  async listNotifications() {
    const res = await api.get('/notifications');
    return res.data.data;
  },

  async markAllNotificationsRead() {
    const res = await api.patch('/notifications/read-all');
    return res.data;
  },

  async returnForPayment(requestId, payload = {}) {
    const res = await api.post(`/lab/requests/${requestId}/return-for-payment`, payload);
    return res.data.data;
  },
};
