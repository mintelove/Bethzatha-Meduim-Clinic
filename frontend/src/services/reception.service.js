import api from './api';

export const receptionService = {
  async getDashboard(params = {}) {
    const res = await api.get('/reception/dashboard', { params });
    return res.data.data;
  },

  async searchPatients(params = {}) {
    const res = await api.get('/patients', { params });
    return { ...res.data.data, meta: res.data.meta };
  },

  async registerPatient(payload, idempotencyKey) {
    const config = idempotencyKey
      ? { headers: { 'Idempotency-Key': idempotencyKey } }
      : undefined;
    const res = await api.post('/patients', payload, config);
    return res.data.data;
  },

  async getPatientProfile(id) {
    const res = await api.get(`/patients/${id}`);
    return res.data.data;
  },

  async updatePatientDemographics(id, payload) {
    const res = await api.patch(`/patients/${id}`, payload);
    return res.data.data.patient;
  },

  async getPatientQrCard(id) {
    const res = await api.get(`/patients/${id}/qr-card`);
    return res.data.data;
  },

  async downloadPatientQrCardPdf(id) {
    const res = await api.get(`/patients/${id}/qr-card?format=pdf`, {
      responseType: 'blob',
    });
    return res.data;
  },

  async listQueue(params = {}) {
    const res = await api.get('/visits', { params });
    return { ...res.data.data, meta: res.data.meta };
  },

  async createVisit(payload) {
    const res = await api.post('/visits', payload);
    return res.data.data;
  },

  async reactivatePatientCard(patientId, payload = {}) {
    const res = await api.post(`/patients/${patientId}/reactivate`, payload);
    return res.data.data;
  },

  async updateVisitStatus(id, payload) {
    const res = await api.patch(`/visits/${id}/status`, payload);
    return res.data.data.visit;
  },

  async sendVisitToOpd(id, payload) {
    const res = await api.post(`/visits/${id}/send-to-opd`, payload);
    return res.data.data.visit;
  },

  async getBillingPolicy() {
    const res = await api.get('/billing/policy');
    return res.data.data;
  },

  async listInvoices(params = {}) {
    const res = await api.get('/billing/invoices', { params });
    return { ...res.data.data, meta: res.data.meta };
  },

  async getInvoiceDetails(id) {
    const res = await api.get(`/billing/invoices/${id}`);
    return res.data.data;
  },

  async createInvoice(payload) {
    const res = await api.post('/billing/invoices', payload);
    return res.data.data;
  },

  async confirmPayment(payload, idempotencyKey) {
    const res = await api.post('/billing/payments', payload, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return res.data.data;
  },

  async listPayments(params = {}) {
    const res = await api.get('/billing/payments', { params });
    return { ...res.data.data, meta: res.data.meta };
  },

  async getReceipt(id) {
    const res = await api.get(`/billing/receipts/${id}`);
    return res.data.data.receipt;
  },

  async downloadReceiptPdf(id) {
    const res = await api.get(`/billing/receipts/${id}/pdf`, {
      responseType: 'blob',
    });
    return res.data;
  },

  async getStockOverview(params = {}) {
    const res = await api.get('/stock/overview', { params });
    return { ...res.data.data, meta: res.data.meta };
  },
};
