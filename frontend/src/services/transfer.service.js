import api from './api';

export const transferService = {
  async getIncomingArrivals(params = {}) {
    const res = await api.get('/transfers/arrivals', { params });
    return res.data.data;
  },

  async getLatestTransferForVisit(visitId) {
    if (!visitId) return null;
    const res = await api.get(`/transfers/visit/${visitId}`);
    return res.data.data?.transfer || null;
  },

  async acknowledgeTransfer(transferId) {
    const res = await api.patch(`/transfers/${transferId}/acknowledge`);
    return res.data.data.transfer;
  },

  async acknowledgeVisitTransfers(visitId) {
    const res = await api.post(`/transfers/acknowledge-visit/${visitId}`);
    return res.data.data;
  },

  async getRecipients(params = {}) {
    const res = await api.get('/transfers/recipients', { params });
    return res.data.data;
  },

  async forwardTransfer(payload) {
    const res = await api.post('/transfers/forward', payload);
    return res.data.data;
  },
};
