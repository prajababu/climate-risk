import click
import hmac
import json
import math
import os
import pickle
import secrets
import smtplib
import threading
import time
import zipfile
import zlib
from datetime import datetime, timedelta
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

import joblib
import numpy as np
from flask import Flask, g, jsonify, request, send_from_directory, session
from werkzeug.exceptions import HTTPException

if __package__:
    from .auth import (
        AVAILABLE_PERMISSIONS,
        ResetEmailNotConfigured,
        SQLiteSessionInterface,
        authenticate_user,
        create_admin_user,
        create_password_reset_token,
        recover_admin_account,
        discard_password_reset_token,
        get_connection,
        init_auth_db,
        log_system_event,
        normalize_email,
        record_login,
        register_user,
        reset_email_configuration,
        reset_password,
        revoke_user_sessions,
        send_password_reset_email,
        update_user_profile,
        write_audit_log,
    )
else:
    from auth import (
        AVAILABLE_PERMISSIONS,
        ResetEmailNotConfigured,
        SQLiteSessionInterface,
        authenticate_user,
        create_admin_user,
        create_password_reset_token,
        recover_admin_account,
        discard_password_reset_token,
        get_connection,
        init_auth_db,
        log_system_event,
        normalize_email,
        record_login,
        register_user,
        reset_email_configuration,
        reset_password,
        revoke_user_sessions,
        send_password_reset_email,
        update_user_profile,
        write_audit_log,
    )
    # =====================================
# FLASK APPLICATION INITIALIZATION
# =====================================

def get_session_secret():
    """Return a stable session secret; require a configured secret in production."""
    environment = os.environ.get("CLIMATERISK_ENV", "").strip().lower()
    configured_secret = (
        os.environ.get("CLIMATERISK_SECRET_KEY", "").strip()
        or os.environ.get("FLASK_SECRET_KEY", "").strip()
    )

    if environment == "production":
        if len(configured_secret) < 32:
            raise RuntimeError(
                "Set CLIMATERISK_SECRET_KEY to a private random value of at least "
                "32 characters before starting in production."
            )
        return configured_secret

    if configured_secret:
        return configured_secret

    secret_path = Path(__file__).resolve().parent / ".flask_secret_key"
    try:
        existing_secret = secret_path.read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        existing_secret = ""

    if len(existing_secret) >= 32:
        return existing_secret

    generated_secret = secrets.token_urlsafe(48)
    secret_path.write_text(generated_secret, encoding="utf-8")
    try:
        secret_path.chmod(0o600)
    except OSError:
        # File permissions may not be supported by every local filesystem.
        pass
    return generated_secret


app = Flask(__name__)

production_mode = (
    os.environ.get("CLIMATERISK_ENV", "").strip().lower() == "production"
)
cookie_secure = (
    os.environ.get("CLIMATERISK_COOKIE_SECURE", "").strip().lower()
    in ("1", "true", "yes")
)
if production_mode and not cookie_secure:
    raise RuntimeError(
        "Set CLIMATERISK_COOKIE_SECURE=true when CLIMATERISK_ENV=production."
    )

app.config.update(
    SECRET_KEY=get_session_secret(),
    SESSION_COOKIE_SECURE=cookie_secure,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_PATH="/",
    PERMANENT_SESSION_LIFETIME=timedelta(seconds=30 * 60),
)

# Use the SQLite-backed server-side session store required by session.regenerate().
app.session_interface = SQLiteSessionInterface()

# Initialize authentication database tables
init_auth_db()

# One-time Admin account recovery. Remove the bootstrap environment variables
# from the hosting dashboard immediately after successful recovery.
bootstrap_email = os.environ.get(
    "CLIMATERISK_BOOTSTRAP_ADMIN_EMAIL", ""
).strip()
bootstrap_token = os.environ.get(
    "CLIMATERISK_BOOTSTRAP_ADMIN_TOKEN", ""
).strip()

if bootstrap_email and len(bootstrap_token) >= 32:
    bootstrap_name = os.environ.get(
        "CLIMATERISK_BOOTSTRAP_ADMIN_NAME", ""
    ).strip()
    bootstrap_phone = os.environ.get(
        "CLIMATERISK_BOOTSTRAP_ADMIN_PHONE", ""
    ).strip()
    bootstrap_password = os.environ.get(
        "CLIMATERISK_BOOTSTRAP_ADMIN_PASSWORD", ""
    )
    if bootstrap_name and bootstrap_phone and bootstrap_password:
        recovered, recovery_message = recover_admin_account(
            bootstrap_email,
            bootstrap_name,
            bootstrap_phone,
            bootstrap_password,
        )
        if recovered:
            app.logger.warning("BOOTSTRAP: %s", recovery_message)
        else:
            app.logger.error("BOOTSTRAP: %s", recovery_message)
    else:
        app.logger.error("BOOTSTRAP: Admin recovery details are incomplete.")
else:
    app.logger.info("BOOTSTRAP: Admin recovery is not enabled.")

ROOT = Path(__file__).resolve().parent
FRONTEND_DIR = ROOT.parent / "frontend"
MODEL_PATH = ROOT / "models" / "climate_risk_models.joblib"
METADATA_PATH = ROOT / "models" / "model_metadata.json"
FORECAST_URL = "https://api.open-meteo.com/v1/forecast"

# OpenStreetMap geocoding configuration
NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"

GEOCODING_CACHE_SECONDS = 86400
GEOCODING_MIN_INTERVAL_SECONDS = 1.0

geocoding_cache = {}
geocoding_lock = threading.Lock()
last_geocoding_request_at = 0.0

models = None
model_metadata = None
model_load_error = None

# Model feature schema and hazard definitions shared with the saved model bundle.
FEATURES = [
    "temperature_2m_max_c",
    "relative_humidity_2m_mean_pct",
    "precipitation_sum_mm",
    "wind_speed_10m_max_kmh",
    "elevation_m",
]

FEATURE_UNITS = {
    "temperature_2m_max_c": "°C",
    "relative_humidity_2m_mean_pct": "%",
    "precipitation_sum_mm": "mm",
    "wind_speed_10m_max_kmh": "km/h",
    "elevation_m": "m",
}

FEATURE_LABELS = {
    "temperature_2m_max_c": "Maximum temperature",
    "relative_humidity_2m_mean_pct": "Relative humidity",
    "precipitation_sum_mm": "Rainfall",
    "wind_speed_10m_max_kmh": "Wind speed",
    "elevation_m": "Elevation",
}

HAZARDS = {
    "flood": {
        "name": "Flood",
        "color": "#22D3EE",
    },
    "heatwave": {
        "name": "Heatwave",
        "color": "#F59E0B",
    },
    "cyclone": {
        "name": "Cyclone",
        "color": "#818CF8",
    },
}

# Forecast cache and request coordination.
FORECAST_CACHE_SECONDS = 30 * 60
FORECAST_FAILURE_COOLDOWN_SECONDS = 5 * 60
forecast_cache = {}
forecast_failure_cache = {}
forecast_cache_lock = threading.Lock()
forecast_request_locks = {}


def load_model():
    global models, model_metadata, model_load_error
    if models is not None:
        return True
    if not MODEL_PATH.is_file():
        model_load_error = (
            "Saved climate model file is missing: {}. Restore the model "
            "from a known-good backup; models are not retrained automatically."
        ).format(MODEL_PATH)
        return False
    if not METADATA_PATH.is_file():
        model_load_error = (
            "Saved climate model metadata file is missing: {}. Restore the "
            "metadata from a known-good backup; models are not retrained "
            "automatically."
        ).format(METADATA_PATH)
        return False

    try:
        loaded_models = joblib.load(MODEL_PATH)
        loaded_metadata = json.loads(
            METADATA_PATH.read_text(encoding="utf-8")
        )
        if not isinstance(loaded_models, dict):
            raise TypeError("The saved model bundle is not a dictionary.")
        if not isinstance(loaded_metadata, dict):
            raise TypeError("The saved model metadata is not a JSON object.")
        if not isinstance(loaded_metadata.get("evaluation"), dict):
            raise TypeError("Saved model metadata is missing evaluation results.")
        if not isinstance(loaded_metadata.get("targets"), dict):
            raise TypeError("Saved model metadata is missing target definitions.")
        if any(
            not isinstance(loaded_metadata["evaluation"].get(hazard), dict) or
            not isinstance(
                loaded_metadata["evaluation"][hazard].get("validated"),
                bool,
            ) or
            not isinstance(loaded_metadata["targets"].get(hazard), str)
            for hazard in HAZARDS
        ):
            raise TypeError(
                "Saved model metadata is missing a hazard evaluation or target."
            )
        if loaded_metadata.get("feature_columns") != FEATURES:
            raise RuntimeError(
                "Saved model metadata feature order does not match the API."
            )
        if set(loaded_models) != set(HAZARDS) or any(
            getattr(model, "n_features_in_", None) != len(FEATURES)
            for model in loaded_models.values()
        ):
            raise RuntimeError(
                "A saved model does not accept the expected feature count."
            )
    except (
        AttributeError,
        EOFError,
        ImportError,
        IndexError,
        KeyError,
        OSError,
        pickle.UnpicklingError,
        RuntimeError,
        TypeError,
        UnicodeError,
        ValueError,
        zipfile.BadZipFile,
        zlib.error,
    ) as error:
        model_load_error = (
            "Saved climate model files could not be loaded: {}. Restore "
            "known-good model and metadata files from a backup; models are "
            "not retrained automatically."
        ).format(error)
        app.logger.exception("Saved climate model could not be loaded")
        return False

    models = loaded_models
    model_metadata = loaded_metadata
    model_load_error = None
    return True


def is_allowed_auth_origin(origin):
    if not origin:
        return False
    configured_origins = {
        item.strip()
        for item in os.environ.get("CLIMATERISK_ALLOWED_ORIGINS", "").split(",")
        if item.strip()
    }
    if origin in configured_origins:
        return True

    try:
        parsed = urlsplit(origin)
    except ValueError:
        return False
    return (
        parsed.scheme in ("http", "https") and
        parsed.hostname in ("localhost", "127.0.0.1", "::1") and
        parsed.username is None and
        parsed.password is None and
        parsed.path in ("", "/") and
        not parsed.query and
        not parsed.fragment
    )


PUBLIC_AUTH_PATHS = {
    "/api/auth/csrf",
    "/api/auth/signup",
    "/api/auth/login",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
}
API_PERMISSION_PATHS = {
    "/api/geocode": "climate-map",
    "/api/digital-twin/simulate": "digital-twin",
}
CLIMATE_RISK_API_PERMISSIONS = {
    "risk-prediction",
    "climate-map",
    "vulnerability",
    "alerts",
    "preparedness",
}


@app.before_request
def enforce_api_access():
    if request.method not in ("GET", "HEAD", "OPTIONS", "TRACE"):
        # Login starts a new authenticated session, so it must not depend on
        # a pre-login session CSRF token that may be stale in the browser.
        # Keep login CSRF protection by accepting only same-host or explicitly
        # configured application origins.
        if request.path == "/api/auth/login":
            origin = request.headers.get("Origin", "")
            if origin:
                try:
                    origin_host = urlsplit(origin).hostname
                    request_host = urlsplit(request.host_url).hostname
                except ValueError:
                    origin_host = None
                    request_host = None
                if (
                    not origin_host or
                    (
                        origin_host != request_host and
                        not is_allowed_auth_origin(origin)
                    )
                ):
                    return jsonify({
                        "success": False,
                        "message": "Login request origin is not allowed.",
                        "error": "Invalid login origin.",
                    }), 403
        else:
            expected_token = session.get("_csrf_token")
            supplied_token = request.headers.get("X-CSRF-Token", "")
            if (
                not isinstance(expected_token, str) or
                not supplied_token or
                not hmac.compare_digest(expected_token, supplied_token)
            ):
                return jsonify({
                    "success": False,
                    "message": "Your security token is missing or expired. Refresh and try again.",
                    "error": "CSRF token missing or invalid.",
                }), 403

    if request.method == "OPTIONS":
        return None
    if not request.path.startswith("/api/"):
        return None
    if request.path == "/api/health" or request.path in PUBLIC_AUTH_PATHS:
        return None

    user_id = session.get("user_id")
    if not isinstance(user_id, int):
        return jsonify({
            "success": False,
            "message": "Please sign in to access ClimateRisk AI.",
            "error": "Authentication required.",
        }), 401

    with get_connection() as conn:
        user = conn.execute("""
            SELECT id, full_name, email, phone, created_at, role, status,
                   access_enabled, permissions
            FROM users WHERE id = ?
        """, (user_id,)).fetchone()
    if not user:
        session.clear()
        return jsonify({
            "success": False,
            "message": "Your account could not be found. Please sign in again.",
            "error": "Account not found.",
        }), 401

    g.current_user = dict(user)
    if user["status"] == "pending":
        session.clear()
        return jsonify({
            "success": False,
            "message": "Your account is waiting for Admin approval.",
            "error": "Account approval is pending.",
        }), 403
    if user["status"] != "approved":
        session.clear()
        return jsonify({
            "success": False,
            "message": "Your account does not currently have access.",
            "error": "Account access denied.",
        }), 403
    if not user["access_enabled"]:
        session.clear()
        return jsonify({
            "success": False,
            "message": "Your account access has been disabled by an Admin.",
            "error": "Account access disabled.",
        }), 403

    if request.path.startswith("/api/admin/"):
        if user["role"] != "admin":
            return jsonify({
                "success": False,
                "message": "Admin privileges are required for this action.",
                "error": "Admin access required.",
            }), 403
        return None

    if user["role"] == "admin":
        return None

    permission = API_PERMISSION_PATHS.get(request.path)
    if request.path == "/api/climate-risk":
        permission = request.headers.get(
            "X-ClimateRisk-Feature", "risk-prediction"
        )
        if permission not in CLIMATE_RISK_API_PERMISSIONS:
            return jsonify({
                "success": False,
                "message": "The requested feature is not available.",
                "error": "Invalid feature permission.",
            }), 400
    if permission:
        try:
            permissions = json.loads(user["permissions"])
        except ValueError:
            permissions = []
        if permission not in permissions:
            return jsonify({
                "success": False,
                "message": "Your account does not have permission to use this feature.",
                "error": "Feature permission denied.",
            }), 403
    return None


@app.route("/api/auth/csrf", methods=["GET"])
def csrf_token():
    token = session.get("_csrf_token")
    if not isinstance(token, str):
        token = secrets.token_urlsafe(32)
        session["_csrf_token"] = token
    response = jsonify({"success": True, "csrf_token": token})
    response.headers["Cache-Control"] = "no-store"
    return response


@app.route("/api/auth/signup", methods=["POST"])
def signup():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"success": False, "message": "A JSON request body is required."}), 400

    success, message = register_user(
        data.get("full_name"),
        data.get("email"),
        data.get("phone"),
        data.get("password"),
        data.get("confirm_password"),
    )
    if not success:
        status = 409 if "already registered" in message.lower() else 400
        return jsonify({"success": False, "message": message}), status
    with get_connection() as conn:
        user = conn.execute(
            "SELECT id FROM users WHERE email = ? COLLATE NOCASE",
            (normalize_email(data.get("email")),),
        ).fetchone()
    if user:
        write_audit_log(None, "user_registered", user["id"])
    return jsonify({"success": True, "message": message}), 201


@app.route("/api/auth/login", methods=["POST"])
def login():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"success": False, "message": "A JSON request body is required."}), 400

    identifier = data.get("identifier")
    password = data.get("password")
    if not isinstance(identifier, str) or not isinstance(password, str):
        return jsonify({"success": False, "message": "Invalid login details."}), 400
    if not identifier.strip() or not password:
        return jsonify({"success": False, "message": "Enter login details."}), 400

    user = authenticate_user(identifier, password)
    if not user:
        record_login(identifier, None, "invalid_credentials")
        return jsonify({
            "success": False,
            "message": "Invalid email/phone number or password.",
        }), 401
    if user["status"] == "pending":
        record_login(identifier, user["id"], "pending_approval")
        return jsonify({
            "success": False,
            "message": "Your account is waiting for Admin approval.",
            "status": "pending",
        }), 403
    if user["status"] != "approved":
        record_login(identifier, user["id"], "rejected")
        return jsonify({
            "success": False,
            "message": "Your account does not currently have access.",
            "status": user["status"],
        }), 403
    if not user["access_enabled"]:
        record_login(identifier, user["id"], "blocked")
        return jsonify({
            "success": False,
            "message": "Your account access has been disabled by an Admin.",
            "status": "blocked",
        }), 403

    csrf_token_value = secrets.token_urlsafe(32)
    session.clear()
    session.regenerate()
    session.permanent = True
    session["user_id"] = user["id"]
    session["_csrf_token"] = csrf_token_value
    record_login(identifier, user["id"], "success")
    write_audit_log(user["id"], "login")
    return jsonify({
        "success": True,
        "user": user,
        "csrf_token": csrf_token_value,
    })


@app.route("/api/auth/profile", methods=["GET", "PUT"])
def profile():
    user = g.current_user
    user_id = user["id"]
    if request.method == "PUT":
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({
                "success": False,
                "message": "A JSON request body is required.",
            }), 400
        allowed_fields = {
            "full_name", "email", "phone", "current_password",
            "password", "confirm_password",
        }
        if set(data) - allowed_fields:
            return jsonify({
                "success": False,
                "message": "The profile contains unsupported fields.",
            }), 400
        success, message = update_user_profile(
            user_id,
            data,
            data.get("current_password"),
        )
        if not success:
            return jsonify({"success": False, "message": message}), 400
        if data.get("password") is not None:
            revoke_user_sessions(user_id, session.sid)
        write_audit_log(user_id, "profile_updated")
        with get_connection() as conn:
            user = conn.execute(
                "SELECT full_name, email, phone, created_at, role, status, "
                "access_enabled, permissions FROM users WHERE id = ?",
                (user_id,),
            ).fetchone()
        return jsonify({
            "success": True,
            "message": message,
            "user": dict(user),
        })

    profile_user = {
        key: user[key]
        for key in ("full_name", "email", "phone", "created_at", "role", "status")
    }
    profile_user["access_enabled"] = bool(user["access_enabled"])
    try:
        profile_user["permissions"] = json.loads(user["permissions"])
    except ValueError:
        profile_user["permissions"] = []
    return jsonify({"success": True, "user": profile_user})


@app.route("/api/auth/logout", methods=["POST"])
def logout():
    user_id = session.get("user_id")
    if isinstance(user_id, int):
        write_audit_log(user_id, "logout")
    session.clear()
    return jsonify({"success": True, "message": "Signed out successfully."})


@app.route("/api/auth/forgot-password", methods=["POST"])
def forgot_password():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get("email"), str):
        return jsonify({
            "success": False,
            "message": "Enter a valid email address.",
        }), 400
    email_address = normalize_email(data["email"])
    if not email_address:
        return jsonify({
            "success": False,
            "message": "Enter a valid email address.",
        }), 400

    try:
        reset_email_configuration()
    except ResetEmailNotConfigured as error:
        return jsonify({
            "success": False,
            "message": str(error),
        }), 503

    token_record = create_password_reset_token(email_address)
    if token_record:
        email, token = token_record
        base_url = os.environ.get(
            "CLIMATERISK_PUBLIC_BASE_URL", "http://127.0.0.1:5000"
        ).strip().rstrip("/")
        try:
            parsed_base_url = urlsplit(base_url)
            host = parsed_base_url.hostname
            parsed_base_url.port
            local_http_host = host in ("localhost", "127.0.0.1", "::1")
            valid_base_url = bool(
                parsed_base_url.netloc and
                parsed_base_url.username is None and
                parsed_base_url.password is None and
                not parsed_base_url.query and
                not parsed_base_url.fragment and
                (
                    parsed_base_url.scheme == "https" or
                    (
                        parsed_base_url.scheme == "http" and
                        local_http_host
                    )
                )
            )
        except ValueError:
            valid_base_url = False
        if not valid_base_url:
            discard_password_reset_token(token)
            return jsonify({
                "success": False,
                "message": (
                    "CLIMATERISK_PUBLIC_BASE_URL must use HTTPS, or HTTP "
                    "on localhost for development."
                ),
            }), 500
        reset_url = "{}#{}".format(
            base_url,
            urlencode({"reset_token": token}),
        )
        try:
            send_password_reset_email(email, reset_url)
        except (OSError, smtplib.SMTPException, ValueError) as error:
            discard_password_reset_token(token)
            app.logger.exception("Password reset email could not be sent")
            return jsonify({
                "success": False,
                "message": "The password reset email could not be sent. Check the email service configuration.",
            }), 503

    return jsonify({
        "success": True,
        "message": "If that account exists, password reset instructions will be sent.",
    }), 202


@app.route("/api/auth/reset-password", methods=["POST"])
def complete_password_reset():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"success": False, "message": "A JSON request body is required."}), 400
    success, message = reset_password(
        data.get("token"),
        data.get("password"),
        data.get("confirm_password"),
    )
    if success:
        session.clear()
    return jsonify({"success": success, "message": message}), (200 if success else 400)


@app.cli.command("setup-admin")
def setup_admin_command():
    """Create the platform's one authorized administrator interactively."""
    with get_connection() as conn:
        existing_admin = conn.execute(
            "SELECT 1 FROM users WHERE role = 'admin' LIMIT 1"
        ).fetchone()
    if existing_admin:
        raise click.ClickException(
            "An Admin account has already been configured."
        )

    details = {
        "full_name": click.prompt("Admin full name"),
        "email": click.prompt("Admin email"),
        "phone": click.prompt("Admin phone number"),
    }
    password = click.prompt(
        "Admin password",
        hide_input=True,
        confirmation_prompt=True,
    )
    success, message = create_admin_user(
        details["full_name"],
        details["email"],
        details["phone"],
        password,
        password,
    )
    if not success:
        raise click.ClickException(message)
    click.echo(message)


def _admin_user_for_action(user_id):
    with get_connection() as conn:
        user = conn.execute(
            "SELECT id, role, status, access_enabled FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
    if not user or user["role"] != "user":
        return None
    return user


@app.route("/api/admin/summary", methods=["GET"])
def admin_summary():
    with get_connection() as conn:
        counts = conn.execute("""
            SELECT COUNT(*) AS total,
                   SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
                   SUM(CASE WHEN status = 'approved' AND access_enabled = 1
                       THEN 1 ELSE 0 END) AS approved,
                   SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
                   SUM(CASE WHEN access_enabled = 0 THEN 1 ELSE 0 END) AS blocked,
                   SUM(CASE WHEN status = 'rejected' OR access_enabled = 0
                       THEN 1 ELSE 0 END) AS restricted
            FROM users WHERE role = 'user'
        """).fetchone()
    model_ready = load_model()
    return jsonify({
        "success": True,
        "users": {
            key: int(counts[key] or 0)
            for key in (
                "total", "pending", "approved", "rejected", "blocked",
                "restricted",
            )
        },
        "system": {
            "backend": "online",
            "api": "online",
            "model": "ready" if model_ready else "unavailable",
            "model_error": None if model_ready else model_load_error,
        },
    })


@app.route("/api/admin/users", methods=["GET"])
def admin_users():
    search = request.args.get("q", "").strip()
    status_filter = request.args.get("status", "").strip().lower()
    if len(search) > 120:
        return jsonify({
            "success": False,
            "message": "Search text must be 120 characters or fewer.",
        }), 400
    valid_statuses = {"pending", "approved", "rejected", "blocked"}
    if status_filter and status_filter not in valid_statuses:
        return jsonify({
            "success": False,
            "message": "Choose a valid user status filter.",
        }), 400

    conditions = ["role = 'user'"]
    parameters = []
    if status_filter == "blocked":
        conditions.append("access_enabled = 0")
    elif status_filter:
        conditions.append("status = ?")
        parameters.append(status_filter)
    if search:
        escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = "%{}%".format(escaped)
        conditions.append(
            "(full_name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' "
            "OR phone LIKE ? ESCAPE '\\')"
        )
        parameters.extend((pattern, pattern, pattern))

    with get_connection() as conn:
        rows = conn.execute("""
            SELECT id, full_name, email, phone, created_at, status,
                   access_enabled, permissions
            FROM users
            WHERE {}
            ORDER BY created_at DESC, id DESC
            LIMIT 500
        """.format(" AND ".join(conditions)), parameters).fetchall()
    users = []
    for row in rows:
        user = dict(row)
        user["access_enabled"] = bool(user["access_enabled"])
        try:
            user["permissions"] = json.loads(user["permissions"])
        except ValueError:
            user["permissions"] = []
        users.append(user)
    return jsonify({"success": True, "users": users})


@app.route("/api/admin/users/<int:user_id>/approve", methods=["POST"])
def approve_user(user_id):
    user = _admin_user_for_action(user_id)
    if not user:
        return jsonify({"success": False, "message": "User not found."}), 404
    with get_connection() as conn:
        conn.execute(
            "UPDATE users SET status = 'approved', access_enabled = 1 "
            "WHERE id = ? AND role = 'user'",
            (user_id,),
        )
    revoke_user_sessions(user_id)
    write_audit_log(g.current_user["id"], "user_approved", user_id)
    return jsonify({"success": True, "message": "User approved."})


@app.route("/api/admin/users/<int:user_id>/reject", methods=["POST"])
def reject_user(user_id):
    user = _admin_user_for_action(user_id)
    if not user:
        return jsonify({"success": False, "message": "User not found."}), 404
    with get_connection() as conn:
        conn.execute(
            "UPDATE users SET status = 'rejected' "
            "WHERE id = ? AND role = 'user'",
            (user_id,),
        )
    revoke_user_sessions(user_id)
    write_audit_log(g.current_user["id"], "user_rejected", user_id)
    return jsonify({"success": True, "message": "User rejected."})


@app.route("/api/admin/users/<int:user_id>/block", methods=["POST"])
def block_user(user_id):
    user = _admin_user_for_action(user_id)
    if not user:
        return jsonify({"success": False, "message": "User not found."}), 404
    with get_connection() as conn:
        conn.execute(
            "UPDATE users SET access_enabled = 0 "
            "WHERE id = ? AND role = 'user'",
            (user_id,),
        )
    revoke_user_sessions(user_id)
    write_audit_log(g.current_user["id"], "user_blocked", user_id)
    return jsonify({"success": True, "message": "User access blocked."})


@app.route("/api/admin/users/<int:user_id>/unblock", methods=["POST"])
def unblock_user(user_id):
    user = _admin_user_for_action(user_id)
    if not user:
        return jsonify({"success": False, "message": "User not found."}), 404
    with get_connection() as conn:
        conn.execute(
            "UPDATE users SET access_enabled = 1 "
            "WHERE id = ? AND role = 'user'",
            (user_id,),
        )
    write_audit_log(g.current_user["id"], "user_unblocked", user_id)
    return jsonify({
        "success": True,
        "message": "User access enabled. Account approval is still required.",
    })


@app.route("/api/admin/users/<int:user_id>/permissions", methods=["PUT"])
def update_user_permissions(user_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get("permissions"), list):
        return jsonify({
            "success": False,
            "message": "A permissions list is required.",
        }), 400
    requested = data["permissions"]
    if (
        any(not isinstance(item, str) for item in requested) or
        len(set(requested)) != len(requested) or
        not set(requested).issubset(set(AVAILABLE_PERMISSIONS))
    ):
        return jsonify({
            "success": False,
            "message": "The permissions list contains unsupported values.",
        }), 400

    user = _admin_user_for_action(user_id)
    if not user:
        return jsonify({"success": False, "message": "User not found."}), 404
    normalized_permissions = [
        permission
        for permission in AVAILABLE_PERMISSIONS
        if permission in requested
    ]
    with get_connection() as conn:
        conn.execute(
            "UPDATE users SET permissions = ? "
            "WHERE id = ? AND role = 'user'",
            (json.dumps(normalized_permissions), user_id),
        )
    write_audit_log(
        g.current_user["id"],
        "user_permissions_updated",
        user_id,
        {"permissions": normalized_permissions},
    )
    return jsonify({
        "success": True,
        "permissions": normalized_permissions,
        "message": "User permissions updated.",
    })


@app.route("/api/admin/users/<int:user_id>", methods=["DELETE"])
def delete_user(user_id):
    user = _admin_user_for_action(user_id)
    if not user:
        return jsonify({"success": False, "message": "User not found."}), 404
    write_audit_log(g.current_user["id"], "user_deleted", user_id)
    with get_connection() as conn:
        conn.execute(
            "DELETE FROM users WHERE id = ? AND role = 'user'",
            (user_id,),
        )
    return jsonify({"success": True, "message": "User deleted."})


@app.route(
    "/api/admin/users/<int:user_id>/password-reset",
    methods=["POST"],
)
def admin_password_reset(user_id):
    user = _admin_user_for_action(user_id)
    if not user:
        return jsonify({"success": False, "message": "User not found."}), 404
    with get_connection() as conn:
        account = conn.execute(
            "SELECT email FROM users WHERE id = ? AND role = 'user'",
            (user_id,),
        ).fetchone()
    if not account:
        return jsonify({"success": False, "message": "User not found."}), 404

    try:
        reset_email_configuration()
    except ResetEmailNotConfigured as error:
        return jsonify({"success": False, "message": str(error)}), 503

    token_record = create_password_reset_token(account["email"])
    if not token_record:
        return jsonify({
            "success": False,
            "message": "A password reset was recently requested or is unavailable.",
        }), 429
    email, token = token_record
    base_url = os.environ.get(
        "CLIMATERISK_PUBLIC_BASE_URL", "http://127.0.0.1:5000"
    ).strip().rstrip("/")
    try:
        parsed_base_url = urlsplit(base_url)
        host = parsed_base_url.hostname
        parsed_base_url.port
        valid_base_url = bool(
            parsed_base_url.netloc and
            parsed_base_url.username is None and
            parsed_base_url.password is None and
            not parsed_base_url.query and
            not parsed_base_url.fragment and
            (
                parsed_base_url.scheme == "https" or
                (
                    parsed_base_url.scheme == "http" and
                    host in ("localhost", "127.0.0.1", "::1")
                )
            )
        )
    except ValueError:
        valid_base_url = False
    if not valid_base_url:
        discard_password_reset_token(token)
        return jsonify({
            "success": False,
            "message": (
                "CLIMATERISK_PUBLIC_BASE_URL must use HTTPS, or HTTP "
                "on localhost for development."
            ),
        }), 500
    reset_url = "{}#{}".format(
        base_url,
        urlencode({"reset_token": token}),
    )
    try:
        send_password_reset_email(email, reset_url)
    except (OSError, smtplib.SMTPException, ValueError):
        discard_password_reset_token(token)
        app.logger.exception("Admin password reset email could not be sent")
        return jsonify({
            "success": False,
            "message": "The password reset email could not be sent. Check the email service configuration.",
        }), 503
    write_audit_log(g.current_user["id"], "user_password_reset_requested", user_id)
    return jsonify({
        "success": True,
        "message": "A secure password reset link was sent to the user.",
    }), 202


@app.route("/api/admin/system", methods=["GET"])
def admin_system_status():
    model_ready = load_model()
    with get_connection() as conn:
        events = conn.execute("""
            SELECT level, source, message, created_at
            FROM system_events
            ORDER BY created_at DESC, id DESC
            LIMIT 50
        """).fetchall()
    return jsonify({
        "success": True,
        "backend": {
            "status": "online",
            "python": os.sys.version.split()[0],
        },
        "api": {"status": "online"},
        "model": {
            "status": "ready" if model_ready else "unavailable",
            "error": None if model_ready else model_load_error,
        },
        "errors": [dict(row) for row in events if row["level"] == "ERROR"],
    })


@app.route("/api/admin/login-history", methods=["GET"])
def admin_login_history():
    with get_connection() as conn:
        rows = conn.execute("""
            SELECT history.account_identifier, history.outcome,
                   history.created_at, users.full_name
            FROM login_history AS history
            LEFT JOIN users ON users.id = history.user_id
            ORDER BY history.created_at DESC, history.id DESC
            LIMIT 100
        """).fetchall()
    return jsonify({"success": True, "login_history": [dict(row) for row in rows]})


@app.route("/api/admin/audit-logs", methods=["GET"])
def admin_audit_logs():
    with get_connection() as conn:
        rows = conn.execute("""
            SELECT logs.action, logs.details_json, logs.created_at,
                   actor.full_name AS actor_name,
                   logs.actor_user_id, logs.target_user_id
            FROM audit_logs AS logs
            LEFT JOIN users AS actor ON actor.id = logs.actor_user_id
            ORDER BY logs.created_at DESC, logs.id DESC
            LIMIT 100
        """).fetchall()
    entries = []
    for row in rows:
        entry = dict(row)
        try:
            entry["details"] = json.loads(entry.pop("details_json"))
        except ValueError:
            entry["details"] = {}
        entries.append(entry)
    return jsonify({"success": True, "audit_logs": entries})


def add_cors_headers(response):
    if request.path.startswith("/api/"):
        origin = request.headers.get("Origin")
        if origin and is_allowed_auth_origin(origin):
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Access-Control-Allow-Credentials"] = "true"
            response.headers.add("Vary", "Origin")
        response.headers["Access-Control-Allow-Methods"] = (
            "GET, POST, PUT, DELETE, OPTIONS"
        )
        response.headers["Access-Control-Allow-Headers"] = (
            "Content-Type, X-CSRF-Token, X-ClimateRisk-Feature"
        )
        response.headers["Access-Control-Max-Age"] = "600"
    return response


@app.after_request
def cors_after_request(response):
    return add_cors_headers(response)


@app.errorhandler(HTTPException)
def handle_http_exception(error):
    if not request.path.startswith("/api/"):
        return error
    if error.code and error.code >= 500:
        log_system_event("ERROR", "api", "HTTP {} error".format(error.code))
    return jsonify({
        "error": error.description,
        "status": error.code,
    }), error.code or 500


@app.errorhandler(Exception)
def handle_unexpected_exception(error):
    if request.path.startswith("/api/"):
        log_system_event("ERROR", "api", "Unhandled API exception")
        app.logger.exception("Unhandled API error")
        return jsonify({
            "error": "Internal server error while processing the API request."
        }), 500
    log_system_event("ERROR", "application", "Unhandled application exception")
    app.logger.exception("Unhandled application error")
    return "Internal server error", 500


@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def serve_frontend(path):
    requested = path or "index.html"
    return send_from_directory(str(FRONTEND_DIR), requested)



@app.route("/api/health", methods=["GET"])
def health():
    ready = load_model()
    return jsonify({
        "status": "ready" if ready else "model_not_trained",
        "model_available": ready,
        "error": None if ready else model_load_error,
        "training_metadata": model_metadata if ready else None,
    }), (200 if ready else 503)


@app.route("/api/geocode", methods=["GET"])
def geocode():
    city = request.args.get("city", "").strip()
    district = request.args.get("county", "").strip()
    state = request.args.get("state", "").strip()
    if not all((city, district, state)):
        return jsonify({
            "error": "City, district and state are required for geocoding."
        }), 400

    cache_key = (city.casefold(), district.casefold(), state.casefold())
    cached = geocoding_cache.get(cache_key)
    if cached and cached["expires_at"] > time.monotonic():
        return jsonify(cached["results"])

    query = urlencode({
        "city": city,
        "county": district,
        "state": state,
        "country": "India",
        "format": "jsonv2",
        "addressdetails": "1",
        "limit": "5",
    })
    global last_geocoding_request_at
    try:
        with geocoding_lock:
            cached = geocoding_cache.get(cache_key)
            if cached and cached["expires_at"] > time.monotonic():
                return jsonify(cached["results"])
            delay = GEOCODING_MIN_INTERVAL_SECONDS - (
                time.monotonic() - last_geocoding_request_at
            )
            if delay > 0:
                time.sleep(delay)
            last_geocoding_request_at = time.monotonic()
            geocoding_request = Request(
                NOMINATIM_SEARCH_URL + "?" + query,
                headers={
                    "Accept": "application/json",
                    "User-Agent": "ClimateRiskAI/1.0 (local geocoding proxy)",
                },
            )
            with urlopen(geocoding_request, timeout=20) as response:
                if response.status != 200:
                    raise RuntimeError(
                        "OpenStreetMap Nominatim returned HTTP {}".format(
                            response.status
                        )
                    )
                results = json.loads(response.read().decode("utf-8"))
            if isinstance(results, list) and results:
                geocoding_cache[cache_key] = {
                    "results": results,
                    "expires_at": time.monotonic() + GEOCODING_CACHE_SECONDS,
                }
    except (HTTPError, URLError, TimeoutError, ValueError, RuntimeError) as error:
        app.logger.exception("OpenStreetMap city lookup failed")
        return jsonify({
            "error": "OpenStreetMap could not resolve the requested city.",
            "detail": str(error),
        }), 502

    if not isinstance(results, list):
        return jsonify({
            "error": "OpenStreetMap returned an invalid geocoding response."
        }), 502
    return jsonify(results)


def normalize_client_forecast(rows):
    """Validate a seven-day Open-Meteo forecast supplied by the browser fallback."""
    if not isinstance(rows, list) or len(rows) != 7:
        raise ValueError("Browser weather fallback must contain exactly seven forecast days.")

    normalized = []
    previous_date = None
    for item in rows:
        if not isinstance(item, dict):
            raise ValueError("Browser weather fallback contains an invalid day.")

        raw_date = item.get("date")
        if not isinstance(raw_date, str):
            raise ValueError("Browser weather fallback is missing a valid date.")
        try:
            parsed_date = datetime.strptime(raw_date, "%Y-%m-%d").date()
        except ValueError:
            raise ValueError("Browser weather fallback contains an invalid forecast date.")
        if previous_date is not None and parsed_date != previous_date + timedelta(days=1):
            raise ValueError("Browser weather fallback dates must be consecutive.")
        previous_date = parsed_date

        row = {"date": raw_date}
        for feature in FEATURES:
            value = item.get(feature)
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                raise ValueError(
                    "Browser weather fallback is missing numeric {}.".format(feature)
                )
            value = float(value)
            if not math.isfinite(value):
                raise ValueError(
                    "Browser weather fallback contains an invalid {}.".format(feature)
                )
            row[feature] = value

        if not 0 <= row["relative_humidity_2m_mean_pct"] <= 100:
            raise ValueError("Browser weather fallback humidity must be between 0 and 100%.")
        if row["precipitation_sum_mm"] < 0 or row["wind_speed_10m_max_kmh"] < 0:
            raise ValueError("Browser weather fallback rainfall and wind cannot be negative.")
        normalized.append(row)

    return normalized


@app.route("/api/climate-risk", methods=["POST", "OPTIONS"])
def climate_risk():
    if request.method == "OPTIONS":
        return add_cors_headers(app.response_class(status=204))
    if not load_model():
        return jsonify({"error": model_load_error}), 503

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON request body is required."}), 400

    try:
        latitude = float(payload.get("latitude"))
        longitude = float(payload.get("longitude"))
    except (TypeError, ValueError):
        return jsonify({"error": "Valid latitude and longitude are required."}), 400

    if (
        not math.isfinite(latitude) or
        not math.isfinite(longitude) or
        latitude < 6.0 or latitude > 38.0 or
        longitude < 68.0 or longitude > 98.0
    ):
        return jsonify({"error": "Coordinates are outside the supported India map extent."}), 400

    location = {
        "state": str(payload.get("state", "")).strip(),
        "district": str(payload.get("district", "")).strip(),
        "city": str(payload.get("city", "")).strip(),
    }
    if not all(location.values()):
        return jsonify({"error": "State, district and city are required."}), 400

    try:
        browser_forecast = payload.get("forecast")
        weather = (
            normalize_client_forecast(browser_forecast)
            if browser_forecast is not None
            else fetch_forecast(latitude, longitude)
        )
        result = predict_risks(weather)
    except (HTTPError, URLError, TimeoutError, ValueError, RuntimeError) as error:
        app.logger.exception("Climate forecast or prediction failed")
        return jsonify({
            "error": "A reliable climate forecast could not be retrieved.",
            "detail": str(error),
        }), 502

    overall_score = max(
        result["risks"][key]["risk_percent"]
        for key in HAZARDS
        if result["risks"][key]["risk_percent"] is not None
    )
    result["overall"] = {
        "risk_percent": overall_score,
        "classification": classify_risk(overall_score),
        "basis": (
            "Highest validated hazard proxy score; not a combined event probability. "
            "Unvalidated hazards are excluded."
        ),
    }
    result["location"] = location
    result["coordinates"] = {
        "latitude": latitude,
        "longitude": longitude,
    }
    result["baseline_weather"] = {
        "date": weather[0]["date"],
        **{
            feature: weather[0][feature]
            for feature in FEATURES
        },
    }
    result["model"] = {
        "algorithm": model_metadata["algorithm"],
        "data_source": "Open-Meteo Forecast API",
        "forecast_period": "7-day daily forecast",
        "risk_score_interpretation": model_metadata[
            "risk_score_interpretation"
        ],
        "test_metrics": model_metadata["evaluation"],
        "limitations": [
            "Training uses six representative Indian city locations and ERA5 reanalysis, not a population-wide or nationwide event inventory.",
            "Flood output is a heavy-rainfall trigger proxy, not a flood extent or inundation prediction.",
            "Cyclone output is a local wind trigger proxy, not cyclone track, landfall, or official warning prediction.",
            "Holdout metrics measure reproduction of feature-derived proxy thresholds, not independent prediction of recorded disasters.",
            "Population density and verified hazard-impact labels are unavailable and are not fabricated.",
            "Use official IMD, NDMA and local authority alerts for decisions.",
        ],
    }
    result["recommendations"] = build_recommendations(result["risks"])
    return jsonify(result)




# =====================================
# CLIMATERISK AI - ADVANCED CHAT API
# =====================================

@app.route("/api/chat", methods=["POST"])
def climate_chat():
    """Free general ClimateRisk AI assistant."""

    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):
        return jsonify({"success": False, "message": "Invalid request."}), 400

    message = payload.get("message", "")

    if not isinstance(message, str) or not message.strip():
        return jsonify({"success": False, "message": "Please enter a message."}), 400

    if len(message) > 1500:
        return jsonify({"success": False, "message": "Message is too long."}), 400

    question = message.lower().strip()
    words = question.replace(",", " ").replace(".", " ").replace("?", " ").split()

    if any(w in words for w in ["hi", "hello", "hey", "namaste"]):
        reply = (
            "Hello! Welcome to ClimateRisk AI. I can explain all project "
            "modules, climate hazards, forecasts, Digital Twin, vulnerability, "
            "alerts and community preparedness. Ask me anything!"
        )

    elif any(x in question for x in ["explain everything", "explain all", "sab ke baare", "sb ke baare", "all modules"]):
        reply = (
            "ClimateRisk AI is a climate risk and community resilience platform.\n\n"
            "1. Dashboard: Overall climate information and risk summary.\n"
            "2. AI Risk Prediction: Estimates flood, heatwave and cyclone risks.\n"
            "3. Climate Risk Map: Displays geographical climate risk information.\n"
            "4. Digital Twin: Tests hypothetical weather scenarios.\n"
            "5. Vulnerability Analysis: Studies population, houses, schools, hospitals and roads.\n"
            "6. Alerts & Warnings: Displays available risk information and advisory status.\n"
            "7. Community Preparedness: Provides safety guidance and incident reporting.\n"
            "8. Ask Climate AI: Answers questions about climate risks and the project."
        )

    elif any(x in question for x in ["7-day", "7 day", "forecast", "seven day"]):
        reply = (
            "The 7-day forecast uses upcoming weather information to estimate "
            "climate-related risks. Rainfall, temperature, wind and humidity "
            "can influence the estimates. Actual results depend on available "
            "forecast data and model coverage. These estimates are not official warnings."
        )

    elif "flood" in question:
        reply = (
            "Flood risk can increase due to heavy rainfall, overflowing rivers, "
            "poor drainage and local geography. The platform estimates flood "
            "risk using available weather and model data. Avoid flooded roads "
            "and follow official local authority warnings."
        )

    elif "heatwave" in question or "heat wave" in question or "temperature" in question:
        reply = (
            "Heatwave risk is associated with high temperature and prolonged "
            "heat exposure. Stay hydrated, avoid direct sunlight during peak "
            "heat and follow official weather advisories."
        )

    elif "cyclone" in question:
        reply = (
            "Cyclone risk depends on atmospheric and ocean conditions. The "
            "platform includes a cyclone risk module, but its estimate may "
            "show N/A when validated model data is insufficient. Follow IMD warnings."
        )

    elif any(x in question for x in ["digital twin", "simulation", "simulate"]):
        reply = (
            "Digital Twin Simulation allows users to test hypothetical weather "
            "conditions by changing rainfall, temperature, wind speed and "
            "humidity. It shows how these changes affect experimental climate "
            "risk estimates."
        )

    elif any(x in question for x in ["vulnerability", "kutcha", "population", "hospital", "school", "road exposure"]):
        reply = (
            "Vulnerability Analysis studies how exposed a community is to "
            "climate hazards. It considers population, children, elderly people, "
            "kutcha houses, hospitals, schools and roads. The score is a "
            "prototype screening indicator, not an official classification."
        )

    elif any(x in question for x in ["alert", "warning", "advisory", "imd"]):
        reply = (
            "Alerts & Warnings helps users understand available hazard "
            "information, risk changes and government advisory status. "
            "Official IMD advisory integration must be connected separately. "
            "Always verify warnings with official authorities."
        )

    elif any(x in question for x in ["prepare", "preparedness", "safety", "protection", "safe"]):
        reply = (
            "Climate preparedness tips:\n"
            "1. Follow official weather warnings.\n"
            "2. Keep drinking water and emergency supplies ready.\n"
            "3. Avoid flooded roads and moving floodwater.\n"
            "4. Avoid direct sunlight during extreme heat.\n"
            "5. Keep emergency contacts accessible.\n"
            "6. Follow local evacuation instructions."
        )

    elif any(x in question for x in ["map", "gis", "geographical"]):
        reply = (
            "Climate Risk Map uses geographical information to display "
            "climate risk for selected locations. GIS helps connect location "
            "information with climate and hazard data."
        )

    elif any(x in question for x in ["model", "machine learning", "ai", "algorithm"]):
        reply = (
            "The platform uses machine learning models to estimate selected "
            "climate hazards from available weather-related data. Model "
            "performance depends on training data and validation. These are "
            "experimental estimates, not guaranteed disaster probabilities."
        )

    elif any(x in question for x in ["location", "india", "state", "district", "city", "town"]):
        reply = (
            "ClimateRisk AI is designed to analyse selected locations through "
            "state, district and city/town selection. Select a location and "
            "load its available climate analysis to see location-specific results. "
            "I can also explain climate risks generally without a selected location."
        )

    else:
        reply = (
            "I can help with ClimateRisk AI and climate-related topics. "
            "You can ask about flood, heatwave, cyclone, 7-day forecast, "
            "Digital Twin, GIS maps, vulnerability, alerts, preparedness, "
            "machine learning or any project module."
        )

    return jsonify({"success": True, "reply": reply})
@app.route("/api/digital-twin/simulate", methods=["POST", "OPTIONS"])
def simulate_digital_twin():
    if request.method == "OPTIONS":
        return add_cors_headers(app.response_class(status=204))
    if not load_model():
        return jsonify({"error": model_load_error}), 503

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "A JSON request body is required."}), 400

    location = payload.get("location")
    coordinates = payload.get("coordinates")
    baseline = payload.get("baseline")
    scenario = payload.get("scenario")
    if not isinstance(location, dict) or not isinstance(coordinates, dict):
        return jsonify({
            "error": "Selected location and coordinates are required."
        }), 400
    if not isinstance(baseline, dict) or not isinstance(scenario, dict):
        return jsonify({
            "error": "Baseline weather and scenario values are required."
        }), 400

    normalized_location = {
        name: location.get(name)
        for name in ("state", "district", "city")
    }
    if any(
        not isinstance(value, str) or not value.strip() or len(value) > 120
        for value in normalized_location.values()
    ):
        return jsonify({
            "error": "State, district and city are required."
        }), 400
    normalized_location = {
        name: value.strip()
        for name, value in normalized_location.items()
    }

    try:
        if (
            isinstance(coordinates.get("latitude"), bool) or
            isinstance(coordinates.get("longitude"), bool)
        ):
            raise ValueError("Boolean coordinates are not valid.")
        latitude = float(coordinates.get("latitude"))
        longitude = float(coordinates.get("longitude"))
    except (TypeError, ValueError):
        return jsonify({
            "error": "Valid selected-location coordinates are required."
        }), 400
    if (
        not math.isfinite(latitude) or
        not math.isfinite(longitude) or
        latitude < 6.0 or latitude > 38.0 or
        longitude < 68.0 or longitude > 98.0
    ):
        return jsonify({
            "error": "Coordinates are outside the supported India map extent."
        }), 400

    baseline_limits = {
        "temperature_2m_max_c": (-50, 60),
        "relative_humidity_2m_mean_pct": (0, 100),
        "precipitation_sum_mm": (0, 1000),
        "wind_speed_10m_max_kmh": (0, 300),
        "elevation_m": (-500, 9000),
    }
    if set(baseline) - set(baseline_limits) - {"date"}:
        return jsonify({"error": "Baseline contains unsupported weather fields."}), 400
    baseline_values, error = validate_weather_values(
        baseline,
        baseline_limits,
        "Baseline",
    )
    if error:
        return jsonify({"error": error}), 400

    scenario_limits = {
        "temperature_2m_max_c": (0, 50),
        "relative_humidity_2m_mean_pct": (0, 100),
        "precipitation_sum_mm": (0, 300),
        "wind_speed_10m_max_kmh": (0, 150),
    }
    if set(scenario) != set(scenario_limits):
        return jsonify({
            "error": "Scenario must contain exactly rainfall, temperature, wind speed and relative humidity."
        }), 400
    scenario_values, error = validate_weather_values(
        scenario,
        scenario_limits,
        "Scenario",
    )
    if error:
        return jsonify({"error": error}), 400
    scenario_values["elevation_m"] = baseline_values["elevation_m"]

    training_feature_ranges = model_metadata.get("training_feature_ranges")
    if not isinstance(training_feature_ranges, dict) or any(
        feature not in training_feature_ranges
        for feature in FEATURES
    ):
        return jsonify({
            "error": (
                "Model metadata does not contain verified training feature "
                "ranges; simulation is unavailable."
            )
        }), 503

    training_range_warnings = []
    for feature in FEATURES:
        feature_range = training_feature_ranges[feature]
        try:
            training_min = float(feature_range["min"])
            training_max = float(feature_range["max"])
        except (KeyError, TypeError, ValueError):
            return jsonify({
                "error": (
                    "Model metadata contains invalid training feature ranges; "
                    "simulation is unavailable."
                )
            }), 503
        if (
            not math.isfinite(training_min) or
            not math.isfinite(training_max) or
            training_min > training_max
        ):
            return jsonify({
                "error": (
                    "Model metadata contains invalid training feature ranges; "
                    "simulation is unavailable."
                )
            }), 503
        value = scenario_values[feature]
        if value < training_min or value > training_max:
            training_range_warnings.append({
                "feature": feature,
                "label": FEATURE_LABELS[feature],
                "value": value,
                "training_min": training_min,
                "training_max": training_max,
                "unit": FEATURE_UNITS[feature],
                "message": (
                    "{} {} is outside the training range {}–{} {}. "
                    "The model score may be unreliable for this input."
                ).format(
                    FEATURE_LABELS[feature], value, training_min, training_max,
                    FEATURE_UNITS[feature]
                ),
            })

    baseline_result = score_weather_input(baseline_values)
    scenario_result = score_weather_input(scenario_values)
    comparison = {}
    for hazard in HAZARDS:
        base_risk = baseline_result[hazard]
        scenario_risk = scenario_result[hazard]
        if base_risk["risk_percent"] is None:
            score_change = None
            change = "Not validated"
        else:
            score_change = round(
                scenario_risk["risk_percent"] - base_risk["risk_percent"],
                2,
            )
            change = (
                "Increased" if score_change > 0 else
                "Decreased" if score_change < 0 else
                "Unchanged"
            )
        comparison[hazard] = {
            "baseline": base_risk,
            "scenario": scenario_risk,
            "score_change": score_change,
            "change": change,
        }

    return jsonify({
        "location": normalized_location,
        "coordinates": {
            "latitude": latitude,
            "longitude": longitude,
        },
        "baseline": baseline_values,
        "scenario": scenario_values,
        "comparison": comparison,
        "training_feature_ranges": training_feature_ranges,
        "training_range_warnings": training_range_warnings,
        "model": model_metadata["algorithm"],
        "score_type": (
            "Uncalibrated existing-model score for a weather-trigger proxy; "
            "not a real-world disaster probability."
        ),
        "interpretation": (
            "Weather-trigger scenario simulation using the existing Random "
            "Forest; not a physically validated flood model or a forecast of "
            "an actual future disaster."
        ),
    })


def validate_weather_values(values, limits, label):
    normalized = {}
    for feature, (minimum, maximum) in limits.items():
        raw_value = values.get(feature)
        if isinstance(raw_value, bool) or not isinstance(raw_value, (int, float)):
            return None, "{} {} must be a number.".format(label, feature)
        value = float(raw_value)
        if not math.isfinite(value) or value < minimum or value > maximum:
            return None, "{} {} must be between {} and {}.".format(
                label, feature, minimum, maximum
            )
        normalized[feature] = value
    return normalized, None


def score_weather_input(weather):
    risks = {}
    for name, config in HAZARDS.items():
        validation = model_metadata["evaluation"][name]
        if not validation.get("validated"):
            risks[name] = {
                "name": config["name"],
                "risk_percent": None,
                "classification": "Not validated",
            }
            continue
        score = round(
            positive_class_probability(models[name], weather) * 100,
            2,
        )
        risks[name] = {
            "name": config["name"],
            "risk_percent": score,
            "classification": classify_risk(score),
        }
    return risks


def fetch_forecast(latitude, longitude):
    cache_key = (round(float(latitude), 4), round(float(longitude), 4))

    # Create one request lock per location
    with forecast_cache_lock:
        request_lock = forecast_request_locks.setdefault(
            cache_key, threading.Lock()
        )

    # Prevent simultaneous requests for the same location
    with request_lock:

        # Check successful cache
        with forecast_cache_lock:
            cached = forecast_cache.get(cache_key)
            cached_rows = (
                [dict(row) for row in cached["rows"]]
                if cached else None
            )

            if (
               cached
               and time.monotonic() - cached["stored_at"]
               < FORECAST_CACHE_SECONDS
            ):
               return cached_rows

            # Check whether this location is in failure cooldown
            failure = forecast_failure_cache.get(cache_key)
            if failure and time.monotonic() < failure["retry_after"]:
                if cached_rows is not None:
                    app.logger.warning("Using cached forecast during API cooldown.")
                    return cached_rows

                raise RuntimeError(failure["message"])
            # Expired failure can be removed
            if failure:
                forecast_failure_cache.pop(cache_key, None)

        query = urlencode({
            "latitude": latitude,
            "longitude": longitude,
            "daily": (
                "temperature_2m_max,precipitation_sum,wind_speed_10m_max"
            ),
            "hourly": "relative_humidity_2m",
            "forecast_days": 7,
            "timezone": "Asia/Kolkata",
        })

        req = Request(
            FORECAST_URL + "?" + query,
            headers={
                "User-Agent": "ClimateRiskAI/1.0 climate research prototype"
            },
        )

        try:
            with urlopen(req, timeout=30) as response:
                if response.status != 200:
                    raise RuntimeError(
                        "Weather service returned HTTP {}".format(
                            response.status
                        )
                    )
                payload = json.loads(response.read().decode("utf-8"))

        except HTTPError as error:
            if error.code == 429:
                message = (
                    "Open-Meteo is temporarily rate-limiting weather requests. "
                    "Please try again after 5 minutes."
                )
                with forecast_cache_lock:
                    forecast_failure_cache[cache_key] = {
                        "retry_after": (
                            time.monotonic()
                            + FORECAST_FAILURE_COOLDOWN_SECONDS
                        ),
                        "message": message,
                    }
                if cached_rows is not None:
                    app.logger.warning(
                        "Open-Meteo rate limit reached. Using cached forecast."
                    )
                    return cached_rows

                raise RuntimeError(message) from error

            raise

        daily = payload.get("daily") or {}
        dates = daily.get("time") or []

        # Relative humidity is requested as hourly forecast data and averaged
        # by local calendar day. This avoids relying on a daily humidity
        # aggregation that is not consistently available on the forecast API.
        hourly = payload.get("hourly") or {}
        hourly_times = hourly.get("time") or []
        hourly_humidity = hourly.get("relative_humidity_2m") or []
        if (
            not hourly_times or
            len(hourly_times) != len(hourly_humidity)
        ):
            raise RuntimeError(
                "Open-Meteo returned incomplete hourly humidity data"
            )

        humidity_by_date = {}
        for timestamp, humidity_value in zip(
            hourly_times, hourly_humidity
        ):
            if humidity_value is None or not math.isfinite(float(humidity_value)):
                continue
            forecast_date = str(timestamp).split("T", 1)[0]
            humidity_by_date.setdefault(forecast_date, []).append(
                float(humidity_value)
            )

        daily_humidity = []
        for forecast_date in dates:
            values = humidity_by_date.get(forecast_date) or []
            if not values:
                raise RuntimeError(
                    "Open-Meteo returned no hourly humidity for {}".format(
                        forecast_date
                    )
                )
            daily_humidity.append(sum(values) / len(values))

        columns = {
            "temperature_2m_max_c": daily.get("temperature_2m_max") or [],
            "relative_humidity_2m_mean_pct": daily_humidity,
            "precipitation_sum_mm": daily.get("precipitation_sum") or [],
            "wind_speed_10m_max_kmh": daily.get("wind_speed_10m_max") or [],
        }

        if not dates or any(
            len(values) != len(dates) for values in columns.values()
        ):
            raise RuntimeError(
                "Open-Meteo returned incomplete daily forecast data"
            )

        if len(dates) != 7:
            raise RuntimeError(
                "Open-Meteo returned {} forecast days; exactly 7 are required"
                .format(len(dates))
            )

        elevation = payload.get("elevation")
        if elevation is None:
            raise RuntimeError(
                "Open-Meteo did not return location elevation"
            )

        forecast_rows = []

        for index, forecast_date in enumerate(dates):
            row = {
                "date": forecast_date,
                "elevation_m": float(elevation),
            }

            for feature, values in columns.items():
                value = values[index]
                if value is None or not math.isfinite(float(value)):
                    raise RuntimeError(
                        "Forecast contains a missing climate feature"
                    )
                row[feature] = float(value)

            forecast_rows.append(row)

        # Save only a fully validated successful forecast
        with forecast_cache_lock:
            forecast_cache[cache_key] = {
                "stored_at": time.monotonic(),
                "rows": [dict(row) for row in forecast_rows],
            }
            forecast_failure_cache.pop(cache_key, None)

        return forecast_rows



def positive_class_probability(model, row):
    features = np.asarray([[row[name] for name in FEATURES]], dtype=float)
    probabilities = model.predict_proba(features)[0]
    for index, label in enumerate(model.classes_):
        if int(label) == 1:
            return float(probabilities[index])
    return 0.0


def classify_risk(score):
    if score < 25:
        return "Low"
    if score < 50:
        return "Moderate"
    if score < 75:
        return "High"
    return "Very High"


def predict_risks(forecast):
    daily_predictions = []
    for row in forecast:
        probabilities = {
            name: positive_class_probability(models[name], row)
            for name in HAZARDS
        }
        daily_predictions.append({
            "date": row["date"],
            "probabilities": probabilities,
            "weather": row,
        })

    risks = {}
    for name, config in HAZARDS.items():
        validation = model_metadata["evaluation"][name]
        if not validation.get("validated"):
            risks[name] = {
                "name": config["name"],
                "risk_percent": None,
                "classification": "Not validated",
                "peak_forecast_date": None,
                "trigger_definition": model_metadata["targets"][name],
                "score_scope": (
                    "No numeric score: fewer than the required positive "
                    "holdout examples."
                ),
                "color": "#8294a9",
            }
            continue

        peak = max(
            daily_predictions,
            key=lambda day: day["probabilities"][name]
        )
        score = round(peak["probabilities"][name] * 100)
        risks[name] = {
            "name": config["name"],
            "risk_percent": score,
            "classification": classify_risk(score),
            "peak_forecast_date": peak["date"],
            "trigger_definition": model_metadata["targets"][name],
            "score_scope": "Uncalibrated classifier score for the defined daily weather-trigger proxy on the highest-scoring forecast day.",
            "color": config["color"],
        }

    temperatures = [row["temperature_2m_max_c"] for row in forecast]
    precipitation = [row["precipitation_sum_mm"] for row in forecast]
    winds = [row["wind_speed_10m_max_kmh"] for row in forecast]
    humidity = [row["relative_humidity_2m_mean_pct"] for row in forecast]
    hottest_index = int(np.argmax(temperatures))
    wettest_index = int(np.argmax(precipitation))
    windiest_index = int(np.argmax(winds))
    return {
        "forecast_dates": [row["date"] for row in forecast],
        "daily_predictions": daily_predictions,
        "risks": risks,
        "factors": [
            {
                "name": "Maximum daily temperature",
                "value": temperatures[hottest_index],
                "unit": "°C",
                "date": forecast[hottest_index]["date"],
                "source": "Open-Meteo forecast",
            },
            {
                "name": "Maximum daily precipitation",
                "value": precipitation[wettest_index],
                "unit": "mm",
                "date": forecast[wettest_index]["date"],
                "source": "Open-Meteo forecast",
            },
            {
                "name": "Maximum 10 m wind speed",
                "value": winds[windiest_index],
                "unit": "km/h",
                "date": forecast[windiest_index]["date"],
                "source": "Open-Meteo forecast",
            },
            {
                "name": "Mean relative humidity",
                "value": round(sum(humidity) / len(humidity), 1),
                "unit": "%",
                "date": "7-day forecast average",
                "source": "Open-Meteo forecast",
            },
            {
                "name": "Elevation",
                "value": forecast[0]["elevation_m"],
                "unit": "m",
                "date": "Open-Meteo grid elevation",
                "source": "Open-Meteo forecast API",
            },
        ],
        "data_attribution": (
            "Weather forecast data © Open-Meteo, CC BY 4.0; "
            "https://open-meteo.com/"
        ),
        "generated_at": datetime.utcnow().replace(
            microsecond=0
        ).isoformat() + "Z",
    }


def build_recommendations(risks):
    recommendations = [
        "Treat these experimental weather-trigger estimates as supplementary; follow official IMD and local authority alerts."
    ]
    if (
        risks["flood"]["risk_percent"] is not None and
        risks["flood"]["risk_percent"] >= 25
    ):
        recommendations.append(
            "Check local flood advisories, keep drains clear where safe, and never walk or drive through floodwater."
        )
    if (
        risks["heatwave"]["risk_percent"] is not None and
        risks["heatwave"]["risk_percent"] >= 25
    ):
        recommendations.append(
            "Follow local heat-health advice, plan strenuous outdoor activity for cooler hours, and maintain access to drinking water and shade."
        )
    if (
        risks["cyclone"]["risk_percent"] is not None and
        risks["cyclone"]["risk_percent"] >= 25
    ):
        recommendations.append(
            "Monitor official IMD cyclone bulletins; do not infer cyclone landfall from this local wind proxy."
        )
    return recommendations


if __name__ == "__main__":
    app.run(
        host=os.environ.get("CLIMATERISK_HOST", "127.0.0.1"),
        port=int(os.environ.get("CLIMATERISK_PORT", "5000")),
        debug=False,
    )
