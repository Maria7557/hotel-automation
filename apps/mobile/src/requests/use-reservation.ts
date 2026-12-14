import { useCallback, useEffect, useState } from "react";
import { apiClient } from "../api/client";
import type { HotelRequest } from "../api/types";
import { t } from "../i18n";

export function useReservation(id: string, demo: boolean) {
  const [request, setRequest] = useState<HotelRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    setLoading(true); setError(null);
    void apiClient.getRequest(id, { demo }).then((value) => { if (active) setRequest(value); })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : t("Could not load request.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, demo, revision]);

  return { request, setRequest, loading, error, setError, reload };
}
