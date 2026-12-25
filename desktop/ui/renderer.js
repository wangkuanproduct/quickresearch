const runButton = document.querySelector("#runTask");
const competitorInputs = document.querySelector("#competitorInputs");
const homeView = document.querySelector("#homeView");
const tasksView = document.querySelector("#tasksView");
const workspace = document.querySelector(".workspace");
const openTasksButton = document.querySelector("#openTasks");
const backToHomeButton = document.querySelector("#backToHome");
const startNewTaskButton = document.querySelector("#startNewTask");
const startFirstTaskButton = document.querySelector("#startFirstTask");
const taskList = document.querySelector("#taskList");
const tasksEmpty = document.querySelector("#tasksEmpty");
const taskBadge = document.querySelector("#taskBadge");
const toast = document.querySelector("#toast");
const modal = document.querySelector("#approvalModal");
const competitorStep = document.querySelector("#competitorStep");
const sourceStep = document.querySelector("#sourceStep");
const competitorList = document.querySelector("#competitorList");
const sourceDiscovery = document.querySelector("#sourceDiscovery");
const approvalTitle = document.querySelector("#approvalTitle");
const sourceHint = document.querySelector("#sourceHint");
const sourceHint2 = document.querySelector("#sourceHint2");
const confirmCompetitors = document.querySelector("#confirmCompetitors");
const addCompetitorButton = document.querySelector("#addCompetitor");
const selectAllButton = document.querySelector("#selectAllSources");
const clearAllButton = document.querySelector("#clearAllSources");
const backToCompetitorsButton = document.querySelector("#backToCompetitors");
const confirmButton = document.querySelector("#confirmApproval");
const cancelButton = document.querySelector("#cancelApproval");
const modelGuideBanner = document.querySelector("#modelGuideBanner");
const modelGuideAction = document.querySelector("#modelGuideAction");
const openSettingsButton = document.querySelector("#openSettings");
const settingsModal = document.querySelector("#settingsModal");
const settingsForm = document.querySelector("#settingsForm");
const closeSettingsXButton = document.querySelector("#closeSettingsX");
const testSettingsButton = document.querySelector("#testSettings");
const baseUrlInput = document.querySelector("#baseUrl");
const modelNameInput = document.querySelector("#modelName");
const apiKeyInput = document.querySelector("#apiKey");
const settingsStatus = document.querySelector("#settingsStatus");
const modelStatus = document.querySelector("#modelStatus");

const tasks = new Map();
let discoveredSources = [];
let latestConfig = { configured: false };
let discoveryAttempt = 0;
let toastTimer;
let guideShown = false;

function renderCompetitorInputs() {
  competitorInputs.innerHTML = "";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "competitor-input";
  input.placeholder = "请输入竞品名称，或多个国家地区分隔，或一个行业名（如 C端电商平台）";
  competitorInputs.appendChild(input);
  competitorInputs.querySelector("input")?.focus();
}

function getCompetitorNames() {
  const input = competitorInputs.querySelector(".competitor-input");
  if (!input) return [];
  return input.value
    .split(/[、,，;；\n]+/)
    .map((name) => name.trim())
    .filter(Boolean);
}

function getSelectedDimensions() {
  return [...document.querySelectorAll(".dim-check input:checked")].map((checkbox) => checkbox.value);
}

function showHome() {
  tasksView.classList.add("hidden");
  homeView.classList.remove("hidden");
  renderCompetitorInputs();
}

function showTasks() {
  homeView.classList.add("hidden");
  tasksView.classList.remove("hidden");
  workspace.scrollTop = 0;
  updateEmptyState();
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 4000);
}

function updateBadge() {
  const runningCount = [...tasks.values()].filter((task) => task.status === "running").length;
  taskBadge.textContent = String(runningCount);
  taskBadge.classList.toggle("hidden", runningCount === 0);
}

function updateEmptyState() {
  tasksEmpty.classList.toggle("hidden", tasks.size > 0);
  taskList.classList.toggle("hidden", tasks.size === 0);
}

function createTaskCard(taskId, prompt) {
  const card = document.createElement("article");
  card.className = "task-card";
  card.dataset.taskId = taskId;

  const head = document.createElement("div");
  head.className = "task-card-head";
  const title = document.createElement("strong");
  title.className = "task-title";
  title.textContent = prompt.length > 72 ? `${prompt.slice(0, 72)}…` : prompt;
  title.title = prompt;
  const statusChip = document.createElement("span");
  statusChip.className = "status-chip running";
  statusChip.textContent = "运行中";
  head.append(title, statusChip);

  const progress = document.createElement("div");
  progress.className = "task-progress";
  progress.textContent = "正在准备…";

  const steps = document.createElement("div");
  steps.className = "task-steps";
  const stepDots = {};
  for (const name of ["approval", "browse", "extract", "generate"]) {
    const dot = document.createElement("span");
    dot.className = "task-step";
    dot.dataset.step = name;
    steps.appendChild(dot);
    stepDots[name] = dot;
  }

  const logDetails = document.createElement("details");
  logDetails.className = "task-log";
  const summary = document.createElement("summary");
  summary.textContent = "运行日志";
  const pre = document.createElement("pre");
  pre.className = "task-log-pre";
  pre.textContent = "";
  logDetails.append(summary, pre);

  const resultsTitle = document.createElement("div");
  resultsTitle.className = "task-results-title hidden";
  resultsTitle.textContent = "运行结果";

  const artifacts = document.createElement("div");
  artifacts.className = "task-artifacts";

  card.append(head, progress, steps, logDetails, resultsTitle, artifacts);
  taskList.prepend(card);

  return {
    id: taskId,
    prompt,
    status: "running",
    stepStates: { approval: "pending", browse: "pending", extract: "pending", generate: "pending" },
    logs: [],
    artifacts: [],
    refs: { title, statusChip, progress, stepDots, logDetails, pre, resultsTitle, artifacts }
  };
}

function setTaskStatus(task, text, state) {
  task.status = state === "running" ? "running" : (state === "done" ? "done" : state);
  task.refs.statusChip.textContent = text;
  task.refs.statusChip.className = `status-chip ${state}`;
  updateBadge();
}

function setTaskStep(task, name, state) {
  task.stepStates[name] = state;
  const dot = task.refs.stepDots[name];
  if (dot) dot.className = `task-step ${state}`;
}

function setTaskProgress(task, text) {
  task.refs.progress.textContent = text;
}

function appendTaskLog(task, message) {
  task.logs.push(message);
  const pre = task.refs.pre;
  pre.textContent += `${message}\n`;
  pre.scrollTop = pre.scrollHeight;
}

function showTaskArtifacts(task, artifacts) {
  task.artifacts = artifacts;
  const container = task.refs.artifacts;
  container.innerHTML = "";
  if (!artifacts || artifacts.length === 0) return;
  task.refs.resultsTitle.classList.remove("hidden");
  for (const artifact of artifacts) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "artifact-button";
    button.innerHTML = `<span class="artifact-kind">${artifact.kind}</span><span><strong>${artifact.label}</strong><small>点击打开本地文件</small></span>`;
    button.addEventListener("click", () => window.officeAgent.openArtifact(artifact.path));
    container.appendChild(button);
  }
}

function showModelState(config) {
  const pillDot = modelStatus.querySelector("i");
  modelStatus.replaceChildren(pillDot, document.createTextNode(config.configured ? `模型 · ${config.model}` : "未配置模型"));
  if (pillDot) pillDot.style.background = config.configured ? "var(--done)" : "var(--danger)";
  settingsStatus.textContent = config.configured ? `已安全保存 · ${config.model}` : "尚未配置 API Key";
  settingsStatus.className = `settings-status ${config.configured ? "success" : ""}`;
}

function updateModelGuide(config) {
  modelGuideBanner.classList.toggle("hidden", Boolean(config.configured));
}

async function loadModelConfig() {
  try {
    const config = await window.officeAgent.getLlmConfig();
    latestConfig = config;
    baseUrlInput.value = config.baseUrl || "";
    modelNameInput.value = config.model || "";
    apiKeyInput.value = "";
    showModelState(config);
    updateModelGuide(config);
    return config;
  } catch (error) {
    settingsStatus.textContent = error.message;
    settingsStatus.className = "settings-status error";
    return latestConfig;
  }
}

async function openSettings() {
  settingsModal.classList.remove("hidden");
  await loadModelConfig();
  baseUrlInput.focus();
}

/* ---------- 两步确认弹窗 ---------- */

function showStep(step) {
  competitorStep.classList.toggle("hidden", step !== "competitor");
  sourceStep.classList.toggle("hidden", step !== "source");
  modal.classList.remove("hidden");
}

function setCompetitorLoading() {
  competitorList.className = "competitor-list loading-state";
  competitorList.innerHTML = "<span></span><strong>正在识别竞品</strong><small>使用模型发现行业内的主要同类竞品</small>";
  confirmCompetitors.disabled = true;
  confirmCompetitors.textContent = "确认竞品，搜索来源";
}

function setSourceLoading() {
  sourceDiscovery.className = "source-discovery loading-state";
  sourceDiscovery.innerHTML = "<span></span><strong>正在搜索公开网页</strong><small>不会访问你的浏览历史或登录状态</small>";
  confirmButton.disabled = true;
  confirmButton.textContent = "确认来源并开始";
}

function addCompetitorRow(name = "", reason = "") {
  const row = document.createElement("div");
  row.className = "competitor-row";
  const body = document.createElement("div");
  body.className = "competitor-row-main";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "competitor-edit";
  input.value = name;
  input.placeholder = "竞品名称";
  input.setAttribute("aria-label", "竞品名称");
  input.addEventListener("input", updateCompetitorConfirmState);
  body.appendChild(input);
  if (reason) {
    const why = document.createElement("small");
    why.className = "competitor-why";
    why.textContent = reason;
    body.appendChild(why);
  }
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "competitor-remove";
  remove.textContent = "删除";
  remove.setAttribute("aria-label", "删除该竞品");
  remove.addEventListener("click", () => {
    row.remove();
    updateCompetitorConfirmState();
  });
  row.append(body, remove);
  competitorList.appendChild(row);
}

function getConfirmedCompetitors() {
  return [...competitorList.querySelectorAll(".competitor-edit")]
    .map((input) => input.value.trim())
    .filter(Boolean);
}

function updateCompetitorConfirmState() {
  const count = getConfirmedCompetitors().length;
  confirmCompetitors.disabled = count === 0;
  confirmCompetitors.textContent = count > 0 ? `确认 ${count} 个竞品，搜索来源` : "确认竞品，搜索来源";
}

function renderCompetitors(result) {
  const competitors = result.competitors || [];
  competitorList.className = "competitor-list";
  competitorList.innerHTML = "";
  competitors.forEach((item) => addCompetitorRow(item.name, item.reason));
  if (competitors.length === 0) {
    addCompetitorRow();
  }
  approvalTitle.textContent = "这些是要调研的竞品吗？";
  sourceHint.textContent = result.kind === "industry"
    ? `识别到「${result.industry}」的 ${competitors.length} 个主要同类竞品，可增删改后确认。`
    : `识别到 ${competitors.length} 个竞品，可增删改后确认。`;
  updateCompetitorConfirmState();
}

function renderCompetitorError(error) {
  competitorList.className = "competitor-list";
  competitorList.innerHTML = "";
  const message = document.createElement("div");
  message.className = "source-error";
  message.textContent = error.message || "未能识别竞品，请改为直接输入竞品名称后重试。";
  competitorList.appendChild(message);
  approvalTitle.textContent = "没有识别到竞品";
  sourceHint.textContent = "关闭窗口，改为直接输入竞品名称（用顿号或逗号分隔）后重试。";
}

/* ---------- 来源勾选汇总 ---------- */

function selectedSources() {
  return [...sourceDiscovery.querySelectorAll("input:checked")]
    .map((input) => discoveredSources[Number(input.value)])
    .filter(Boolean);
}

function updateConfirmState() {
  const count = selectedSources().length;
  confirmButton.disabled = count === 0;
  confirmButton.textContent = count > 0 ? `确认 ${count} 个来源并开始` : "确认来源并开始";
}

function setAllSources(checked) {
  sourceDiscovery.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
    checkbox.checked = checked;
  });
  updateConfirmState();
}

function renderSources(result) {
  discoveredSources = result.results || [];
  sourceDiscovery.className = "source-discovery";
  sourceDiscovery.innerHTML = "";

  if (discoveredSources.length === 0) {
    const empty = document.createElement("div");
    empty.className = "source-error";
    empty.textContent = "没有搜到可用来源，请返回上一步调整竞品名称后重试。";
    sourceDiscovery.appendChild(empty);
    updateConfirmState();
    return;
  }

  const groups = new Map();
  discoveredSources.forEach((source, globalIndex) => {
    const key = source.product || "未分类";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ source, globalIndex });
  });

  for (const [product, entries] of groups) {
    const head = document.createElement("div");
    head.className = "source-group-head";
    head.append(document.createTextNode(product));
    const count = document.createElement("em");
    count.textContent = `${entries.length} 条`;
    head.appendChild(count);
    sourceDiscovery.appendChild(head);

    entries.forEach(({ source, globalIndex }, positionInGroup) => {
      const option = document.createElement("label");
      option.className = "source-option";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.value = String(globalIndex);
      checkbox.checked = positionInGroup < 3;
      checkbox.addEventListener("change", updateConfirmState);
      const copy = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = source.title;
      const snippet = document.createElement("small");
      snippet.textContent = source.snippet || source.url;
      const domain = document.createElement("em");
      domain.textContent = source.domain;
      copy.append(title, snippet);
      option.append(checkbox, copy, domain);
      sourceDiscovery.appendChild(option);
    });
  }

  if (result.missing?.length) {
    const missingNote = document.createElement("div");
    missingNote.className = "source-missing";
    missingNote.textContent = `部分竞品未搜到来源：${result.missing.join("、")}（可返回上一步移除它们）`;
    sourceDiscovery.appendChild(missingNote);
  }

  updateConfirmState();
}

function renderSourceSearchError(error) {
  discoveredSources = [];
  sourceDiscovery.className = "source-discovery";
  sourceDiscovery.innerHTML = "";
  const message = document.createElement("div");
  message.className = "source-error";
  message.textContent = error.message || "来源搜索失败，请返回上一步调整竞品后重试。";
  sourceDiscovery.appendChild(message);
  updateConfirmState();
}

/* ---------- 主流程：输入 → 竞品确认 → 来源勾选 → 执行 ---------- */

runButton.addEventListener("click", async () => {
  if (!latestConfig.configured) {
    showToast("首次使用需先配置模型，配置后才能开始分析");
    openSettings();
    return;
  }
  const names = getCompetitorNames();
  if (names.length === 0) {
    showToast("请先输入至少一个竞品名称，或一个行业名");
    return;
  }
  const prompt = `调研 ${names.join("、")}，比较功能、价格、目标用户、优劣势与市场定位`;
  const attempt = ++discoveryAttempt;
  showStep("competitor");
  approvalTitle.textContent = "正在识别调研对象…";
  sourceHint.textContent = "输入行业名时会自动发现同类竞品；输入竞品清单时直接沿用。可增删改后确认。";
  setCompetitorLoading();
  try {
    const result = await window.officeAgent.discoverSources(prompt);
    if (attempt === discoveryAttempt) renderCompetitors(result);
  } catch (error) {
    if (attempt === discoveryAttempt) renderCompetitorError(error);
  }
});

confirmCompetitors.addEventListener("click", async () => {
  const names = getConfirmedCompetitors();
  if (names.length === 0) return;
  const attempt = ++discoveryAttempt;
  showStep("source");
  sourceHint2.textContent = `正在为 ${names.length} 家竞品搜索公开来源，每家自动预选前 3 条；约需 1～2 分钟，请勿关闭窗口。`;
  setSourceLoading();
  const offProgress = window.officeAgent.onSourcesProgress &&
    window.officeAgent.onSourcesProgress((progress) => {
      if (attempt !== discoveryAttempt) return;
      sourceHint2.textContent = `已搜完 ${progress.index}/${progress.total} 家：${progress.name}，继续搜索其余竞品…`;
    });
  try {
    const result = await window.officeAgent.searchSources({ prompt: `调研 ${names.join("、")}`, competitors: names });
    if (attempt === discoveryAttempt) renderSources(result);
  } catch (error) {
    if (attempt === discoveryAttempt) renderSourceSearchError(error);
  } finally {
    if (offProgress) offProgress();
  }
});

backToCompetitorsButton.addEventListener("click", () => {
  showStep("competitor");
});

addCompetitorButton.addEventListener("click", () => {
  addCompetitorRow();
  updateCompetitorConfirmState();
});

selectAllButton.addEventListener("click", () => setAllSources(true));
clearAllButton.addEventListener("click", () => setAllSources(false));

confirmButton.addEventListener("click", async () => {
  const sources = selectedSources();
  if (sources.length === 0) return;
  const competitorNames = getConfirmedCompetitors();
  const dimensions = getSelectedDimensions();
  const prompt = `调研 ${competitorNames.join("、")}，比较功能、价格、目标用户、优劣势与市场定位`;
  modal.classList.add("hidden");
  confirmButton.disabled = true;
  try {
    const result = await window.officeAgent.startTask({ prompt, sources, dimensions });
    const task = createTaskCard(result.taskId, result.prompt || prompt);
    tasks.set(result.taskId, task);
    updateEmptyState();
    updateBadge();
    showHome();
    showToast("任务已在后台开始，可随时在「任务」中查看进度");
  } catch (error) {
    showToast(error.message || "任务启动失败");
  }
});

cancelButton.addEventListener("click", () => {
  discoveryAttempt += 1;
  modal.classList.add("hidden");
  showStep("competitor");
});

/* ---------- 任务工作台导航 ---------- */

openTasksButton.addEventListener("click", showTasks);
backToHomeButton.addEventListener("click", showHome);
startNewTaskButton.addEventListener("click", showHome);
startFirstTaskButton.addEventListener("click", showHome);

/* ---------- 模型设置 ---------- */

modelGuideAction.addEventListener("click", openSettings);
openSettingsButton.addEventListener("click", openSettings);
closeSettingsXButton.addEventListener("click", () => settingsModal.classList.add("hidden"));
settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  settingsStatus.textContent = "正在安全保存…";
  settingsStatus.className = "settings-status";
  try {
    const config = await window.officeAgent.saveLlmConfig({
      baseUrl: baseUrlInput.value,
      model: modelNameInput.value,
      apiKey: apiKeyInput.value
    });
    apiKeyInput.value = "";
    latestConfig = config;
    showModelState(config);
    updateModelGuide(config);
  } catch (error) {
    settingsStatus.textContent = error.message;
    settingsStatus.className = "settings-status error";
  }
});
testSettingsButton.addEventListener("click", async () => {
  testSettingsButton.disabled = true;
  settingsStatus.textContent = "正在请求模型接口…";
  settingsStatus.className = "settings-status";
  try {
    await window.officeAgent.testLlmConfig();
    settingsStatus.textContent = "连接成功，模型可用";
    settingsStatus.className = "settings-status success";
  } catch (error) {
    settingsStatus.textContent = error.message;
    settingsStatus.className = "settings-status error";
  } finally {
    testSettingsButton.disabled = false;
  }
});

/* ---------- 任务事件 ---------- */

window.officeAgent.onTaskEvent((event) => {
  const task = tasks.get(event.taskId);
  if (!task) return;

  if (event.type === "task.started") {
    setTaskProgress(task, "开始采集公开网页");
    setTaskStep(task, "approval", "done");
    setTaskStep(task, "browse", "active");
  }
  if (event.state === "started") {
    setTaskProgress(task, `正在访问 ${event.product} · ${event.source}`);
    appendTaskLog(task, `访问：${event.product} / ${event.source}`);
  }
  if (event.state === "finished") {
    appendTaskLog(task, `${event.status === 200 ? "完成" : "异常"}：${event.product} / ${event.source} · HTTP ${event.status}`);
  }
  if (event.type === "analysis.completed") {
    appendTaskLog(task, `模型已生成分析结论（${event.findingCount ?? 0} 条，每条挂来源引用）`);
  }
  if (event.type === "analysis.failed") {
    appendTaskLog(task, `分析结论生成失败：${event.message || "未知错误"}（报告降级为证据对比表）`);
  }
  if (event.type === "task.collected") {
    setTaskStep(task, "browse", "done");
    setTaskStep(task, "extract", "done");
    setTaskStep(task, "generate", "active");
    setTaskProgress(task, "正在生成 Excel 和报告");
  }
  if (event.type === "task.generating") {
    appendTaskLog(task, "正在生成本地办公成果…");
  }
  if (event.type === "task.log" && event.message) appendTaskLog(task, event.message);
  if (event.type === "task.completed") {
    setTaskStep(task, "generate", "done");
    setTaskStatus(task, "已完成", "done");
    setTaskProgress(task, `完成 · 失败来源 ${event.failedSourceCount}`);
    appendTaskLog(task, "任务完成，成果已保存到本地");
    showTaskArtifacts(task, event.artifacts);
    showToast(`任务「${task.refs.title.textContent}」已完成，可打开成果文件`);
  }
  if (event.type === "task.failed") {
    setTaskStep(task, "generate", "failed");
    setTaskStatus(task, "执行失败", "failed");
    setTaskProgress(task, event.message || "任务失败");
    appendTaskLog(task, event.message || "任务失败");
    showToast(`任务「${task.refs.title.textContent}」执行失败`);
  }
});

/* ---------- 初始化 ---------- */

loadModelConfig().then((config) => {
  if (!config?.configured && !guideShown) {
    guideShown = true;
    openSettings();
  }
});
updateEmptyState();
renderCompetitorInputs();