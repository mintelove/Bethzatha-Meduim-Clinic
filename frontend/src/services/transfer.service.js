import api from './api';

export const transferService = {
  async getIncomingArrivals(params = {}) {
    const res = await api.get('/transfers/arrivals', { params });
    return res.data.data;
  },

  async acknowledgeTransfer(transferId) {
    const res = await api.patch(`/transfers/${transferId}/acknowledge`);
    return res.data.data.transfer;
  },

  async acknowledgeVisitTransfers(visitId) {
    const res = await api.post(`/transfers/acknowledge-visit/${visitId}`);
    return res.data.data;
  },
};
