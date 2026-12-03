import { useSyncExternalStore } from "react";

export type Route =
  | { name: "session" }
  | { name: "remote"; mode?: "host" | "client" }
  | { name: "voice" }
  | { name: "history"; id?: string }
  | { name: "presets" }
  | { name: "preset"; slot: number }
  | { name: "lights" }
  | { name: "settings" };

function parse(hash: string): Route {
  const clean = hash.replace(/^#\/?/, "");
  const [pathPart] = clean.split("?");
  const parts = (pathPart ?? "").split("/").filter(Boolean);
  switch (parts[0]) {
    case "remote":
      return { name: "remote", mode: parts[1] === "host" ? "host" : parts[1] === "client" ? "client" : undefined };
    case "voice":
      return { name: "voice" };
    case "history":
      return { name: "history", id: parts[1] };
    case "presets":
      if (parts[1] !== undefined) {
        const n = Number(parts[1].replace(/^p/, ""));
        if (Number.isInteger(n) && n >= 0 && n <= 3) return { name: "preset", slot: n };
      }
      return { name: "presets" };
    case "lights":
      return { name: "lights" };
    case "settings":
    case "appearance":
      return { name: "settings" };
    default:
      return { name: "session" };
  }
}

const listeners = new Set<() => void>();
let current = parse(typeof location !== "undefined" ? location.hash : "");

if (typeof window !== "undefined") {
  window.addEventListener("hashchange", () => {
    current = parse(location.hash);
    for (const l of listeners) l();
  });
}

export const navigate = (path: string) => {
  location.hash = path.startsWith("#") ? path : `#/${path.replace(/^\//, "")}`;
};

export const back = () => (history.length > 1 ? history.back() : navigate("/"));

export const useRoute = () =>
  useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => current,
  );
