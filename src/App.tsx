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

function App() {
  const initFromBackend = useGcsStore((s) => s.initFromBackend);
  const applyTelemetrySnapshot = useGcsStore((s) => s.applyTelemetrySnapshot);

  useEffect(() => {
    void initFromBackend();

    let unlisten: (() => void) | undefined;
    void events
      .onTelemetry((snapshot) => {
        applyTelemetrySnapshot(snapshot);
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      if (unlisten) unlisten();
    };
  }, [initFromBackend, applyTelemetrySnapshot]);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#070b12] text-slate-100 overflow-hidden">
      <TopRibbon />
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
