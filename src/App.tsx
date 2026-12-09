import { lazy, Suspense, useEffect, useState } from "react";
import "./App.css";
import { events } from "./lib/ipc";
import { useGcsStore } from "./store/gcsStore";
import { TopRibbon } from "./components/TopRibbon";
import { MissionRail } from "./components/MissionRail";
import { InspectionDrawer } from "./components/InspectionDrawer";
import { ConnectionModal } from "./components/ConnectionModal";
import { ConsequenceModal } from "./components/ConsequenceModal";
import { LicenseModal } from "./components/LicenseModal";
import { AlertBanner } from "./components/AlertBanner";
import { ParametersView } from "./components/ParametersView";
import { ReplayConsoleView } from "./components/ReplayConsoleView";
import { SensorsView } from "./components/SensorsView";
import { SetupCalibrationView } from "./components/SetupCalibrationView";

const SituationMap = lazy(() =>
  import("./components/SituationMap").then((module) => ({
    default: module.SituationMap,
  }))
);

function App() {
  const activeTab = useGcsStore((s) => s.activeTab);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const initFromBackend = useGcsStore((s) => s.initFromBackend);
  const applyTelemetrySnapshot = useGcsStore((s) => s.applyTelemetrySnapshot);
  const pushRaisedAlert = useGcsStore((s) => s.pushRaisedAlert);
  const setMissionUploadProgress = useGcsStore((s) => s.setMissionUploadProgress);

  useEffect(() => {
    void initFromBackend();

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

    const onOpenLicense = () => setLicenseOpen(true);
    window.addEventListener("aperture-open-license", onOpenLicense);

    return () => {
      window.removeEventListener("aperture-open-license", onOpenLicense);
      if (unlistenTelemetry) unlistenTelemetry();
      if (unlistenAlerts) unlistenAlerts();
      if (unlistenMissionProgress) unlistenMissionProgress();
    };
  }, [initFromBackend, applyTelemetrySnapshot, pushRaisedAlert, setMissionUploadProgress]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#070b12] text-slate-100 overflow-hidden">
      <TopRibbon />
      <AlertBanner />
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {activeTab === "tactical" && (
          <>
            <MissionRail />
            <Suspense
              fallback={
                <div className="relative flex-1 min-w-0 h-full flex items-center justify-center bg-[#080f1c]">
                  <div className="text-[11px] font-mono text-cyan-300 tracking-[0.16em] uppercase">
                    Loading tactical map
                  </div>
                </div>
              }
            >
              <SituationMap />
            </Suspense>
            <InspectionDrawer />
          </>
        )}
        {activeTab === "sensors" && <SensorsView />}
        {activeTab === "parameters" && <ParametersView />}
        {activeTab === "replay" && <ReplayConsoleView />}
        {activeTab === "setup" && <SetupCalibrationView />}
      </div>
      <ConnectionModal />
      <ConsequenceModal />
      <LicenseModal open={licenseOpen} onClose={() => setLicenseOpen(false)} />
    </div>
  );
}

export default App;
