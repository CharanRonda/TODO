const CACHE_KEY = "taskloom.tasks.v1";
const NOTIFIED_KEY = "taskloom.notified.v1";

const elements = {
  taskForm: document.querySelector("#taskForm"),
  taskId: document.querySelector("#taskId"),
  title: document.querySelector("#title"),
  description: document.querySelector("#description"),
  category: document.querySelector("#category"),
  priority: document.querySelector("#priority"),
  dueAt: document.querySelector("#dueAt"),
  reminderMinutes: document.querySelector("#reminderMinutes"),
  saveButton: document.querySelector("#saveButton"),
  saveLabel: document.querySelector("#saveLabel"),
  formHeading: document.querySelector("#formHeading"),
  cancelEditButton: document.querySelector("#cancelEditButton"),
  notificationButton: document.querySelector("#notificationButton"),
  connectionStatus: document.querySelector("#connectionStatus"),
  openCount: document.querySelector("#openCount"),
  todayCount: document.querySelector("#todayCount"),
  completedCount: document.querySelector("#completedCount"),
  filters: document.querySelector("#filters"),
  searchInput: document.querySelector("#searchInput"),
  sortSelect: document.querySelector("#sortSelect"),
  resultCount: document.querySelector("#resultCount"),
  taskList: document.querySelector("#taskList"),
  toastStack: document.querySelector("#toastStack"),
};

const app = {
  tasks: readCachedTasks(),
  revision: 0,
  filter: "all",
  query: "",
  sort: "deadline",
  eventSource: null,
};

function readCachedTasks() {
  try {
    const tasks = JSON.parse(localStorage.getItem(CACHE_KEY) || "[]");
    return Array.isArray(tasks) ? tasks : [];
  } catch {
    return [];
  }
}

function cacheTasks() {
  localStorage.setItem(CACHE_KEY, JSON.stringify(app.tasks));
}

function setConnectionStatus(label, mode = "") {
  elements.connectionStatus.className = `sync-pill ${mode}`.trim();
  elements.connectionStatus.lastChild.textContent = label;
}

function toast(message, mode = "") {
  const item = document.createElement("div");
  item.className = `toast ${mode}`.trim();
  item.textContent = message;
  elements.toastStack.append(item);
  window.setTimeout(() => item.remove(), 3600);
}

function createElement(tag, className, text) {
  const item = document.createElement(tag);
  if (className) {
    item.className = className;
  }
  if (text !== undefined) {
    item.textContent = text;
  }
  return item;
}

function dateKey(date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function dueDate(task) {
  return task.dueAt ? new Date(task.dueAt) : null;
}

function isDueToday(task) {
  const due = dueDate(task);
  return due && dateKey(due) === dateKey(new Date());
}

function isOverdue(task) {
  const due = dueDate(task);
  return !task.completed && due && due.getTime() < Date.now();
}

function formatDeadline(task) {
  const due = dueDate(task);
  if (!due) {
    return "No deadline";
  }
  const prefix = isOverdue(task) ? "Overdue: " : "";
  return `${prefix}${new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(due)}`;
}

function reminderLabel(minutes) {
  const value = Number(minutes);
  if (value === 0) {
    return "At deadline";
  }
  if (value === 1440) {
    return "1 day before";
  }
  if (value >= 60 && value % 60 === 0) {
    return `${value / 60} hr before`;
  }
  return `${value} min before`;
}

function filteredTasks() {
  const query = app.query.trim().toLowerCase();
  const now = Date.now();
  let tasks = app.tasks.filter((task) => {
    if (query) {
      const searchable = `${task.title} ${task.description} ${task.category}`.toLowerCase();
      if (!searchable.includes(query)) {
        return false;
      }
    }
    if (app.filter === "today") {
      return !task.completed && isDueToday(task);
    }
    if (app.filter === "upcoming") {
      const due = dueDate(task);
      return !task.completed && due && due.getTime() >= now && !isDueToday(task);
    }
    if (app.filter === "overdue") {
      return isOverdue(task);
    }
    if (app.filter === "completed") {
      return task.completed;
    }
    return true;
  });

  const priorityWeight = { high: 0, medium: 1, low: 2 };
  tasks.sort((left, right) => {
    if (left.completed !== right.completed && app.filter === "all") {
      return Number(left.completed) - Number(right.completed);
    }
    if (app.sort === "priority") {
      return priorityWeight[left.priority] - priorityWeight[right.priority];
    }
    if (app.sort === "newest") {
      return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
    }
    const leftDue = left.dueAt ? new Date(left.dueAt).getTime() : Infinity;
    const rightDue = right.dueAt ? new Date(right.dueAt).getTime() : Infinity;
    return leftDue - rightDue;
  });
  return tasks;
}

function updateMetrics() {
  elements.openCount.textContent = String(app.tasks.filter((task) => !task.completed).length);
  elements.todayCount.textContent = String(
    app.tasks.filter((task) => !task.completed && isDueToday(task)).length,
  );
  elements.completedCount.textContent = String(app.tasks.filter((task) => task.completed).length);
}

function renderEmptyState() {
  const empty = createElement("div", "empty-state");
  const title =
    app.tasks.length === 0 ? "Your horizon is clear" : "No tasks match this view";
  const description =
    app.tasks.length === 0
      ? "Add your first task to start shaping the day."
      : "Try a different filter or adjust your search.";
  empty.append(createElement("strong", "", title), createElement("p", "", description));
  elements.taskList.append(empty);
}

function taskCard(task, index) {
  const card = createElement(
    "article",
    `task-card${task.completed ? " completed" : ""}${isOverdue(task) ? " overdue" : ""}`,
  );
  card.style.animationDelay = `${Math.min(index * 30, 180)}ms`;

  const toggle = createElement("button", "completion-toggle");
  toggle.type = "button";
  toggle.setAttribute("aria-label", task.completed ? "Mark task incomplete" : "Mark task complete");
  toggle.addEventListener("click", () => toggleTask(task));

  const body = createElement("div", "task-body");
  const titleRow = createElement("div", "task-title-row");
  const priority = createElement("span", `badge ${task.priority}`, task.priority);
  titleRow.append(createElement("h3", "task-title", task.title), priority);

  const details = createElement("p", "task-details");
  details.append(
    createElement("span", "", task.category),
    createElement("span", "", formatDeadline(task)),
  );
  if (task.dueAt && !task.completed) {
    details.append(createElement("span", "", `Reminder: ${reminderLabel(task.reminderMinutes)}`));
  }
  body.append(titleRow, details);
  if (task.description) {
    body.append(createElement("p", "task-description", task.description));
  }

  const actions = createElement("div", "task-actions");
  const edit = createElement("button", "icon-button", "Edit");
  edit.type = "button";
  edit.setAttribute("aria-label", `Edit ${task.title}`);
  edit.addEventListener("click", () => beginEdit(task));
  const remove = createElement("button", "icon-button delete", "Del");
  remove.type = "button";
  remove.setAttribute("aria-label", `Delete ${task.title}`);
  remove.addEventListener("click", () => removeTask(task));
  actions.append(edit, remove);
  card.append(toggle, body, actions);
  return card;
}

function render() {
  updateMetrics();
  const tasks = filteredTasks();
  elements.resultCount.textContent = `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`;
  elements.taskList.replaceChildren();
  if (!tasks.length) {
    renderEmptyState();
    return;
  }
  tasks.forEach((task, index) => elements.taskList.append(taskCard(task, index)));
}

function applySnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.tasks)) {
    return;
  }
  if (snapshot.revision && snapshot.revision < app.revision) {
    return;
  }
  app.tasks = snapshot.tasks;
  app.revision = Number(snapshot.revision) || app.revision;
  cacheTasks();
  render();
  checkReminders();
}

async function apiRequest(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || "Unable to complete the request.");
  }
  return data;
}

async function loadTasks() {
  try {
    const snapshot = await apiRequest("/api/tasks");
    applySnapshot(snapshot);
    setConnectionStatus("Synced", "online");
  } catch {
    setConnectionStatus("Offline cache", "offline");
    render();
    toast("Showing your most recently synced tasks. Changes require a connection.", "error");
  }
}

function connectToUpdates() {
  if (app.eventSource) {
    app.eventSource.close();
  }
  if (!navigator.onLine) {
    setConnectionStatus("Offline cache", "offline");
    return;
  }

  app.eventSource = new EventSource("/api/events");
  app.eventSource.addEventListener("connected", (event) => {
    applySnapshot(JSON.parse(event.data));
    setConnectionStatus("Synced", "online");
  });
  app.eventSource.addEventListener("tasks", (event) => {
    applySnapshot(JSON.parse(event.data));
    setConnectionStatus("Updated live", "online");
  });
  app.eventSource.onerror = () => {
    setConnectionStatus(navigator.onLine ? "Reconnecting" : "Offline cache", navigator.onLine ? "" : "offline");
  };
}

function localDateTimeInput(isoDate) {
  if (!isoDate) {
    return "";
  }
  const date = new Date(isoDate);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function resetForm() {
  elements.taskForm.reset();
  elements.taskId.value = "";
  elements.category.value = "Personal";
  elements.priority.value = "medium";
  elements.reminderMinutes.value = "30";
  elements.formHeading.textContent = "New task";
  elements.saveLabel.textContent = "Add task";
  elements.cancelEditButton.classList.add("hidden");
}

function beginEdit(task) {
  elements.taskId.value = task.id;
  elements.title.value = task.title;
  elements.description.value = task.description;
  elements.category.value = task.category;
  elements.priority.value = task.priority;
  elements.dueAt.value = localDateTimeInput(task.dueAt);
  elements.reminderMinutes.value = String(task.reminderMinutes);
  elements.formHeading.textContent = "Edit task";
  elements.saveLabel.textContent = "Save changes";
  elements.cancelEditButton.classList.remove("hidden");
  elements.title.focus();
  document.querySelector(".composer").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function taskPayload() {
  const editingTask = app.tasks.find((task) => task.id === elements.taskId.value);
  return {
    title: elements.title.value,
    description: elements.description.value,
    category: elements.category.value,
    priority: elements.priority.value,
    dueAt: elements.dueAt.value ? new Date(elements.dueAt.value).toISOString() : null,
    reminderMinutes: Number(elements.reminderMinutes.value),
    completed: editingTask ? editingTask.completed : false,
  };
}

async function saveTask(event) {
  event.preventDefault();
  const id = elements.taskId.value;
  elements.saveButton.disabled = true;
  try {
    const snapshot = await apiRequest(id ? `/api/tasks/${id}` : "/api/tasks", {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(taskPayload()),
    });
    applySnapshot(snapshot);
    resetForm();
    toast(id ? "Task updated." : "Task added to your plan.");
  } catch (error) {
    toast(error.message || "Your task could not be saved.", "error");
  } finally {
    elements.saveButton.disabled = false;
  }
}

async function toggleTask(task) {
  try {
    const snapshot = await apiRequest(`/api/tasks/${task.id}`, {
      method: "PATCH",
      body: JSON.stringify({ completed: !task.completed }),
    });
    applySnapshot(snapshot);
    toast(task.completed ? "Task returned to your list." : "Nicely done. Task completed.");
  } catch (error) {
    toast(error.message || "Unable to update task.", "error");
  }
}

async function removeTask(task) {
  if (!window.confirm(`Delete "${task.title}"?`)) {
    return;
  }
  try {
    const snapshot = await apiRequest(`/api/tasks/${task.id}`, { method: "DELETE" });
    applySnapshot(snapshot);
    if (elements.taskId.value === task.id) {
      resetForm();
    }
    toast("Task deleted.");
  } catch (error) {
    toast(error.message || "Unable to delete task.", "error");
  }
}

function updateNotificationButton() {
  if (!("Notification" in window)) {
    elements.notificationButton.disabled = true;
    elements.notificationButton.lastChild.textContent = "Notifications unavailable";
    return;
  }
  const granted = Notification.permission === "granted";
  elements.notificationButton.classList.toggle("enabled", granted);
  elements.notificationButton.lastChild.textContent = granted ? "Reminders enabled" : "Enable reminders";
}

async function enableNotifications() {
  if (!("Notification" in window)) {
    toast("This browser does not support notifications.", "error");
    return;
  }
  if (Notification.permission === "denied") {
    toast("Notifications are blocked. Enable them in your browser settings.", "error");
    return;
  }
  const permission = await Notification.requestPermission();
  updateNotificationButton();
  if (permission === "granted") {
    toast("Deadline reminders are enabled while Taskloom is open.");
    checkReminders();
  }
}

async function showReminder(task) {
  const due = formatDeadline(task);
  const options = {
    body: `${due} | ${task.category}`,
    icon: "/icon.svg",
    badge: "/icon.svg",
    tag: `taskloom-${task.id}`,
    data: { url: "/" },
  };
  const registration = await navigator.serviceWorker?.getRegistration();
  if (registration) {
    registration.showNotification(`Reminder: ${task.title}`, options);
    return;
  }
  new Notification(`Reminder: ${task.title}`, options);
}

function checkReminders() {
  if (!("Notification" in window) || Notification.permission !== "granted") {
    return;
  }
  let notified = {};
  try {
    notified = JSON.parse(localStorage.getItem(NOTIFIED_KEY) || "{}");
  } catch {
    notified = {};
  }
  const now = Date.now();
  for (const task of app.tasks) {
    if (task.completed || !task.dueAt) {
      continue;
    }
    const due = new Date(task.dueAt).getTime();
    const alertAt = due - Number(task.reminderMinutes) * 60_000;
    const reminderKey = `${task.id}:${task.dueAt}:${task.reminderMinutes}`;
    if (now >= alertAt && now < due + 24 * 60 * 60_000 && !notified[reminderKey]) {
      showReminder(task).catch(() => {});
      notified[reminderKey] = now;
    }
  }
  const recent = Object.fromEntries(
    Object.entries(notified)
      .sort(([, left], [, right]) => right - left)
      .slice(0, 150),
  );
  localStorage.setItem(NOTIFIED_KEY, JSON.stringify(recent));
}

elements.taskForm.addEventListener("submit", saveTask);
elements.cancelEditButton.addEventListener("click", resetForm);
elements.notificationButton.addEventListener("click", enableNotifications);
elements.searchInput.addEventListener("input", (event) => {
  app.query = event.target.value;
  render();
});
elements.sortSelect.addEventListener("change", (event) => {
  app.sort = event.target.value;
  render();
});
elements.filters.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-filter]");
  if (!button) {
    return;
  }
  app.filter = button.dataset.filter;
  elements.filters.querySelectorAll("button").forEach((filter) => {
    filter.classList.toggle("active", filter === button);
  });
  render();
});
window.addEventListener("online", () => {
  loadTasks();
  connectToUpdates();
});
window.addEventListener("offline", () => {
  setConnectionStatus("Offline cache", "offline");
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/service-worker.js").catch(() => {});
}

updateNotificationButton();
render();
loadTasks();
connectToUpdates();
window.setInterval(checkReminders, 30_000);
