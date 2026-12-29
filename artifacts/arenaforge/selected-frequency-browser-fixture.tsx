import React from "react";
import {createRoot} from "react-dom/client";
import {NativeSourceAudition} from "./src/components/waveyard/studio/NativeSourceAudition";
import "./src/app/waveyard/waveyard.css";
createRoot(document.getElementById("root")!).render(<div data-testid="mashup-studio"><NativeSourceAudition projectId="P" vocalsId="B" bedId="A" vocalName="Fixture vocal" bedName="Fixture backing"/><audio aria-label="Other studio audio"/></div>);
