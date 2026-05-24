const http = require("node:http");
const crypto = require("node:crypto");
const path = require("node:path");
const { promises: fs } = require("node:fs");

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_FILE = process.env.DATA_FILE || path.join(ROOT, "data", "tasks.json");
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const MAX_BODY_BYTES = 1024 * 1024;
const PRIORITIES = new Set(["low", "medium", "high"]);

let state = { tasks: [], revision: 0 };
let mutationQueue = Promise.resolve();
const eventClients = new Set();

class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

async function initializeStore() {
  await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });

  try {
    const file = await fs.readFile(DATA_FILE, "utf8");
    const stored = JSON.parse(file);
    if (Array.isArray(stored)) {
      state = { tasks: stored, revision: Date.now() };
    } else {
      state = {
        tasks: Array.isArray(stored.tasks) ? stored.tasks : [],
        revision: Number(stored.revision) || Date.now(),
      };
    }
  } catch (error) {
    if (error.code !== "ENOENT") {
      throw error;
    }
    await persistStore();
  }
}

async function persistStore() {
  const tempFile = `${DATA_FILE}.tmp`;
  await fs.writeFile(tempFile, `${JSON.stringify(state, null, 2)}\n`, "utf8");
  await fs.rename(tempFile, DATA_FILE);
}

function sendJson(response, statusCode, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  response.end(body);
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    let body = "";

    request.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        reject(new HttpError(413, "Request body is too large."));
        request.destroy();
        return;
      }
      body += chunk;
    });

    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new HttpError(400, "Request body must contain valid JSON."));
      }
    });

    request.on("error", reject);
  });
}

function stringValue(value, fallback = "", maximumLength = 4000) {
  const string = value == null ? fallback : String(value);
  return string.trim().slice(0, maximumLength);
}

function normalizeTask(input) {
  const title = stringValue(input.title, "", 120);
  if (!title) {
    throw new HttpError(400, "A task title is required.");
  }

  const priority = stringValue(input.priority, "medium", 10).toLowerCase();
  if (!PRIORITIES.has(priority)) {
    throw new HttpError(400, "Priority must be low, medium, or high.");
  }

  let dueAt = null;
  if (input.dueAt) {
    const dueDate = new Date(input.dueAt);
    if (Number.isNaN(dueDate.getTime())) {
      throw new HttpError(400, "Due date is not valid.");
    }
    dueAt = dueDate.toISOString();
  }

  const reminderMinutes = Number(input.reminderMinutes ?? 30);
  if (!Number.isInteger(reminderMinutes) || reminderMinutes < 0 || reminderMinutes > 10080) {
    throw new HttpError(400, "Reminder time must be between 0 and 10080 minutes.");
  }

  return {
    title,
    description: stringValue(input.description, "", 1000),
    category: stringValue(input.category, "Personal", 40) || "Personal",
    priority,
    dueAt,
    reminderMinutes,
    completed: Boolean(input.completed),
  };
}

function snapshot() {
  return { tasks: state.tasks, revision: state.revision };
}

function broadcastTasks() {
  const payload = JSON.stringify(snapshot());
  for (const client of eventClients) {
    client.write(`event: tasks\ndata: ${payload}\n\n`);
  }
}

function commitMutation(mutation) {
  let result;
  mutationQueue = mutationQueue.then(async () => {
    result = mutation();
    state.revision += 1;
    await persistStore();
    broadcastTasks();
  });
  return mutationQueue.then(() => result);
}

async function handleApi(request, response, url) {
  if (request.method === "GET" && url.pathname === "/api/health") {
    sendJson(response, 200, { ok: true, taskCount: state.tasks.length });
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/tasks") {
    sendJson(response, 200, snapshot());
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/events") {
    response.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    response.write(`event: connected\ndata: ${JSON.stringify(snapshot())}\n\n`);
    eventClients.add(response);

    const heartbeat = setInterval(() => {
      response.write(": heartbeat\n\n");
    }, 25000);

    request.on("close", () => {
      clearInterval(heartbeat);
      eventClients.delete(response);
    });
    return true;
  }

  if (request.method === "POST" && url.pathname === "/api/tasks") {
    const body = await readJsonBody(request);
    const fields = normalizeTask(body);
    const now = new Date().toISOString();
    const task = {
      id: crypto.randomUUID(),
      ...fields,
      createdAt: now,
      updatedAt: now,
      completedAt: fields.completed ? now : null,
    };
    await commitMutation(() => {
      state.tasks.unshift(task);
      return task;
    });
    sendJson(response, 201, { task, ...snapshot() });
    return true;
  }

  const taskRoute = url.pathname.match(/^\/api\/tasks\/([a-f0-9-]+)$/i);
  if (!taskRoute) {
    return false;
  }

  const taskId = taskRoute[1];
  const current = state.tasks.find((task) => task.id === taskId);
  if (!current) {
    throw new HttpError(404, "Task not found.");
  }

  if (request.method === "PATCH") {
    const body = await readJsonBody(request);
    const fields = normalizeTask({ ...current, ...body });
    const now = new Date().toISOString();
    const updatedTask = {
      ...current,
      ...fields,
      updatedAt: now,
      completedAt: fields.completed ? current.completedAt || now : null,
    };
    await commitMutation(() => {
      state.tasks = state.tasks.map((task) => (task.id === taskId ? updatedTask : task));
      return updatedTask;
    });
    sendJson(response, 200, { task: updatedTask, ...snapshot() });
    return true;
  }

  if (request.method === "DELETE") {
    await commitMutation(() => {
      state.tasks = state.tasks.filter((task) => task.id !== taskId);
      return current;
    });
    sendJson(response, 200, { deleted: current, ...snapshot() });
    return true;
  }

  return false;
}

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

async function serveStatic(response, pathname) {
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const resolvedPath = path.resolve(PUBLIC_DIR, `.${requestedPath}`);

  if (!resolvedPath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    throw new HttpError(403, "Access denied.");
  }

  try {
    const file = await fs.readFile(resolvedPath);
    response.writeHead(200, {
      "Content-Type": MIME_TYPES[path.extname(resolvedPath)] || "application/octet-stream",
      "Cache-Control":
        requestedPath === "/index.html" || requestedPath === "/service-worker.js"
          ? "no-cache"
          : "public, max-age=3600",
    });
    response.end(file);
  } catch (error) {
    if (error.code === "ENOENT" && !path.extname(pathname)) {
      await serveStatic(response, "/index.html");
      return;
    }
    if (error.code === "ENOENT") {
      throw new HttpError(404, "File not found.");
    }
    throw error;
  }
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      const handled = await handleApi(request, response, url);
      if (!handled) {
        throw new HttpError(404, "API endpoint not found.");
      }
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      throw new HttpError(405, "Method not allowed.");
    }
    await serveStatic(response, url.pathname);
  } catch (error) {
    if (response.headersSent) {
      response.end();
      return;
    }
    const statusCode = error.statusCode || 500;
    if (statusCode === 500) {
      console.error(error);
    }
    sendJson(response, statusCode, { error: error.message || "Internal server error." });
  }
});

initializeStore()
  .then(() => {
    server.listen(PORT, HOST, () => {
      console.log(`To-Do List Tracker is running at http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Unable to initialize task storage.", error);
    process.exitCode = 1;
  });
