import api from './api';

export const storeService = {
  async getDashboard() {
    const res = await api.get('/store/dashboard');
    return res.data.data;
  },

  async listCategories(params = {}) {
    const res = await api.get('/store/categories', { params });
    return res.data.data.categories;
  },

  async createCategory(payload) {
    const res = await api.post('/store/categories', payload);
    return res.data.data.category;
  },

  async updateCategory(id, payload) {
    const res = await api.patch(`/store/categories/${id}`, payload);
    return res.data.data.category;
  },

  async deleteCategory(id) {
    const res = await api.delete(`/store/categories/${id}`);
    return res.data.data;
  },

  async reassignCategory(id, targetCategoryOrPayload) {
    const payload =
      typeof targetCategoryOrPayload === 'string'
        ? { targetCategoryId: targetCategoryOrPayload }
        : targetCategoryOrPayload;
    const res = await api.post(`/store/categories/${id}/reassign`, payload);
    return res.data.data;
  },

  async listMedicines(params = {}) {
    const res = await api.get('/store/medicines', { params });
    return res.data.data;
  },

  async createMedicine(payload) {
    const res = await api.post('/store/medicines', payload);
    return res.data.data.medicine;
  },

  async updateMedicine(id, payload) {
    const res = await api.patch(`/store/medicines/${id}`, payload);
    return res.data.data.medicine;
  },

  async deleteMedicine(id) {
    const res = await api.delete(`/store/medicines/${id}`);
    return res.data.data;
  },

  async listSuppliers(params = {}) {
    const res = await api.get('/store/suppliers', { params });
    return res.data.data.suppliers;
  },

  async createSupplier(payload) {
    const res = await api.post('/store/suppliers', payload);
    return res.data.data.supplier;
  },

  async updateSupplier(id, payload) {
    const res = await api.patch(`/store/suppliers/${id}`, payload);
    return res.data.data.supplier;
  },

  async listPurchases(params = {}) {
    const res = await api.get('/store/purchases', { params });
    return res.data;
  },

  async createPurchase(payload) {
    const res = await api.post('/store/purchases', payload);
    return res.data.data.purchase;
  },

  async listBatches(params = {}) {
    const res = await api.get('/store/batches', { params });
    return res.data.data.batches;
  },

  async getBatchDetails(batchId, params = {}) {
    const res = await api.get(`/store/batches/${encodeURIComponent(batchId)}`, { params });
    return res.data.data;
  },

  async addDirectBatch(payload) {
    const res = await api.post('/store/batches', payload);
    return res.data.data;
  },

  async verifyBatch(batchId, payload) {
    const res = await api.patch(`/store/batches/${batchId}/verify`, payload);
    return res.data.data.batch;
  },

  async updateBatch(batchId, payload) {
    const res = await api.patch(`/store/batches/${batchId}`, payload);
    return res.data.data.batch;
  },

  async initializeDefaultBatches() {
    const res = await api.post('/store/batches/initialize-defaults');
    return res.data.data;
  },

  async updateExpiryWindow(expiryAlertDays) {
    const res = await api.patch('/store/settings/expiry-window', { expiryAlertDays: Number(expiryAlertDays) });
    return res.data.data.settings;
  },

  async adjustBatch(payload) {
    const res = await api.post('/store/adjustments', payload);
    return res.data.data;
  },

  async listLedger(params = {}) {
    const res = await api.get('/store/ledger', { params });
    return res.data;
  },

  async reconcileLedger() {
    const res = await api.get('/store/reconcile');
    return res.data.data.reconciliation;
  },

  async listDispensingQueue(params = {}) {
    const res = await api.get('/store/prescriptions', { params });
    return res.data;
  },

  async createManualPrescription(payload) {
    const res = await api.post('/store/prescriptions/manual', payload);
    return res.data.data;
  },

  async getPrescriptionDetail(id) {
    const res = await api.get(`/store/prescriptions/${id}`);
    return res.data.data.prescription;
  },

  async ensurePrescriptionInvoice(id) {
    const res = await api.post(`/store/prescriptions/${id}/invoice`);
    return res.data.data;
  },

  async dispensePrescription(id, payload = {}, idempotencyKey) {
    const key =
      idempotencyKey ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? `disp-${crypto.randomUUID()}`
        : `disp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const res = await api.post(`/store/prescriptions/${id}/dispense`, payload, {
      headers: { 'Idempotency-Key': key },
    });
    return res.data.data;
  },

  async getReport(params = {}) {
    const res = await api.get('/store/reports', { params: { ...params, format: 'json' } });
    return res.data.data.report;
  },

  async downloadReportFile(params = {}, format = 'pdf') {
    const res = await api.get('/store/reports', {
      params: { ...params, format },
      responseType: 'blob',
    });
    return res.data;
  },

  async downloadPrescriptionPdf(prescriptionId) {
    const res = await api.get(`/opd/prescriptions/${prescriptionId}/pdf`, {
      responseType: 'blob',
    });
    return res.data;
  },

  async receiveManualPrescription(prescriptionId) {
    const res = await api.post(`/store/prescriptions/${prescriptionId}/receive`);
    return res.data.data;
  },

  async checkManualPrescriptionStock(prescriptionId, payload) {
    const res = await api.post(`/store/prescriptions/${prescriptionId}/stock-check`, payload);
    return res.data.data;
  },

  async reportManualPrescriptionOutOfStock(prescriptionId, payload) {
    const res = await api.post(`/store/prescriptions/${prescriptionId}/report-out-of-stock`, payload);
    return res.data.data;
  },

  async dischargePrescription(prescriptionId) {
    const res = await api.post(`/store/prescriptions/${prescriptionId}/discharge`);
    return res.data.data;
  },

  async prepareSelectedPayment(prescriptionId, payload = {}) {
    const res = await api.post(`/store/prescriptions/${prescriptionId}/prepare-payment`, payload);
    return res.data.data;
  },

  async getProfitAnalytics(params = {}) {
    const res = await api.get('/store/profit', { params });
    return res.data.data;
  },

  async downloadProfitReportPdf(params = {}) {
    const res = await api.get('/store/profit', {
      params: { ...params, format: 'pdf' },
      responseType: 'blob',
    });
    return res.data;
  },

  async getMedicineProfitDetails(medicineId, params = {}) {
    const res = await api.get(`/store/profit/medicines/${medicineId}`, { params });
    return res.data.data;
  },

  async listWalkInSales(params = {}) {
    const res = await api.get('/store/pos/sales', { params });
    return { ...res.data.data, meta: res.data.meta };
  },

  async createWalkInSale(payload, idempotencyKey) {
    const key =
      idempotencyKey ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? `pos-${crypto.randomUUID()}`
        : `pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const res = await api.post('/store/pos/sales', payload, {
      headers: { 'Idempotency-Key': key },
    });
    return res.data.data;
  },
};
