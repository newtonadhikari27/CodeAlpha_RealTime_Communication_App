# ConnectHub - Real-Time Video Conferencing and Collaboration Platform

A complete, production-style real-time communication web application built for the
**CodeAlpha Full Stack Development Internship - Task 4**.

ConnectHub lets authenticated users create meeting rooms, invite participants, and
collaborate through **multi-user video/audio calls (WebRTC)**, **screen sharing**,
**real-time chat**, **file sharing** and a **live collaborative whiteboard** - with a
modern dark UI inspired by Google Meet and Zoom.

---

## Table of contents

1. [Features](#features)
2. [Technology stack](#technology-stack)
3. [Architecture](#architecture)
4. [Project structure](#project-structure)
5. [Quick start (local development)](#quick-start-local-development)
6. [Demo accounts](#demo-accounts)
7. [Testing video calls with two or more browsers](#testing-video-calls-with-two-or-more-browsers)
8. [Redis for Django Channels](#redis-for-django-channels)
9. [STUN / TURN configuration](#stun--turn-configuration)
10. [REST API reference](#rest-api-reference)
11. [WebSocket endpoints and events](#websocket-endpoints-and-events)
12. [Security notes (what is encrypted and what is not)](#security-notes)
13. [Mesh topology - limitations and scalability](#mesh-topology---limitations-and-scalability)
14. [Deployment](#deployment)
15. [Running the automated tests](#running-the-automated-tests)
16. [Manual test checklist](#manual-test-checklist)
17. [Uploading to GitHub](#uploading-to-github)
18. [Troubleshooting](#troubleshooting)

---

## Features

| Area | What is implemented |
| --- | --- |
| Landing page | Hero section, features grid, how-it-works, join-by-code, responsive footer |
| Authentication | Registration, login (username **or** email), logout, JWT (Simple JWT) with refresh, profile management, avatar upload, password change |
| Meetings | Create room (unique `xxx-yyyy-zzz` meeting ID), shareable invitation links, join by ID/link, private meetings, host privileges, leave/end meeting, meeting status & duration |
| Video calls | Real WebRTC `RTCPeerConnection` mesh, enable/disable camera & microphone, dynamic video grid, participant names & count, join/leave handling, ICE restart on failure, connection indicators |
| Screen sharing | `getDisplayMedia`, switch camera/screen track via `replaceTrack`, presenting badge, permission-denied handling |
| Chat | WebSocket messaging with history, timestamps, typing indicators, auto-scroll, disconnect handling |
| Files | Upload (multipart), size/type validation, listing, protected signed download links (5-minute expiry), upload progress, sharing history |
| Whiteboard | Canvas API drawing (mouse + touch), pen/eraser/text tools, colors, brush size, clear, **vector-event synchronization** over WebSocket, persisted state for late joiners, PNG export |
| Participants | Presence list with mic/cam/presenting status, profile pictures/avatars, join/leave toasts, host removal, meeting duration |
| Dashboard | Profile card, create/join meeting, recent meetings, history page, shared files, in-app notifications, account settings |
| Admin | Custom admin for users, meetings (with participants inline), files, chat, whiteboard, invitations, notifications |

---

## Technology stack

**Backend:** Python 3.10+, Django 5, Django REST Framework, Django Channels 4,
Daphne (ASGI), Simple JWT, django-cors-headers, SQLite (dev) / PostgreSQL (prod).

**Real-time:** WebRTC (P2P media, DTLS-SRTP), WebSocket signaling via Django Channels,
Redis channel layer (production) / in-memory layer (dev), STUN/TURN for NAT traversal.

**Frontend:** HTML5, CSS3, vanilla JavaScript (no frameworks), Canvas API, Fetch API,
a hand-rolled design system (dark premium theme, fully responsive).

---

## Architecture

```
 Browser A  <---------------- WebRTC (DTLS-SRTP media) ---------------->  Browser B
     |  \                                                            /  |
     |   \--- ws /signal/   (SDP offers/answers, ICE candidates) ---/   |
     |---- ws /chat/        (messages, typing) -----------------------|
     |---- ws /whiteboard/  (vector stroke events) -------------------|
     |---- ws /participants/ (presence, media state, lifecycle) ------|
     |                                                                 |
     |------------------ REST /api/... (JWT, JSON) -------------------|
                                |
                     Django + Channels (ASGI / Daphne)
                       |            |             |        |
                  REST views   WS consumers   ORM/SQLite   channel layer
                                                          (Redis or in-memory)
```

- **Media never touches the server.** Audio/video flow directly between browsers
  over `RTCPeerConnection` (encrypted with DTLS-SRTP).
- The Django Channels consumers only relay **signaling** (SDP + ICE) between
  authenticated, verified participants of the same room, and carry chat,
  whiteboard and presence events.
- The WebRTC client uses the **perfect negotiation** pattern (polite/impolite by
  peer-id comparison) and the *new joiner initiates offers* to every existing peer.

---

## Project structure

```
CodeAlpha_RealTimeCommunicationApp/
├── backend/
│   ├── manage.py
│   ├── requirements.txt
│   ├── .env.example
│   ├── config/            # settings, urls, asgi (websocket routing), wsgi, middleware
│   ├── accounts/          # custom User model, JWT auth endpoints
│   ├── meetings/          # Meeting + MeetingInvitation models, REST, ws helpers, seed_demo
│   ├── participants/      # MeetingParticipant + presence consumer
│   ├── chat/              # ChatMessage model, REST + chat consumer
│   ├── file_sharing/      # SharedFile model, upload/download with signed tokens
│   ├── whiteboard/        # Whiteboard model, REST + whiteboard consumer
│   ├── notifications/     # in-app notifications
│   └── signaling/         # SignalPeer registry + WebRTC signaling consumer
├── frontend/
│   ├── index.html  login.html  register.html  dashboard.html
│   ├── meeting.html  meeting-history.html  profile.html
│   ├── css/   style.css  meeting.css  dashboard.css  responsive.css
│   ├── js/    main.js auth.js dashboard.js meeting.js webrtc.js signaling.js
│   │          chat.js screen-sharing.js file-sharing.js whiteboard.js participants.js
│   └── assets/ logo.svg
├── README.md
└── .gitignore
```

---

## Quick start (local development)

### 1. Prerequisites

- Python 3.10+ ([python.org](https://www.python.org/downloads/))
- A browser with camera/microphone access (Chrome, Edge or Firefox)
- Redis **is optional for development** (an in-memory channel layer is used when
  `REDIS_URL` is not set)

### 2. Clone / enter the project and create a virtual environment

```bash
cd CodeAlpha_RealTimeCommunicationApp/backend

# macOS / Linux
python3 -m venv venv
source venv/bin/activate

# Windows
python -m venv venv
venv\Scripts\activate
```

### 3. Install dependencies

```bash
pip install -r requirements.txt
```

### 4. Configure environment

```bash
cp .env.example .env        # Windows: copy .env.example .env
```

The defaults work for local development. For production, set a strong
`SECRET_KEY`, `DEBUG=False`, your domains in `ALLOWED_HOSTS` /
`CORS_ALLOWED_ORIGINS` / `CSRF_TRUSTED_ORIGINS`, and optionally `REDIS_URL` and
TURN credentials (see below).

### 5. Apply migrations and create sample data

```bash
python manage.py migrate
python manage.py seed_demo        # sample users + a demo meeting
```

### 6. Run the server

```bash
python manage.py runserver
# or, to serve ASGI/WebSockets explicitly with Daphne:
daphne -b 127.0.0.1 -p 8000 config.asgi:application
```

> `runserver` already serves ASGI/WebSockets because the `daphne` app is installed.
> If you run behind multiple workers/processes, you **must** configure Redis (below).

### 7. Open the app

- Landing page: <http://127.0.0.1:8000/>
- Django admin: <http://127.0.0.1:8000/admin/> (create a superuser first with
  `python manage.py createsuperuser`)
- Use the demo accounts below to log in and start a meeting.

---

## Demo accounts

Created by `python manage.py seed_demo` (password for all: **`Demo@1234`**):

| Username | Email | Role |
| --- | --- | --- |
| `host` | host@connecthub.dev | Host of the demo meeting |
| `alice` | alice@connecthub.dev | Participant |
| `bob` | bob@connecthub.dev | Participant |
| `carol` | carol@connecthub.dev | Participant |

A public demo meeting ("ConnectHub Demo Standup") is created as well; its meeting
ID and join link are printed by the command.

---

## Testing video calls with two or more browsers

WebRTC needs two independent browser contexts. On one machine:

1. Run the server and open <http://127.0.0.1:8000/> in **Chrome** (normal window).
2. Log in as `host`, open the Dashboard, click **Create meeting**, then
   **Enter meeting now** and allow camera/microphone.
3. Copy the invitation link (Invite button) or the meeting ID.
4. Open a **second browser** (Firefox), or a Chrome **Incognito window** (or another
   browser profile - anything with separate storage).
5. Log in as `alice`, paste the link (or the ID into Dashboard > Join), and join.
6. You should now see:
   - both participants in the video grid, with live video in each window;
   - mute/camera toggles mirrored in the participants panel;
   - chat messages and whiteboard strokes syncing instantly between the windows;
   - "joined the meeting" / "left the meeting" toasts.
7. Try screen sharing (Share button) - the other window shows your screen with a
   PRESENTING badge.
8. As the host, remove the guest (People panel > trash icon) - the guest is
   ejected with an explanation. Try Leave and End for everyone as well.

To test across devices on the same LAN, run `daphne -b 0.0.0.0 -p 8000` and open
`http://<your-lan-ip>:8000/...` on a phone/other computer. Camera access requires a
**secure context** (localhost or HTTPS) - plain HTTP from another machine will be
blocked by the browser; see the HTTPS notes in [Deployment](#deployment).

---

## Redis for Django Channels

The in-memory channel layer (default) only works for a **single server process** -
perfect for development and demos. For production (multiple Daphne workers, or
separate signaling servers) install and configure Redis:

### Install Redis

```bash
# Ubuntu / Debian
sudo apt update && sudo apt install redis-server
sudo systemctl enable --now redis-server

# macOS (Homebrew)
brew install redis && brew services start redis

# Windows: use WSL2 (recommended) or Memurai (redis-compatible for Windows)
```

### Point ConnectHub at Redis

```bash
# .env
REDIS_URL=redis://127.0.0.1:6379/0
```

`channels-redis` is already in `requirements.txt`. Restart the server; the settings
module switches the channel layer automatically. Verify with:

```bash
redis-cli ping        # -> PONG
```

---

## STUN / TURN configuration

WebRTC peers need to discover reachable network paths:

- **STUN** (default, pre-configured): public Google STUN servers are used out of
  the box and are enough for most home/office networks.
- **TURN** (required for strict NATs, symmetric firewalls, some mobile carriers):
  relays media when a direct P2P path cannot be found.

### Configure TURN via environment variables

```bash
# .env
TURN_URLS=turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp
TURN_USERNAME=connecthub
TURN_CREDENTIAL=strong-secret
```

The server exposes them to the client through `GET /api/config/ice/` and also
includes them in the signaling `ready` message - no client changes needed.

### Run your own coturn (open source)

```bash
sudo apt install coturn
# /etc/turnserver.conf (minimal dev config):
#   listening-port=3478
#   fingerprint
#   lt-cred-mech
#   user=connecthub:strong-secret
#   realm=example.com
sudo systemctl enable --now coturn
```

Open ports **3478/tcp+udp** and the relay port range (e.g. `49152-65535/udp`) in
your firewall. Free-tier hosted TURN is also available from providers such as
Metered or Xirsys - verify their current limits before relying on them.

### Check that ICE works

In Chrome, open `chrome://webrtc-internals` while in a meeting and look at the
candidate pair states; if connections fail without TURN and succeed with it, your
TURN config works.

---

## REST API reference

All endpoints are JWT-protected (`Authorization: Bearer <access>`) unless noted.
The frontend is served from the same origin, so no CORS setup is needed in dev.

### Authentication

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/api/auth/register/` | Create account -> `{user, access, refresh}` (public) |
| POST | `/api/auth/login/` | Login with username **or** email -> `{user, access, refresh}` (public) |
| POST | `/api/auth/logout/` | Blacklist the given refresh token |
| POST | `/api/auth/refresh/` | Rotate refresh token, get a new access token |
| GET / PATCH | `/api/auth/profile/` | Read / update profile (PATCH supports multipart for the picture) |
| POST | `/api/auth/password/change/` | Change password |

### Meetings

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/api/meetings/create/` | `{title, description, is_private}` -> meeting with invitation token |
| GET | `/api/meetings/` | Meetings I host or joined (`?limit=8`) |
| GET | `/api/meetings/<meeting_id>/` | Meeting detail (private meetings: members only) |
| POST | `/api/meetings/<meeting_id>/join/` | Join; body may include `{invitation_token}` for private rooms |
| POST | `/api/meetings/<meeting_id>/leave/` | Leave the meeting |
| POST | `/api/meetings/<meeting_id>/end/` | End meeting (host only) |
| GET | `/api/meetings/history/` | Meeting history (`?scope=hosted|joined`) |
| GET | `/api/config/ice/` | STUN/TURN servers from env |

### Participants / chat / files / whiteboard / notifications

| Method | Endpoint | Description |
| --- | --- | --- |
| GET | `/api/meetings/<meeting_id>/participants/` | Participant list with statuses |
| DELETE | `/api/meetings/<meeting_id>/participants/<id>/` | Remove participant (host only) |
| GET | `/api/meetings/<meeting_id>/messages/` | Chat history (`?limit=100`) |
| POST | `/api/meetings/<meeting_id>/files/upload/` | Multipart upload (field `file`) |
| GET | `/api/meetings/<meeting_id>/files/` | Files shared in the meeting |
| GET | `/api/files/mine/` | Files across my meetings |
| GET | `/api/files/<id>/download/?t=<token>` | Protected download (short-lived signed URL) |
| GET / PUT | `/api/meetings/<meeting_id>/whiteboard/` | Read / bulk-replace canvas state |
| GET | `/api/notifications/` | In-app notifications (`?unread=1`) |
| POST | `/api/notifications/<id>/read/` | Mark one as read |
| POST | `/api/notifications/read-all/` | Mark all as read |

---

## WebSocket endpoints and events

All endpoints require `?token=<access JWT>` and **meeting membership**
(participant row without removal). Close codes: `4401` bad/expired token,
`4403` not a member / removed, `4404` unknown meeting, `4410` meeting ended.

| Endpoint | Purpose |
| --- | --- |
| `ws/meeting/<meeting_id>/signal/` | WebRTC signaling relay |
| `ws/meeting/<meeting_id>/chat/` | Real-time chat |
| `ws/meeting/<meeting_id>/whiteboard/` | Collaborative whiteboard |
| `ws/meeting/<meeting_id>/participants/` | Presence and meeting events |

### Signaling protocol (`/signal/`)

Client -> server:

```json
{"type": "sdp",  "to": "<peer_id>", "sdp": {"type": "offer", "sdp": "..."}}
{"type": "ice",  "to": "<peer_id>", "candidate": {...}}
{"type": "ping"}
```

Server -> client:

```json
{"kind": "ready", "peer_id": "...", "peers": [{"peer_id": "...", "user_id": 1, "name": "..."}], "ice_servers": [...]}
{"kind": "peer_joined", "peer": {...}}
{"kind": "peer_left", "peer_id": "..."}
{"kind": "sdp", "from": "...", "to": "...", "sdp": {...}}
{"kind": "ice", "from": "...", "to": "...", "candidate": {...}}
```

### Chat (`/chat/`)

Client: `{"type": "message", "message": "text"}` and `{"type": "typing"}`.
Server: `chat_ready` (with recent history), `message` (persisted, broadcast),
`typing` (transient). Messages are limited to 2000 characters and validated.

### Whiteboard (`/whiteboard/`)

Client: `{"type": "stroke", "stroke": {tool, color, size, points, id}}`
(`tool` = `pen | eraser | text`; text strokes carry `x, y, text`),
`{"type": "progress", ...}` (live preview, not persisted) and `{"type": "clear"}`.
Server: `wb_state` (full persisted stroke list on connect), `stroke`, `progress`,
`clear`. Coordinates are normalized to `0..1` so every screen size renders the
same geometry. Strokes are appended to the persistent `Whiteboard.canvas_data`
(capped at 5000) - drawing actions are synchronized as compact vector events,
never as bitmaps.

### Presence (`/participants/`)

Client: `{"type": "media_state", "audio": true, "video": true, "screen": false}`.
Server: `participants_list`, `participant_joined`, `participant_left`,
`participant_update`, plus globally broadcast `meeting_ended`,
`participant_removed`, `file_shared` events.

---

## Security notes

Implemented and verified:

- **Password hashing** with Django's PBKDF2 hasher; password strength validation.
- **JWT authentication** (Simple JWT) with rotating refresh tokens and a
  blacklist on logout/rotation. Access tokens are short-lived (default 60 min).
- **Media transport encryption**: WebRTC uses mandatory **DTLS-SRTP** - all
  audio/video/screen payloads are encrypted between browsers.
- **WebSocket authentication + room-level authorization**: every socket must
  present a valid JWT and belong to a meeting participant; removed users are
  locked out of both REST and sockets.
- **File protections**: extension blocklist, size cap, sanitized filenames,
  downloads only through short-lived (5 min) signed URLs bound to a specific
  user and file - meeting membership is re-verified on every download.
- **Server-side validation** of every WebSocket payload (message length, stroke
  shape, colors, sizes, coordinate ranges, candidate structure).
- Private meetings are unreachable without a valid invitation token.
- Secrets come from environment variables (`.env`, git-ignored).
- CORS/CSRF origins configurable; HTTPS/WSS enforced by configuration in
  production (see [Deployment](#deployment)).

**Honest limitation:** this is *transport* encryption, not end-to-end encryption.
The signaling/chat/file data is TLS-protected only if you deploy with HTTPS, and
the server can technically read chat messages and file contents. Do **not**
describe this application as end-to-end encrypted.

---

## Mesh topology - limitations and scalability

This project uses a **full mesh**: each participant opens one `RTCPeerConnection`
to every other participant, directly in the browser.

- With *N* participants every client encodes and uploads **N-1** streams and
  maintains N-1 connections; total connections grow as N(N-1)/2.
- Practical limit is roughly **4-8 participants** depending on CPU, camera
  resolution and bandwidth (720p consumes ~2-3 Mbps upstream per peer).
- Screen sharing replaces the camera track on each connection, which keeps the
  mesh simple but still multiplies the upload cost.
- To scale beyond a handful of participants you would deploy an **SFU**
  (Selective Forwarding Unit) such as mediasoup, LiveKit or Jitsi Videobridge:
  each client uploads once and the SFU forwards selective streams. The signaling
  layer in this project is deliberately structured so an SFU can be introduced
  without rewriting the meeting/chat/whiteboard layers.
- Other known limitations (documented, by design, for the internship scope):
  no recording, no server-side media processing, no audio-level speaker
  detection, presence is per browser tab, and the in-memory channel layer is
  single-process (use Redis in production).

---

## Deployment

### Production checklist

1. **PostgreSQL**: set `POSTGRES_*` env vars (see `.env.example`) and run
   `python manage.py migrate`. Install `psycopg[binary]` (commented in
   requirements.txt).
2. **Redis**: set `REDIS_URL`.
3. **Secrets**: strong `SECRET_KEY`, `DEBUG=False`, real domains in
   `ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS`.
4. **Media storage**: local disk works on a single host; for multi-host or S3,
   install `django-storages` and configure an S3 bucket for `MEDIA_*`.
5. **HTTPS/WSS** - required for camera access outside localhost:
   - Terminate TLS in **Nginx** and proxy to Daphne:

```nginx
server {
    listen 443 ssl;
    server_name meet.example.com;
    # ssl_certificate ... ssl_certificate_key ...

    client_max_body_size 30m;   # file uploads

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;      # WebSocket upgrade
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 600s;
    }

    location /media/ { alias /srv/connecthub/media/; }   # or serve from S3/CDN
    location /static/ { root /srv/connecthub/staticfiles; }
}
```

6. **Run Daphne under systemd**:

```ini
# /etc/systemd/system/connecthub.service
[Unit]
Description=ConnectHub ASGI server
After=network.target redis.service

[Service]
User=connecthub
WorkingDirectory=/srv/connecthub/backend
Environment= DJANGO_SETTINGS_MODULE=config.settings
ExecStart=/srv/connecthub/backend/venv/bin/daphne -b 127.0.0.1 -p 8000 config.asgi:application
Restart=always

[Install]
WantedBy=multi-user.target
```

7. Collect static files for the admin (`python manage.py collectstatic`); the
   frontend pages are plain static files - serve them from Nginx or keep the
   Django `serve` routes.
8. Set `SECURE_SSL_REDIRECT=True`, `SECURE_HSTS=True`, `SECURE_COOKIES=True`
   once HTTPS works, and configure TURN for cross-network calls.

---

## Running the automated tests

The project ships with 28 automated tests covering the REST API, permissions and
all four WebSocket consumers (signaling relay, chat broadcast, whiteboard
persistence, presence):

```bash
python manage.py test
```

Expected output: `Ran 28 tests ... OK`.

---

## Manual test checklist

Map to the internship task requirements - walk through after `seed_demo`:

1. Register a new account (validation errors + success toast) and log in.
2. Create a meeting room; copy the meeting ID and invitation link.
3. Join the meeting in a second browser/device (link and by ID).
4. Toggle microphone and camera; see states change in the participants panel.
5. Verify two-way video/audio between both windows.
6. Start and stop screen sharing; confirm the PRESENTING badge remotely.
7. Send/receive chat messages, check history and typing indicator.
8. Upload a file, see it appear for the other participant, download it.
9. Draw on the whiteboard; confirm strokes appear live on the other side.
10. Reload one client - the whiteboard state replays from the server.
11. As host, remove the participant; confirm the removed user is ejected and
    cannot rejoin.
12. Leave the meeting; as host, "End for everyone" and confirm all clients exit.
13. Verify private meetings require the invitation link.
14. Kill the network briefly / stop the server: confirm the reconnect indicator
    and automatic re-connection when the server returns.

---

## Uploading to GitHub

```bash
cd CodeAlpha_RealTimeCommunicationApp

git init
git add .
git commit -m "ConnectHub - real-time video conferencing and collaboration platform (CodeAlpha Task 4)"
git branch -M main
git remote add origin https://github.com/<your-username>/CodeAlpha_RealTimeCommunicationApp.git
git push -u origin main
```

`.gitignore` already excludes `venv/`, `db.sqlite3`, `.env`, `media/` uploads and
Python caches. Before pushing for evaluation, consider adding screenshots of the
landing page and an active meeting to this README.

---

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Camera/mic permission denied | Allow the site in browser settings; on Chrome you can also use `chrome://settings/content/camera`. Never served over plain HTTP (except `localhost`). |
| `daphne: command not found` | Activate your virtual environment; `pip install -r requirements.txt`. |
| Port 8000 already in use | `python manage.py runserver 8001` or stop the other process. |
| WebSocket closes with code `4401` | The JWT expired - log in again (the frontend does this automatically via the refresh flow). |
| WebSocket closes with `4403` | You are not a member of that meeting (or were removed). Private meetings need the invitation link. |
| `Connection refused` from Redis | You set `REDIS_URL` but Redis is not running - start it or unset `REDIS_URL` to fall back to the in-memory layer. |
| Video connects locally but not across networks | Configure TURN ([STUN/TURN configuration](#stun--turn-configuration)); check `chrome://webrtc-internals`. |
| Media buttons are disabled | No camera/microphone was found or permission was denied - the meeting falls back to view-only; fix permissions and click Mic/Camera to retry. |
| Files over 25 MB rejected | Raise `FILE_MAX_MB` in `.env` and `client_max_body_size` in Nginx. |
| Admin site has no styles | Run `python manage.py collectstatic` and serve `/static/` (mostly relevant in production). |
| Uploaded pictures/files disappear | `MEDIA_ROOT` is `backend/media` - back it up or switch to S3 in production. |

---

Built as part of the **CodeAlpha Full Stack Development Internship**.
All real-time functionality is real: WebRTC media, Django Channels WebSockets,
Canvas synchronization - no simulations.
