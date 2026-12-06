import { useEffect } from "react";
import "./App.css";
import { events } from "./lib/ipc";
import { useGcsStore } from "./store/gcsStore";
import { TopRibbon } from "./components/TopRibbon";
import { MissionRail } from "./components/MissionRail";
import { SituationMap } from "./components/SituationMap";
import { InspectionDrawer } from "./components/InspectionDrawer";
import { ConnectionModal } from "./components/ConnectionModal";
import { ConsequenceModal } from "./components/ConsequenceModal";
import { AlertBanner } from "./components/AlertBanner";

function App() {
  const initFromBackend = useGcsStore((s) => s.initFromBackend);
  const applyTelemetrySnapshot = useGcsStore((s) => s.applyTelemetrySnapshot);
  const pushRaisedAlert = useGcsStore((s) => s.pushRaisedAlert);

  useEffect(() => {
    void initFromBackend();

    let unlistenTelemetry: (() => void) | undefined;
    let unlistenAlerts: (() => void) | undefined;

    void events
      .onTelemetry((snapshot) => {
        applyTelemetrySnapshot(snapshot);
      })
      .then((fn) => {
        unlistenTelemetry = fn;
      });

    void events
      .onAlertRaised((alert) => {
        pushRaisedAlert(alert);
      })
      .then((fn) => {
        unlistenAlerts = fn;
      });

    return () => {
      if (unlistenTelemetry) unlistenTelemetry();
      if (unlistenAlerts) unlistenAlerts();
    };
  }, [initFromBackend, applyTelemetrySnapshot, pushRaisedAlert]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#070b12] text-slate-100 overflow-hidden">
      <TopRibbon />
      <AlertBanner />
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <MissionRail />
        <SituationMap />
        <InspectionDrawer />
      </div>
      <ConnectionModal />
      <ConsequenceModal />
    </div>
  );
}

export default App;
