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
    createExample: (input) => ipcRenderer.invoke("create-example", input),
    checkConnection: (input) => ipcRenderer.invoke("check-connection", input),
    saveConnection: (input) => ipcRenderer.invoke("save-connection", input),
    open: (id) => ipcRenderer.invoke("open", id),
    saveSettings: (input) => ipcRenderer.invoke("save-settings", input),
    forgetConnection: (id) => ipcRenderer.invoke("forget-connection", id),
    settings: () => ipcRenderer.invoke("settings"),
    saveLanguageModel: (input) => ipcRenderer.invoke("save-language-model", input),
    forgetLanguageModel: () => ipcRenderer.invoke("forget-language-model"),
    backupProject: (id) => ipcRenderer.invoke("backup-project", id),
    chooseBackup: () => ipcRenderer.invoke("choose-backup"),
    restoreBackup: (input) => ipcRenderer.invoke("restore-backup", input),
  });
}
