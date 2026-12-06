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
import { ParametersView } from "./components/ParametersView";
import { ReplayConsoleView } from "./components/ReplayConsoleView";
import { SetupCalibrationView } from "./components/SetupCalibrationView";

function App() {
  const activeTab = useGcsStore((s) => s.activeTab);
  const initFromBackend = useGcsStore((s) => s.initFromBackend);
  const applyTelemetrySnapshot = useGcsStore((s) => s.applyTelemetrySnapshot);
  const pushRaisedAlert = useGcsStore((s) => s.pushRaisedAlert);
  const setMissionUploadProgress = useGcsStore((s) => s.setMissionUploadProgress);
  const tickDemoMode = useGcsStore((s) => s.tickDemoMode);

  useEffect(() => {
    void initFromBackend();

    const demoTimer = window.setInterval(() => {
      tickDemoMode(performance.now() / 1000);
    }, 200);

    let unlistenTelemetry: (() => void) | undefined;
    let unlistenAlerts: (() => void) | undefined;
    let unlistenMissionProgress: (() => void) | undefined;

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

    void events
      .onMissionUploadProgress((progress) => {
        setMissionUploadProgress(progress);
      })
      .then((fn) => {
        unlistenMissionProgress = fn;
      });

    return () => {
      window.clearInterval(demoTimer);
      if (unlistenTelemetry) unlistenTelemetry();
      if (unlistenAlerts) unlistenAlerts();
      if (unlistenMissionProgress) unlistenMissionProgress();
    };
  }, [initFromBackend, applyTelemetrySnapshot, pushRaisedAlert, setMissionUploadProgress, tickDemoMode]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#070b12] text-slate-100 overflow-hidden">
      <TopRibbon />
      <AlertBanner />
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {activeTab === "tactical" && (
          <>
            <MissionRail />
            <SituationMap />
            <InspectionDrawer />
          </>
        )}
        {activeTab === "parameters" && <ParametersView />}
        {activeTab === "replay" && <ReplayConsoleView />}
        {activeTab === "setup" && <SetupCalibrationView />}
      </div>
      <ConnectionModal />
      <ConsequenceModal />
    </div>
  );
}

export default App;
