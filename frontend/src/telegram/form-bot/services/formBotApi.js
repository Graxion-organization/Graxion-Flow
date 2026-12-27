import { api } from '../../../services/api';

export const formBotApi = {
  getOverview: () => api.get('/telegram/form-bot/overview'),
  getBots: () => api.get('/telegram/form-bot/bots'),
  getConfig: () => api.get('/telegram/form-bot/config'),
  updateConfig: (data) => api.put('/telegram/form-bot/config', data),

  listForms: (params = {}, config = {}) => api.get('/telegram/form-bot/forms', { params, ...config }),
  getForm: (id) => api.get(`/telegram/form-bot/forms/${id}`),
  createForm: (data) => api.post('/telegram/form-bot/forms', data),
  updateForm: (id, data) => api.put(`/telegram/form-bot/forms/${id}`, data),
  togglePublish: (id, status) => api.patch(`/telegram/form-bot/forms/${id}/publish`, { status }),
  duplicateForm: (id) => api.post(`/telegram/form-bot/forms/${id}/duplicate`),
  deleteForm: (id) => api.delete(`/telegram/form-bot/forms/${id}`),

  listSubmissions: (params = {}) => api.get('/telegram/form-bot/submissions', { params }),
  updateSubmission: (id, data) => api.patch(`/telegram/form-bot/submissions/${id}`, data),
  deleteSubmission: (id) => api.delete(`/telegram/form-bot/submissions/${id}`),
  exportSubmissionsCsv: (params = {}) =>
    api.get('/telegram/form-bot/submissions/export', { params, responseType: 'blob' }),

  listLogs: (params = {}) => api.get('/telegram/form-bot/logs', { params }),
};
