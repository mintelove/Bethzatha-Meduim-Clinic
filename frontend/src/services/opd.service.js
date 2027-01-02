import api from './api';

export const opdService = {
  async getDashboard() {
    const res = await api.get('/opd/dashboard');
    return res.data.data;
  },

  async getQueue(params = {}) {
    const res = await api.get('/opd/queue', { params });
    return res.data.data.visits;
  },

  async getVisitById(visitId) {
    const res = await api.get(`/opd/visits/${visitId}`);
    return res.data.data.visit;
  },

  async acceptVisit(visitId) {
    const res = await api.post(`/opd/visits/${visitId}/accept`);
    return res.data.data.visit;
  },

  async startConsultationForPatient(patientId, payload = {}) {
    const res = await api.post(`/opd/patients/${patientId}/start-consultation`, payload);
    return res.data.data;
  },

  async getPatientClinicalHistory(patientId) {
    const res = await api.get(`/opd/patients/${patientId}/profile`);
    return res.data.data;
  },

  async addAllergy(patientId, payload) {
    const res = await api.post(`/opd/patients/${patientId}/allergies`, payload);
    return res.data.data.allergy;
  },

  async recordVitals(visitId, payload) {
    const res = await api.post(`/opd/visits/${visitId}/vitals`, payload);
    return res.data.data.vitalSign;
  },

  async saveConsultation(visitId, payload) {
    const res = await api.post(`/opd/visits/${visitId}/consultation`, payload);
    return res.data.data;
  },

  async amendConsultation(visitId, payload) {
    const res = await api.post(`/opd/visits/${visitId}/consultation/amend`, payload);
    return res.data.data;
  },

  async completeVisit(visitId) {
    const res = await api.post(`/opd/visits/${visitId}/complete`);
    return res.data.data.visit;
  },

  async getLabCatalog() {
    const res = await api.get('/opd/lab-catalog');
    return res.data.data;
  },

  async createLabRequest(payload) {
    const res = await api.post('/opd/lab-requests', payload);
    return res.data.data;
  },

  async getVisitLabResults(visitId) {
    const res = await api.get(`/opd/visits/${visitId}/lab-results`);
    return res.data.data.requests;
  },

  async getRecentLabReports(params = {}) {
    const res = await api.get('/opd/lab-results/recent', { params });
    return res.data.data.requests || [];
  },

  async getLabReports(params = {}) {
    const res = await api.get('/opd/lab-reports', { params });
    return res.data.data;
  },

  async createUltrasoundRequest(payload) {
    const res = await api.post('/opd/ultrasound-requests', payload);
    return res.data.data;
  },

  async listUltrasoundRequests(params = {}) {
    const res = await api.get('/opd/ultrasound-requests', { params });
    return res.data.data.requests || [];
  },

  async startUltrasoundRequest(id) {
    const res = await api.post(`/opd/ultrasound-requests/${id}/start`);
    return res.data.data.ultrasoundRequest;
  },

  async cancelUltrasoundRequest(id, payload = {}) {
    const res = await api.post(`/opd/ultrasound-requests/${id}/cancel`, payload);
    return res.data.data.ultrasoundRequest;
  },

  async createPrescription(payload) {
    const res = await api.post('/opd/prescriptions', payload);
    return res.data.data;
  },

  async getPrescriptionDraft(visitId) {
    const res = await api.get(`/opd/visits/${visitId}/prescription-draft`);
    return res.data.data.draft;
  },

  async savePrescriptionDraft(payload) {
    const res = await api.post('/opd/prescriptions/draft', payload);
    return res.data.data.draft;
  },

  // Option A: Manual Digital Prescription workflow
  async saveManualDigitalDraft(payload) {
    const res = await api.post('/opd/prescriptions/manual-digital/draft', payload);
    return res.data.data;
  },

  async approveAndSendManualRx(payload) {
    const res = await api.post('/opd/prescriptions/manual-digital/approve-send', payload);
    return res.data.data;
  },

  async issueManualPatientCopyRx(payload) {
    const res = await api.post('/opd/prescriptions/manual-digital/patient-copy', payload);
    return res.data.data;
  },

  async respondAlternativeRx(prescriptionId, payload) {
    const res = await api.post(`/opd/prescriptions/${prescriptionId}/respond-alternative`, payload);
    return res.data.data;
  },

  async getPrescriptionHistory(prescriptionId) {
    const res = await api.get(`/opd/prescriptions/${prescriptionId}/history`);
    return res.data.data;
  },

  async getWorkspaceDraft(visitId) {
    const res = await api.get(`/opd/visits/${encodeURIComponent(visitId)}/draft`);
    return res.data.data.draft;
  },

  async saveWorkspaceDraft(visitId, payload) {
    const res = await api.put(`/opd/visits/${encodeURIComponent(visitId)}/draft`, payload);
    return res.data.data;
  },

  async clearWorkspaceDraftSection(visitId, section) {
    const res = await api.delete(
      `/opd/visits/${encodeURIComponent(visitId)}/draft/${encodeURIComponent(section)}`
    );
    return res.data.data.draft;
  },

  async listPrescriptions(params = {}) {
    const res = await api.get('/opd/prescriptions', { params });
    return res.data.data.prescriptions;
  },

  async listMedicalHistory(params = {}) {
    const res = await api.get('/opd/medical-history', { params });
    return res.data.data;
  },

  async downloadPrescriptionPdf(prescriptionId) {
    const res = await api.get(`/opd/prescriptions/${prescriptionId}/pdf`, {
      responseType: 'blob',
    });
    return res.data;
  },

  async returnForPayment(visitId, payload = {}) {
    const res = await api.post(`/opd/visits/${visitId}/return-for-payment`, payload);
    return res.data.data;
  },

  async getUltrasoundExamTypes() {
    const res = await api.get('/opd/ultrasound/types');
    return res.data.data.types || [];
  },

  async getUltrasoundMeta() {
    const res = await api.get('/opd/ultrasound/types');
    return {
      types: res.data.data?.types || [],
      services: res.data.data?.services || [],
      defaultUltrasoundFee: res.data.data?.defaultUltrasoundFee ?? 500,
      currency: res.data.data?.currency || 'ETB',
      standardTemplates: res.data.data?.standardTemplates || [],
      clinicInfo: res.data.data?.clinicInfo || null,
    };
  },

  async listUltrasoundTemplates(params = {}) {
    const res = await api.get('/opd/ultrasound/templates', { params });
    return res.data.data.templates || [];
  },

  async getUltrasoundTemplateById(id) {
    const res = await api.get(`/opd/ultrasound/templates/${id}`);
    return res.data.data.template;
  },

  async listUltrasoundReports(params = {}) {
    const res = await api.get('/opd/ultrasound', { params });
    return res.data.data.reports || [];
  },

  async getUltrasoundReportById(id) {
    const res = await api.get(`/opd/ultrasound/${id}`);
    return res.data.data.report;
  },

  async createUltrasoundReport(payload) {
    const res = await api.post('/opd/ultrasound', payload);
    return res.data.data.report;
  },

  async updateUltrasoundReport(id, payload) {
    const res = await api.patch(`/opd/ultrasound/${id}`, payload);
    return res.data.data.report;
  },

  async amendUltrasoundReport(id, payload) {
    const res = await api.post(`/opd/ultrasound/${id}/amend`, payload);
    return res.data.data.report;
  },

  async downloadUltrasoundPdf(id) {
    const res = await api.get(`/opd/ultrasound/${id}/pdf`, {
      responseType: 'blob',
    });
    return res.data;
  },
};
