# Taskloom - To-Do List Tracker

Taskloom is a responsive productivity application for creating, editing, completing, deleting,
and tracking daily tasks. It includes deadlines, priorities, categories, reminder notifications,
search and filtered views, server persistence, and live synchronization for connected devices.

## Run Locally

Requirements: Node.js 18 or later.

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000). The server listens on all network
interfaces by default, so a phone on the same network can open the computer's local IP address
at port `3000`.

For development with automatic server restart:

```bash
npm run dev
```

## Features

- Create, edit, complete, reopen, and delete tasks.
- Set categories, priority levels, deadlines, and notification lead times.
- Filter by today's tasks, upcoming items, overdue work, or completed tasks.
- Search and sort by deadline, priority, or creation date.
- Synchronize updates instantly between open clients through Server-Sent Events.
- Persist shared task data in `data/tasks.json` on the hosting server.
- Cache the interface and latest task snapshot for read-only visibility if connectivity drops.
- Install as a lightweight Progressive Web App from supported browsers.

## Reminders

Select **Enable reminders** and grant browser notification permission. Notifications are checked
while the application is open in a browser tab or installed app. Guaranteed notifications when
all devices are closed would require a push-notification provider and user subscriptions, which
are intentionally not assumed in this dependency-free version.

## Deploy On Render

The included `render.yaml` Blueprint creates a public HTTPS Node web service in Render's
Singapore region with a 1 GB persistent disk for saved tasks. The persistent disk requires a
paid Render web service; without persistent storage, tasks can be lost when the service restarts
or redeploys.

Important: this version does not have accounts or password protection. Anyone with the deployed
URL can view and modify the shared task list. Add authentication before using the URL for private
information or sharing it with others.

1. Create a GitHub repository and push this project to it.
2. Sign in to [Render](https://dashboard.render.com/) and select **New > Blueprint**.
3. Connect the GitHub repository that contains this application.
4. Render finds `render.yaml`; review the paid `starter` web service and persistent disk.
5. Select **Apply** and wait for deployment to finish.
6. Open the provided `https://taskloom-....onrender.com` URL on your phone.
7. On Android Chrome, choose **Install app**. On iPhone Safari, choose **Share > Add to Home Screen**.

All clients opening the deployed URL use the saved server task list and receive live updates.

For another Node host with persistent storage, set `DATA_FILE` to the mounted disk location:

```bash
DATA_FILE=/persistent/tasks.json npm start
```

## Validation

```bash
npm run check
```
# TODOLIST
# TODO
