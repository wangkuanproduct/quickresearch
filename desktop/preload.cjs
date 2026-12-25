const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("officeAgent", {
  discoverSources: (prompt) => ipcRenderer.invoke("sources:discover", prompt),
  searchSources: (request) => ipcRenderer.invoke("sources:search", request),
  getLlmConfig: () => ipcRenderer.invoke("llm:get-config"),
  saveLlmConfig: (config) => ipcRenderer.invoke("llm:save-config", config),
  testLlmConfig: () => ipcRenderer.invoke("llm:test-config"),
  startTask: (request) => ipcRenderer.invoke("task:start", request),
  openArtifact: (targetPath) => ipcRenderer.invoke("artifact:open", targetPath),
  onSourcesProgress: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on("sources:progress", handler);
    return () => ipcRenderer.removeListener("sources:progress", handler);
  },
  onTaskEvent: (listener) => {
    const handler = (_event, payload) => listener(payload);
    ipcRenderer.on("task:event", handler);
    return () => ipcRenderer.removeListener("task:event", handler);
  }
});
