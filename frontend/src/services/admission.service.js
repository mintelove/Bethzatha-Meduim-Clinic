import api from './api';

export const admissionService = {
  async getPricingSettings() {
    const res = await api.get('/admissions/settings');
    return res.data.data;
  },

  async updatePricingSettings(payload) {
    const res = await api.patch('/admissions/pricing', payload);
    return res.data.data;
  },

  async getOverview() {
    const res = await api.get('/admissions/overview');
    return res.data.data;
  },

  async listRoomsAndBeds(params = {}) {
    const res = await api.get('/admissions/rooms', { params });
    return res.data.data;
  },

  async createRoom(payload) {
    const res = await api.post('/admissions/rooms', payload);
    return res.data.data;
  },

  async updateRoom(roomId, payload) {
    const res = await api.patch(`/admissions/rooms/${roomId}`, payload);
    return res.data.data;
  },

  async deleteRoom(roomId) {
    const res = await api.delete(`/admissions/rooms/${roomId}`);
    return res.data.data;
  },

  async createBed(payload) {
    const res = await api.post('/admissions/beds', payload);
    return res.data.data.bed;
  },

  async updateBed(bedId, payload) {
    const res = await api.patch(`/admissions/beds/${bedId}`, payload);
    return res.data.data.bed;
  },

  async deleteBed(bedId) {
    const res = await api.delete(`/admissions/beds/${bedId}`);
    return res.data.data;
  },

  async updateBedStatus(bedId, payload) {
    const res = await api.patch(`/admissions/beds/${bedId}/status`, payload);
    return res.data.data.bed;
  },

  async listAdmissions(params = {}) {
    const res = await api.get('/admissions', { params });
    return res.data.data;
  },

  async downloadFinancialReportPdf(params = {}) {
    const res = await api.get('/admissions/report', {
      params: { ...params, format: 'pdf' },
      responseType: 'blob',
    });
    return res.data;
  },

  async getVisitAdmissions(visitId) {
    const res = await api.get(`/admissions/visit/${visitId}`);
    return res.data.data;
  },

  async getAdmissionById(id) {
    const res = await api.get(`/admissions/${id}`);
    return res.data.data;
  },

  async admitPatient(payload) {
    const res = await api.post('/admissions', payload);
    return res.data.data;
  },

  async extendAdmission(id, payload) {
    const res = await api.post(`/admissions/${id}/extend`, payload);
    return res.data.data;
  },

  async recalculateCharges(id) {
    const res = await api.post(`/admissions/${id}/recalculate`);
    return res.data.data;
  },

  async sendToReceptionForPayment(id, payload = {}) {
    const res = await api.post(`/admissions/${id}/send-to-reception`, payload);
    return res.data.data;
  },

  async confirmDischarge(id, payload = {}) {
    const res = await api.post(`/admissions/${id}/discharge`, payload);
    return res.data.data;
  },

  async adjustAdmissionRate(id, payload) {
    const res = await api.patch(`/admissions/${id}/rate-correction`, payload);
    return res.data.data;
  },
};
