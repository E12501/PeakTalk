import { useEffect, useState } from "react";
import { Lorax } from "../rigkit";
import { remoteClient } from "../remote/remoteClient";
import { codeFromPairingText } from "../remote/remoteLink";
import { customProfiles } from "./customProfiles";
import { navigate, useRoute } from "./router";
import { HistoryScreen } from "./screens/HistoryScreen";
import { LightsScreen } from "./screens/LightsScreen";
import { PresetEditScreen } from "./screens/PresetEditScreen";
import { PresetsScreen } from "./screens/PresetsScreen";
import { RemoteScreen } from "./screens/RemoteScreen";
import { SessionScreen } from "./screens/SessionScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { VoiceScreen } from "./screens/VoiceScreen";
import { store, useRigs } from "./store";
import { SessionEdgeGlow, Wallpaper } from "./ui";

export function App() {
  const route = useRoute();
  const snap = useRigs();
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawCode = params.get("code") ?? params.get("remote");
    const rawProfile = params.get("profile");
    let changedUrl = false;

    if (rawCode) {
      const clean = codeFromPairingText(rawCode);
      if (clean) {
        remoteClient.setCode(clean);
        navigate("/remote/client");
      }
      params.delete("code");
      params.delete("remote");
      changedUrl = true;
    }

    if (rawProfile) {
      const imported = customProfiles.importShared(rawProfile);
      if (imported) {
        setToast(`Imported profile "${imported.name}"`);
        setTimeout(() => setToast(null), 4000);
      }
      params.delete("profile");
      changedUrl = true;
    }

    if (changedUrl) {
      const qs = params.toString();
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
      window.history.replaceState(null, "", nextUrl);
    }

    void store.reconnectRemembered();
  }, []);

  const opState = snap.peakPro?.state.operatingState;
  const glowPhase: 0 | 1 | 2 =
    opState === Lorax.OperatingState.preheat
      ? 1
      : opState === Lorax.OperatingState.active
        ? 2
        : 0;

  let screen;
  switch (route.name) {
    case "remote":
      screen = <RemoteScreen initialMode={route.mode} />;
      break;
    case "voice":
      screen = <VoiceScreen />;
      break;
    case "history":
      screen = <HistoryScreen id={route.id} />;
      break;
    case "presets":
      screen = <PresetsScreen />;
      break;
    case "preset":
      screen = <PresetEditScreen slot={route.slot} />;
      break;
    case "lights":
      screen = <LightsScreen />;
      break;
    case "settings":
      screen = <SettingsScreen />;
      break;
    default:
      screen = <SessionScreen toast={toast} />;
  }

  return (
    <>
      <Wallpaper />
      {screen}
      <SessionEdgeGlow phase={glowPhase} />
    </>
  );
}
