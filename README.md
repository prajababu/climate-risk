# ClimateRisk AI

This is the existing ClimateRisk AI project. The saved Random Forest models,
training data, Flask API, and frontend modules are retained; startup and health
checks do not retrain or replace models.

## Windows startup

The project is configured for its existing Python 3.7.1 virtual environment and
the versions pinned in `backend\requirements.txt`. No package upgrade is
performed by the startup script.

1. Open a Command Prompt in the project folder
   (`C:\Users\PRAJA\OneDrive\Desktop\praja`) or double-click
   `start_project.bat`.
2. The script activates the existing `.venv`, checks Python and dependencies,
   verifies required files, and checks whether port 5000 is already serving
   this API. If the port is occupied by another service, it reports the port
   owner rather than attempting to terminate it.
3. If Flask starts, keep that Command Prompt open. It serves the backend at
   `http://127.0.0.1:5000/`.
4. Open the frontend using VS Code Live Server:
   - Open this project folder in VS Code.
   - Open `frontend\index.html`.
   - Select **Go Live** in the VS Code status bar.

The frontend API helpers use `http://127.0.0.1:5000` when opened through Live
Server or as a local file, and use the same origin when Flask serves the page.

### Exact command-line startup

```bat
cd /d C:\Users\PRAJA\OneDrive\Desktop\praja
start_project.bat
```

### Run the health check

Run this before using the application when diagnosing the environment:

```bat
cd /d C:\Users\PRAJA\OneDrive\Desktop\praja
.\.venv\Scripts\python.exe backend\health_check.py
```

If `.venv` is unavailable but the Python launcher has Python 3.7 installed:

```bat
cd /d C:\Users\PRAJA\OneDrive\Desktop\praja
py -3.7 backend\health_check.py
```

The check validates the Python runtime, pinned dependencies, source syntax,
project files, dataset columns/rows, model metadata, local location JSON and
counts, HTML/navigation targets, JavaScript syntax when Node.js is available,
model loading, frontend Flask routes, authentication flows, and prediction /
Digital Twin API responses. API smoke tests use a local fixed weather fixture;
they do not contact Open-Meteo or retrain the model.

## Accounts and password reset

Create the sole Admin account once through the private setup command. It asks
for an Admin name, email, phone, and password in the terminal; the password is
hidden and confirmed. There is no public Admin signup or default Admin
password:

```powershell
.\.venv\Scripts\python.exe -m flask --app backend\app.py setup-admin
```

Normal users register with a full name, email, phone number, and matching
12–128-character passwords. Email and normalized phone values are unique.
Every new user is **Pending** until the Admin approves them; pending,
rejected, and blocked accounts cannot access the dashboard or protected
ClimateRisk APIs. The Admin Dashboard provides user search, approval,
rejection, blocking, permissions, deletion, system health, login history, and
audit logs. New users receive the existing climate features by default.

User records, server-side session records, audit events, login history, and
one-time password-reset token hashes are stored in `backend\users.db`.
Passwords are stored only as Werkzeug password hashes; API responses never
include password hashes. Mutating API requests require a session CSRF token.
The database and generated local session key are ignored by Git.

On local startup, Flask creates a persistent random key at
`backend\.flask_secret_key`. For deployments, set a private random
`CLIMATERISK_SECRET_KEY` of at least 32 characters and
`CLIMATERISK_COOKIE_SECURE=true` when serving over HTTPS. Set
`CLIMATERISK_ENV=production` to require both settings at startup. Do not
commit or share the key. Set `CLIMATERISK_ALLOWED_ORIGINS` to a comma-separated
list of exact frontend origins if the frontend is hosted on a non-local origin.
Sessions expire after 30 minutes of inactivity.

### Persistent database storage on hosting

The authentication database defaults to `backend/users.db` for local development.
The application also accepts `CLIMATERISK_DATABASE_PATH` so a deployment can
point SQLite at a mounted persistent volume. For example, after attaching a
Render Disk mounted at `/var/data`, the database path can be set to
`/var/data/users.db`.

**Do not change this path on a live service until the existing database has
been backed up and copied to the new location.** A new empty SQLite file would
make existing accounts appear missing. A mount path by itself does not migrate
existing records.

Render Free web services do not provide persistent disks. On a Free service,
a local SQLite file is not guaranteed to survive restarts, replacements, or
deploys. Do not describe account data as permanently stored until a persistent
disk is attached or the authentication/session storage has been migrated to an
external persistent database. The external-database migration requires
separate schema, transaction, concurrency, and authentication tests.

Password reset uses a single-use link that expires after 60 minutes. No OTP or
email verification is configured by default, so the reset endpoint clearly
reports that SMTP is unavailable until a real mail provider is configured.
Before starting Flask, configure these environment variables with values from
your provider (never commit credentials):

```powershell
$env:CLIMATERISK_SMTP_HOST = "smtp.example.com"
$env:CLIMATERISK_SMTP_PORT = "587"
$env:CLIMATERISK_SMTP_USER = "your-smtp-user"
$env:CLIMATERISK_SMTP_PASSWORD = "your-provider-app-password"
$env:CLIMATERISK_SMTP_FROM = "ClimateRisk AI <no-reply@example.com>"
$env:CLIMATERISK_PUBLIC_BASE_URL = "https://your-climate-risk-host.example"
$env:CLIMATERISK_COOKIE_SECURE = "true"
```

Port 465 uses SMTP-over-TLS; other configured SMTP ports use STARTTLS. Use a
provider-issued application password or equivalent credential, and configure
the public base URL to the HTTPS address users can access. Without these settings, account creation and sign-in still work, but
self-service and Admin-initiated password-reset emails are unavailable.

The authentication API includes `GET /api/auth/csrf`,
`POST /api/auth/signup`, `POST /api/auth/login`,
`GET/PUT /api/auth/profile`, `POST /api/auth/logout`,
`POST /api/auth/forgot-password`, and `POST /api/auth/reset-password`.
Admin-only endpoints are under `/api/admin/`. The climate prediction,
geocoding, and Digital Twin APIs require an approved, enabled account and are
checked on the backend; the health-readiness endpoint remains public.

## Stop the project

In the Command Prompt running Flask, press **Ctrl+C**. Close the VS Code Live
Server tab or select **Port: ...** in the status bar to stop Live Server.
If `start_project.bat` reports that the backend is already running, stop it
from the terminal that originally launched it.

## Missing files and degraded startup

- The launcher reports missing model or metadata files and still starts Flask
  when its code and dependencies are available. The API then returns a clear
  HTTP 503 error; no prediction is fabricated.
- A missing training CSV prevents retraining but does not prevent use of an
  intact saved model for inference.
- Restore a missing or damaged file from a known-good project backup. The
  launcher and health check never run `train_model.py` automatically.
- Python dependencies are checked without modifying the environment. If the
  check reports a missing dependency, inspect the environment first; the
  existing pinned install command is:

  ```bat
  .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
  ```

  Do not use an unpinned upgrade command for this Python 3.7.1 project.

## Troubleshooting

### Port 5000 is already in use

If the launcher identifies a responding ClimateRisk API, reuse it and open the
frontend with Live Server. Otherwise inspect the listener:

```bat
netstat -ano -p tcp | findstr :5000
```

Stop an application only from its own terminal or after confirming its
identity. Then run `start_project.bat` again. The frontend currently targets
port 5000, so changing only the Flask port will prevent API requests from
reaching this backend.

### API unavailable from the frontend

Check that Flask is still running and visit
`http://127.0.0.1:5000/api/health`. A healthy installation responds with
`"status": "ready"` and `"model_available": true`. If Live Server is open on a
different device, `127.0.0.1` refers to that device; use the project locally
with the backend on the same Windows computer.

### Model or forecast errors

The health endpoint and the AI Risk Prediction/Digital Twin pages display
missing-model or API errors. Restore missing model files from backup. Forecast
requests require internet access to Open-Meteo; map boundaries and city lookup
also use their configured external sources. No fallback prediction is shown
when those requests fail.

### Frontend location or map data unavailable

Run the health check and confirm that
`frontend\data\india_urban_local_bodies.json` exists and passes its metadata
count check. Map tiles, boundaries, and the default geocoder require internet
access.
