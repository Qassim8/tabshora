import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { AppProviders } from "./app/providers";
import { setActorProvider } from "./services";
import { useAppContext } from "./stores/appContext";

// Mock mode: the services read the acting user from the UI context.
setActorProvider(() => useAppContext.getState().currentUserId);

const root = document.getElementById("root");
if (!root) throw new Error("#root element is missing from index.html");

createRoot(root).render(
  <StrictMode>
    <AppProviders>
      <App />
    </AppProviders>
  </StrictMode>,
);
