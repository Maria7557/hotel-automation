import { useCallback, useEffect, useState } from "react";
import { BackHandler, Platform } from "react-native";
import { actions } from "../monitoring/actions";
import { basePage, fromHash, href, isAuthPage, parentPage, type AvailabilitySearch, type Detail, type MainPage, type Navigate, type Page } from "./routes";

const web = Platform.OS === "web";
type Entry = { page: Page; base: MainPage; source?: Detail | undefined; previous?: string | undefined; availabilitySearch?: AvailabilitySearch | undefined };

function entry(page: Page, previous?: Entry): Entry {
  const detail = typeof page !== "string" && page.kind !== "availabilitySearch" ? page : undefined;
  const overlay = detail?.kind === "room" || detail?.kind === "messageTemplate";
  return {
    page,
    base: detail && previous && !isAuthPage(previous.page) ? previous.base : basePage(page),
    source: overlay ? previous?.source : detail,
    previous: previous && href(previous.page),
    availabilitySearch: typeof page !== "string" && page.kind === "availabilitySearch" ? page : overlay ? previous?.availabilitySearch : undefined,
  };
}

function readEntry(): Entry {
  if (!web) return entry("welcome");
  const page = fromHash(window.location.hash) ?? "welcome";
  const current = entry(page);
  const state = window.history.state?.ospio;
  if (state?.url !== href(page) || typeof state.previous !== "string") return current;
  const base = typeof state.base === "string" ? fromHash(state.base) : null;
  const source = typeof state.source === "string" ? fromHash(state.source) : null;
  if (typeof base === "string" && !isAuthPage(base)) current.base = base;
  if (source && typeof source === "object" && (source.kind === "reservation" || source.kind === "client" || source.kind === "scheduleItem")
    && typeof page !== "string" && (page.kind === "room" || page.kind === "messageTemplate")) current.source = source;
  if (current.base === "availability" && typeof state.availabilitySearch === "string") {
    const search = fromHash(state.availabilitySearch);
    if (typeof search === "object" && search?.kind === "availabilitySearch") current.availabilitySearch = search;
  }
  current.previous = state.previous;
  return current;
}

export function useNavigation() {
  const [stack, setStack] = useState(() => [readEntry()]);
  const current = stack[stack.length - 1]!;
  const navigate: Navigate = useCallback((page: Page, replace = false) => {
    const url = href(page);
    if (web) {
      if (url === window.location.hash) return;
      const next = entry(page, replace ? undefined : readEntry());
      const ospio = { url, previous: next.previous, base: href(next.base), source: next.source && href(next.source),
        availabilitySearch: next.availabilitySearch && href(next.availabilitySearch) };
      window.history[replace ? "replaceState" : "pushState"]({ ospio }, "", url);
      setStack([next]);
    } else {
      setStack(old => {
        if (replace || page === "requests" || page === "schedule" || page === "availability" || page === "clients" || page === "settings") return [entry(page)];
        const last = old.at(-1)!;
        return href(last.page) === url ? old : [...old, entry(page, last)];
      });
    }
  }, []);
  const back = useCallback(() => {
    if (web && current.previous) window.history.back();
    else if (!web && stack.length > 1) setStack(old => old.slice(0, -1));
    else navigate(parentPage(current.page), true);
  }, [current, stack.length, navigate]);

  // Replace retired bookmarks without adding another Back step.
  useEffect(() => {
    if (!web || typeof current.page !== "string") return;
    const hash = window.location.hash;
    const url = href(current.page);
    if (hash !== url && fromHash(hash) === current.page) {
      window.history.replaceState(window.history.state, "", url);
    }
  }, [current]);

  useEffect(() => {
    if (!web) return;
    const update = () => actions.run("ui.navigation.history", "navigation.history", () => setStack([readEntry()]), "manual");
    window.addEventListener("popstate", update);
    window.addEventListener("hashchange", update);
    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener("hashchange", update);
    };
  }, []);
  useEffect(() => {
    if (web || stack.length === 1) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => { back(); return true; });
    return () => subscription.remove();
  }, [stack.length, back]);
  return { ...current, navigate, back };
}
