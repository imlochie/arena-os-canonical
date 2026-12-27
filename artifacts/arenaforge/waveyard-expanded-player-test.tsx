import "./src/app/waveyard/waveyard.css";
import React from "react";
import {createRoot} from "react-dom/client";
import {BrowserRouter} from "react-router-dom";
import SessionExperience from "./src/components/waveyard/library/SessionExperience";
const variant = new URLSearchParams(location.search).has("full") ? "full" : "compact";
createRoot(document.getElementById("root")!).render(<BrowserRouter><div className={"wy-host-"+variant}><SessionExperience sessionId="expanded-test" variant={variant}/></div></BrowserRouter>);