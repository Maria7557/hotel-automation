import { useCallback, useEffect, useState } from "react";
import { BackHandler, Platform } from "react-native";
import { detailFromHash, detailHref, type DetailPage } from "./detail-href";
import { actions } from "../monitoring/actions";

function overlaysDetail(page: DetailPage | undefined) {
  return page?.kind === "room" || page?.kind === "messageTemplate";
}

function pageFromHash(): DetailPage[] {
  if (Platform.OS !== "web") return [];
  const page = detailFromHash(window.location.hash);
  if (!page) return [];
  const sourceHash = window.history.state?.hotelDetailSource;
  const source = overlaysDetail(page) && typeof sourceHash === "string" ? detailFromHash(sourceHash) : null;
  return source && !overlaysDetail(source) ? [source, page] : [page];
}

export function useDetailPages() {
  const [pages, setPages] = useState<DetailPage[]>(pageFromHash);
  useEffect(() => {
    if (Platform.OS !== "web") return;
    const update = () => actions.run("ui.navigation.history", "navigation.detailPages", () => setPages(pageFromHash()), "manual");
    window.addEventListener("popstate", update);
    window.addEventListener("hashchange", update);
    return () => { window.removeEventListener("popstate", update); window.removeEventListener("hashchange", update); };
  }, []);
  const open = useCallback((page: DetailPage) => {
    if (Platform.OS === "web") window.history.pushState({ ...window.history.state, hotelDetail: true,
      hotelDetailSource: overlaysDetail(page) ? window.location.hash : null }, "", detailHref(page.kind, page.id));
    setPages((current) => [...current, page]);
  }, []);
  const back = useCallback(() => {
    if (Platform.OS === "web") {
      if (window.history.state?.hotelDetail) { window.history.back(); return; }
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
    setPages((current) => current.slice(0, -1));
  }, []);
  const clear = useCallback(() => {
    if (Platform.OS === "web" && window.location.hash) window.history.pushState(null, "", `${window.location.pathname}${window.location.search}`);
    setPages([]);
  }, []);
  useEffect(() => {
    if (!pages.length || Platform.OS === "web") return;
    const handler = BackHandler.addEventListener("hardwareBackPress", () => actions.run("ui.navigation.back", "navigation.hardwareBack", () => { back(); return true; }, "manual"));
    return () => handler.remove();
  }, [pages.length, back]);
  const page = pages.at(-1);
  return { page, source: overlaysDetail(page) ? pages.at(-2) : page, open, back, clear };
}
