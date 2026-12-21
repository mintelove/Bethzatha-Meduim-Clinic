import api from './api';

export const advancedService = {
  async listAppointments(params = {}) {
    const res = await api.get('/appointments', { params });
    return res.data;
  },

  async createAppointment(payload) {
    const res = await api.post('/appointments', payload);
    return res.data.data;
  },

  async updateAppointment(id, payload) {
    const res = await api.patch(`/appointments/${id}`, payload);
    return res.data.data.appointment;
  },

  async checkInAppointment(id, payload = {}) {
    const res = await api.post(`/appointments/${id}/check-in`, payload);
    return res.data.data;
  },

  async startAppointmentConsultation(id, payload = {}) {
    const res = await api.post(`/appointments/${id}/start-consultation`, payload);
    return res.data.data;
  },

  async dispatchReminders(payload = { withinHours: 24, sendSms: false }) {
    const res = await api.post('/appointments/reminders/dispatch', payload);
    return res.data.data;
  },

  async lookupPatientByQr(qrData) {
    const res = await api.post('/patients/qr-lookup', { qrData });
    return res.data.data;
  },

  async markNotificationRead(id) {
    const res = await api.patch(`/notifications/${id}/read`);
    return res.data.data.notification;
  },

  async search(params = {}) {
    const res = await api.get('/search', { params });
    return res.data;
  },

  async getRolePatientHistory(patientId) {
    const res = await api.get(`/patients/${patientId}/history`);
    return res.data.data;
  },
};
