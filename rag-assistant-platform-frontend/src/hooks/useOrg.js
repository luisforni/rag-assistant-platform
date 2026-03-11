import { useCallback, useEffect, useState } from "react";
import { listOrgs } from "../services/api";

const ORG_KEY = "active_org_id";

/**
 * Manages the user's active organization selection.
 *
 * The active org ID is persisted to localStorage so it survives page reloads.
 * The axios request interceptor in api.js reads `active_org_id` and injects it
 * as the `X-Org-ID` header on every API request.
 */
export function useOrg() {
  const [orgs, setOrgs] = useState([]);
  const [activeOrgId, _setActiveOrgId] = useState(
    () => localStorage.getItem(ORG_KEY) || null
  );
  const [loading, setLoading] = useState(false);

  const setActiveOrgId = useCallback((id) => {
    if (id) localStorage.setItem(ORG_KEY, id);
    else localStorage.removeItem(ORG_KEY);
    _setActiveOrgId(id);
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await listOrgs();
      setOrgs(data);

      // Keep selection if still valid; otherwise prefer personal org, then first.
      const ids = new Set(data.map((o) => o.id));
      if (!activeOrgId || !ids.has(activeOrgId)) {
        const personal = data.find((o) => o.is_personal);
        setActiveOrgId(personal?.id ?? data[0]?.id ?? null);
      }
    } catch {
      // user not authenticated yet — ignore
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally runs once; activeOrgId read from localStorage in callback

  useEffect(() => {
    if (localStorage.getItem("access_token")) refresh();
  }, [refresh]);

  const activeOrg = orgs.find((o) => o.id === activeOrgId) ?? null;

  return { orgs, activeOrg, activeOrgId, setActiveOrgId, refresh, loading };
}
