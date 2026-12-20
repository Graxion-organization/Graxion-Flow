import { useState, useEffect, useCallback } from 'react';
import { formBotApi } from '../services/formBotApi';

const asArray = (val) => (Array.isArray(val) ? val : []);

export function useFormBotData() {
  const [overview, setOverview] = useState({
    totalForms: 0,
    publishedForms: 0,
    totalSubmissions: 0,
    activeSessions: 0,
    connectedBots: 0,
    botEnabled: false,
  });
  const [bots, setBots] = useState([]);
  const [forms, setForms] = useState([]);
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, botsRes, formsRes, cfgRes] = await Promise.allSettled([
        formBotApi.getOverview(),
        formBotApi.getBots(),
        formBotApi.listForms(),
        formBotApi.getConfig(),
      ]);

      if (ovRes.status === 'fulfilled' && ovRes.value?.data?.data?.stats) {
        setOverview(ovRes.value.data.data.stats);
      }
      if (botsRes.status === 'fulfilled') {
        setBots(asArray(botsRes.value?.data?.data?.bots));
      }
      if (formsRes.status === 'fulfilled') {
        setForms(asArray(formsRes.value?.data?.data?.forms));
      }
      if (cfgRes.status === 'fulfilled' && cfgRes.value?.data?.data?.config) {
        setConfig(cfgRes.value.data.data.config);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  return { overview, bots, forms, config, setConfig, loading, refreshAll };
}
