import { create } from 'zustand';
import { contactAPI, contactGroupAPI, templateAPI, broadcastAPI, campaignAPI } from '../services/api';

export const useCrmStore = create((set) => ({
  contacts: [],
  totalContacts: 0,
  activeGroupManualPhones: [],
  groups: [],
  templates: [],
  broadcasts: [],
  campaigns: [],
  isLoading: false,
  isGroupsLoading: false,
  isSyncingWhatsApp: false,

  fetchContacts: async (params = {}) => {
    set({ isLoading: true });
    try {
      const { data } = await contactAPI.getAll({ limit: 500, ...params });
      const payload = data?.data || {};
      set({
        contacts: payload.contacts || [],
        totalContacts: params.groupId && params.groupId !== 'all' ? undefined : (payload.total ?? (payload.contacts || []).length),
        activeGroupManualPhones: payload.manualPhones || [],
        isLoading: false,
      });
    } catch (err) {
      set({ isLoading: false });
    }
  },

  fetchGroups: async () => {
    set({ isGroupsLoading: true });
    try {
      const { data } = await contactGroupAPI.getAll();
      const payload = data?.data || {};
      set({
        groups: payload.groups || [],
        totalContacts: payload.totalContacts ?? 0,
        isGroupsLoading: false,
      });
      return payload.groups || [];
    } catch (err) {
      set({ isGroupsLoading: false });
      return [];
    }
  },

  syncWhatsAppContacts: async () => {
    set({ isSyncingWhatsApp: true });
    try {
      const { data } = await contactAPI.syncWhatsApp();
      set({ isSyncingWhatsApp: false });
      return data;
    } catch (err) {
      set({ isSyncingWhatsApp: false });
      throw err;
    }
  },

  fetchTemplates: async () => {
    set({ isLoading: true });
    try {
      const { data } = await templateAPI.getAll();
      set({ templates: data.data.templates, isLoading: false });
    } catch (err) {
      set({ isLoading: false });
    }
  },

  fetchBroadcasts: async () => {
    set({ isLoading: true });
    try {
      const { data } = await broadcastAPI.getAll();
      set({ broadcasts: data.data.broadcasts, isLoading: false });
    } catch (err) {
      set({ isLoading: false });
    }
  },

  fetchCampaigns: async () => {
    set({ isLoading: true });
    try {
      const { data } = await campaignAPI.getAll();
      set({ campaigns: data.data.campaigns, isLoading: false });
    } catch (err) {
      set({ isLoading: false });
    }
  },
}));
