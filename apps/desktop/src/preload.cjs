// The start screen's bridge to the shell, `window.epsqDesktop` (DesktopBridge in
// apps/web/src/desktop-types.ts). A sandboxed preload, so plain CommonJS. Only the start screen
// gets it; the editor on a project talks to its server alone.
const { contextBridge, ipcRenderer } = require("electron");

if (location.protocol === "epsq:" && location.host === "start") {
  contextBridge.exposeInMainWorld("epsqDesktop", {
    start: () => ipcRenderer.invoke("start"),
    searchCrs: (text) => ipcRenderer.invoke("search-crs", text),
    checkLocalServer: (input) => ipcRenderer.invoke("check-local-server", input),
    keepLocalServer: (input) => ipcRenderer.invoke("keep-local-server", input),
    createLocalProject: (input) => ipcRenderer.invoke("create-local-project", input),
    checkConnection: (input) => ipcRenderer.invoke("check-connection", input),
    saveConnection: (input) => ipcRenderer.invoke("save-connection", input),
    open: (id) => ipcRenderer.invoke("open", id),
  });
}
