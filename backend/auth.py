import json
import os
import re
import secrets
import smtplib
import sqlite3
import time
from contextlib import contextmanager
from email.message import EmailMessage
from hashlib import sha256
from pathlib import Path

from flask.sessions import SessionInterface, SessionMixin
from werkzeug.security import generate_password_hash, check_password_hash

# Keep the existing local database location by default. Deployments may set
# CLIMATERISK_DATABASE_PATH to a file inside a mounted persistent volume.
_DEFAULT_DB_PATH = Path(__file__).resolve().parent / "users.db"
DB_PATH = Path(
    os.environ.get("CLIMATERISK_DATABASE_PATH", str(_DEFAULT_DB_PATH))
).expanduser().resolve()
DB_PATH.parent.mkdir(parents=True, exist_ok=True)
RESET_TOKEN_LIFETIME_SECONDS = 60 * 60
RESET_REQUEST_COOLDOWN_SECONDS = 60
PASSWORD_MIN_LENGTH = 12
PASSWORD_MAX_LENGTH = 128
SESSION_LIFETIME_SECONDS = 30 * 60
AVAILABLE_PERMISSIONS = (
    "dashboard",
    "risk-prediction",
    "climate-map",
    "digital-twin",
    "vulnerability",
    "alerts",
    "preparedness",
)


class ResetEmailNotConfigured(RuntimeError):
    pass


@contextmanager
def get_connection():
    conn = sqlite3.connect(DB_PATH, timeout=30)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA busy_timeout = 30000")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_auth_db():
    with get_connection() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                full_name TEXT NOT NULL,
                email TEXT NOT NULL COLLATE NOCASE UNIQUE,
                phone TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        existing_columns = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(users)").fetchall()
        }
        for column, definition in (
            ("role", "TEXT NOT NULL DEFAULT 'user'"),
            ("status", "TEXT NOT NULL DEFAULT 'pending'"),
            ("access_enabled", "INTEGER NOT NULL DEFAULT 1"),
            ("permissions", "TEXT NOT NULL DEFAULT '[]'"),
        ):
            if column not in existing_columns:
                conn.execute(
                    "ALTER TABLE users ADD COLUMN {} {}".format(
                        column, definition
                    )
                )
        conn.execute("""
            CREATE UNIQUE INDEX IF NOT EXISTS idx_users_single_admin
            ON users(role) WHERE role = 'admin'
        """)
        conn.execute("""
            CREATE TABLE IF NOT EXISTS password_reset_tokens (
                token_hash TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                created_at INTEGER NOT NULL,
                expires_at INTEGER NOT NULL,
                used_at INTEGER
            )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_password_reset_user_created "
            "ON password_reset_tokens(user_id, created_at)"
        )
        conn.execute("""
            CREATE TABLE IF NOT EXISTS server_sessions (
                session_hash TEXT PRIMARY KEY,
                user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
                data_json TEXT NOT NULL,
                expires_at INTEGER NOT NULL
            )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_server_sessions_expiry "
            "ON server_sessions(expires_at)"
        )
        conn.execute("""
            CREATE TABLE IF NOT EXISTS login_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                account_identifier TEXT NOT NULL,
                outcome TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_login_history_created "
            "ON login_history(created_at)"
        )
        conn.execute("""
            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                target_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                action TEXT NOT NULL,
                details_json TEXT NOT NULL DEFAULT '{}',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_audit_logs_created "
            "ON audit_logs(created_at)"
        )
        conn.execute("""
            CREATE TABLE IF NOT EXISTS system_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                level TEXT NOT NULL,
                source TEXT NOT NULL,
                message TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_system_events_created "
            "ON system_events(created_at)"
        )


class ServerSideSession(dict, SessionMixin):
    def __init__(self, initial=None, session_id=None, new=False):
        dict.__init__(self, initial or {})
        self.sid = session_id or secrets.token_urlsafe(32)
        self.new = new
        self.modified = False
        self.old_sid = None

    def __setitem__(self, key, value):
        dict.__setitem__(self, key, value)
        self.modified = True

    def __delitem__(self, key):
        dict.__delitem__(self, key)
        self.modified = True

    def clear(self):
        dict.clear(self)
        self.modified = True

    def pop(self, key, *default):
        if key in self:
            self.modified = True
        return dict.pop(self, key, *default)

    def popitem(self):
        value = dict.popitem(self)
        self.modified = True
        return value

    def setdefault(self, key, default=None):
        if key not in self:
            self.modified = True
        return dict.setdefault(self, key, default)

    def update(self, *args, **kwargs):
        if args or kwargs:
            self.modified = True
        dict.update(self, *args, **kwargs)

    def regenerate(self):
        self.old_sid = self.sid
        self.sid = secrets.token_urlsafe(32)
        self.new = True
        self.modified = True


class SQLiteSessionInterface(SessionInterface):
    def open_session(self, app, request):
        session_id = request.cookies.get(app.config["SESSION_COOKIE_NAME"])
        if not isinstance(session_id, str) or not re.fullmatch(
            r"[A-Za-z0-9_-]{32,128}", session_id
        ):
            return ServerSideSession(new=True)

        session_hash = sha256(session_id.encode("ascii")).hexdigest()
        now = int(time.time())
        with get_connection() as conn:
            row = conn.execute(
                "SELECT data_json FROM server_sessions "
                "WHERE session_hash = ? AND expires_at > ?",
                (session_hash, now),
            ).fetchone()
        if not row:
            return ServerSideSession(new=True)
        data = json.loads(row["data_json"])
        if not isinstance(data, dict):
            raise RuntimeError("Stored server-side session data is invalid.")
        return ServerSideSession(data, session_id, new=False)

    def save_session(self, app, session, response):
        cookie_name = app.config["SESSION_COOKIE_NAME"]
        # Use Flask's resolved cookie path (normally "/"). Passing None to
        # set_cookie omits the Path attribute, causing browsers to default the
        # cookie to /api/auth when login is called from /api/auth/login. That
        # prevents the same session cookie from being sent to /api/admin routes.
        cookie_path = app.config.get("SESSION_COOKIE_PATH") or "/"
        session_hash = sha256(session.sid.encode("ascii")).hexdigest()
        with get_connection() as conn:
            if session.old_sid:
                old_hash = sha256(session.old_sid.encode("ascii")).hexdigest()
                conn.execute(
                    "DELETE FROM server_sessions WHERE session_hash = ?",
                    (old_hash,),
                )
            conn.execute(
                "DELETE FROM server_sessions WHERE expires_at <= ?",
                (int(time.time()),),
            )
            if not session:
                conn.execute(
                    "DELETE FROM server_sessions WHERE session_hash = ?",
                    (session_hash,),
                )
                response.delete_cookie(
                    cookie_name,
                    domain=app.config["SESSION_COOKIE_DOMAIN"],
                    path=cookie_path,
                    secure=app.config["SESSION_COOKIE_SECURE"],
                    httponly=app.config["SESSION_COOKIE_HTTPONLY"],
                    samesite=app.config["SESSION_COOKIE_SAMESITE"],
                )
                return

            expires_at = int(time.time()) + SESSION_LIFETIME_SECONDS
            user_id = session.get("user_id")
            conn.execute("""
                INSERT OR REPLACE INTO server_sessions
                    (session_hash, user_id, data_json, expires_at)
                VALUES (?, ?, ?, ?)
            """, (session_hash, user_id, json.dumps(dict(session)), expires_at))

        response.set_cookie(
            cookie_name,
            session.sid,
            max_age=SESSION_LIFETIME_SECONDS,
            httponly=app.config["SESSION_COOKIE_HTTPONLY"],
            secure=app.config["SESSION_COOKIE_SECURE"],
            samesite=app.config["SESSION_COOKIE_SAMESITE"],
            path=cookie_path,
            domain=app.config["SESSION_COOKIE_DOMAIN"],
        )


def record_login(identifier, user_id, outcome):
    safe_identifier = identifier.strip()[:254] if isinstance(identifier, str) else ""
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO login_history (user_id, account_identifier, outcome) "
            "VALUES (?, ?, ?)",
            (user_id, safe_identifier, outcome),
        )


def write_audit_log(actor_user_id, action, target_user_id=None, details=None):
    serialized_details = json.dumps(details or {}, sort_keys=True)
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO audit_logs "
            "(actor_user_id, target_user_id, action, details_json) "
            "VALUES (?, ?, ?, ?)",
            (actor_user_id, target_user_id, action, serialized_details),
        )


def log_system_event(level, source, message):
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO system_events (level, source, message) "
            "VALUES (?, ?, ?)",
            (level, source, message[:1000]),
        )


def revoke_user_sessions(user_id, keep_session_id=None):
    with get_connection() as conn:
        if keep_session_id:
            keep_hash = sha256(keep_session_id.encode("ascii")).hexdigest()
            conn.execute(
                "DELETE FROM server_sessions "
                "WHERE user_id = ? AND session_hash != ?",
                (user_id, keep_hash),
            )
        else:
            conn.execute(
                "DELETE FROM server_sessions WHERE user_id = ?",
                (user_id,),
            )


def create_admin_user(full_name, email, phone, password, confirm_password):
    values, error = validate_registration(
        full_name, email, phone, password, confirm_password
    )
    if error:
        return False, error

    full_name, email, phone, password = values
    permissions = json.dumps(list(AVAILABLE_PERMISSIONS))
    try:
        with get_connection() as conn:
            if conn.execute(
                "SELECT 1 FROM users WHERE role = 'admin' LIMIT 1"
            ).fetchone():
                return False, "An Admin account has already been configured."
            conn.execute("""
                INSERT INTO users
                    (full_name, email, phone, password_hash, role, status,
                     access_enabled, permissions)
                VALUES (?, ?, ?, ?, 'admin', 'approved', 1, ?)
            """, (
                full_name,
                email,
                phone,
                generate_password_hash(password),
                permissions,
            ))
        return True, "Admin account created. Keep its credentials secure."
    except sqlite3.IntegrityError:
        return False, "Email address or phone number is already registered."



def recover_admin_account(email, full_name, phone, password):
    """Recover the configured Admin account without replacing another Admin."""
    normalized_email = normalize_email(email)
    if not normalized_email:
        return False, "Bootstrap Admin email is invalid."
    if not validate_password(password):
        return False, "Bootstrap Admin password must contain 12–128 characters."

    permissions = json.dumps(list(AVAILABLE_PERMISSIONS))
    password_hash = generate_password_hash(password)

    try:
        with get_connection() as conn:
            user = conn.execute(
                "SELECT id FROM users WHERE email = ? COLLATE NOCASE",
                (normalized_email,),
            ).fetchone()
            other_admin = conn.execute(
                "SELECT id FROM users WHERE role = 'admin' AND id != ?",
                (user["id"] if user else -1,),
            ).fetchone()
            if other_admin:
                return False, "A different Admin account already exists; no account was changed."

            if user:
                conn.execute("""
                    UPDATE users
                    SET password_hash = ?, role = 'admin', status = 'approved',
                        access_enabled = 1, permissions = ?
                    WHERE id = ?
                """, (password_hash, permissions, user["id"]))
                conn.execute(
                    "DELETE FROM server_sessions WHERE user_id = ?",
                    (user["id"],),
                )
                return True, "Existing Admin account recovered."
            
            values, error = validate_registration(
                full_name, normalized_email, phone, password, password
            )
            if error:
                return False, error
            full_name, normalized_email, phone, password = values
            conn.execute("""
                INSERT INTO users
                    (full_name, email, phone, password_hash, role, status,
                     access_enabled, permissions)
                VALUES (?, ?, ?, ?, 'admin', 'approved', 1, ?)
            """, (
                full_name, normalized_email, phone,
                generate_password_hash(password), permissions,
            ))
        return True, "Admin account created and approved."
    except sqlite3.IntegrityError:
        return False, "The configured phone number is already registered to another account."

def normalize_email(email):
    if not isinstance(email, str):
        return None
    email = email.strip().lower()
    if len(email) > 254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        return None
    return email


def normalize_phone(phone):
    if not isinstance(phone, str):
        return None
    phone = re.sub(r"[\s-]", "", phone.strip())
    return phone if re.fullmatch(r"\+?[0-9]{10,15}", phone) else None


def validate_password(password):
    return (
        isinstance(password, str) and
        PASSWORD_MIN_LENGTH <= len(password) <= PASSWORD_MAX_LENGTH
    )


def validate_registration(full_name, email, phone, password, confirm_password):
    if not all(isinstance(value, str) for value in (
        full_name, email, phone, password, confirm_password
    )):
        return None, "All fields are required."

    full_name = full_name.strip()
    email = normalize_email(email)
    phone = normalize_phone(phone)

    if not full_name or len(full_name) > 120 or any(
        ord(character) < 32 for character in full_name
    ):
        return None, "Enter a valid full name (1–120 characters)."
    if not email:
        return None, "Enter a valid email address."
    if not phone:
        return None, "Enter a valid phone number."
    if not validate_password(password):
        return None, "Password must contain 12–128 characters."
    if password != confirm_password:
        return None, "Passwords do not match."
    return (full_name, email, phone, password), None


def register_user(full_name, email, phone, password, confirm_password):
    values, error = validate_registration(
        full_name, email, phone, password, confirm_password
    )
    if error:
        return False, error

    full_name, email, phone, password = values
    password_hash = generate_password_hash(password)
    permissions = json.dumps(list(AVAILABLE_PERMISSIONS))

    try:
        with get_connection() as conn:
            conn.execute("""
                INSERT INTO users
                    (full_name, email, phone, password_hash, permissions)
                VALUES (?, ?, ?, ?, ?)
            """, (
                full_name, email, phone, password_hash, permissions
            ))
        return True, "Your account is waiting for Admin approval."
    except sqlite3.IntegrityError:
        return False, "Email address or phone number is already registered."


def authenticate_user(identifier, password):
    if not isinstance(identifier, str) or not isinstance(password, str):
        return None
    identifier = identifier.strip()
    if not identifier or len(identifier) > 254 or len(password) > PASSWORD_MAX_LENGTH:
        return None

    with get_connection() as conn:
        user = conn.execute("""
            SELECT id, full_name, email, phone, password_hash, created_at,
                   role, status, access_enabled, permissions
            FROM users
            WHERE email = ? COLLATE NOCASE OR phone = ?
        """, (normalize_email(identifier) or identifier.lower(),
              normalize_phone(identifier) or identifier)).fetchone()

    if user and check_password_hash(user["password_hash"], password):
        try:
            permissions = json.loads(user["permissions"])
        except ValueError:
            permissions = []
        if not isinstance(permissions, list):
            permissions = []
        return {
            "id": user["id"],
            "full_name": user["full_name"],
            "email": user["email"],
            "phone": user["phone"],
            "created_at": user["created_at"],
            "role": user["role"],
            "status": user["status"],
            "access_enabled": bool(user["access_enabled"]),
            "permissions": permissions,
        }

    return None


def update_user_profile(user_id, data, current_password=None):
    with get_connection() as conn:
        user = conn.execute(
            "SELECT full_name, email, phone, password_hash FROM users "
            "WHERE id = ?",
            (user_id,),
        ).fetchone()
        if not user:
            return False, "Account not found."

        full_name = data.get("full_name", user["full_name"])
        email = data.get("email", user["email"])
        phone = data.get("phone", user["phone"])
        if not isinstance(full_name, str):
            return False, "Enter a valid full name."
        full_name = full_name.strip()
        if not full_name or len(full_name) > 120 or any(
            ord(character) < 32 for character in full_name
        ):
            return False, "Enter a valid full name (1–120 characters)."
        email = normalize_email(email)
        if not email:
            return False, "Enter a valid email address."
        phone = normalize_phone(phone)
        if not phone:
            return False, "Enter a valid phone number."

        password = data.get("password")
        confirm_password = data.get("confirm_password")
        new_password_hash = None
        if password is not None or confirm_password is not None:
            if not isinstance(current_password, str) or not check_password_hash(
                user["password_hash"], current_password
            ):
                return False, "Enter your current password to change it."
            if not validate_password(password):
                return False, "Password must contain 12–128 characters."
            if password != confirm_password:
                return False, "Passwords do not match."
            new_password_hash = generate_password_hash(password)

        try:
            if new_password_hash:
                conn.execute("""
                    UPDATE users
                    SET full_name = ?, email = ?, phone = ?, password_hash = ?
                    WHERE id = ?
                """, (
                    full_name, email, phone, new_password_hash, user_id
                ))
            else:
                conn.execute("""
                    UPDATE users
                    SET full_name = ?, email = ?, phone = ?
                    WHERE id = ?
                """, (full_name, email, phone, user_id))
        except sqlite3.IntegrityError:
            return False, "Email address or phone number is already registered."
    return True, "Profile updated successfully."


def reset_email_configuration():
    host = os.environ.get("CLIMATERISK_SMTP_HOST", "").strip()
    username = os.environ.get("CLIMATERISK_SMTP_USER", "").strip()
    password = os.environ.get("CLIMATERISK_SMTP_PASSWORD", "")
    sender = os.environ.get("CLIMATERISK_SMTP_FROM", "").strip()
    port_value = os.environ.get("CLIMATERISK_SMTP_PORT", "587").strip()
    if not all((host, username, password, sender)):
        raise ResetEmailNotConfigured(
            "Password reset email is not configured. Set "
            "CLIMATERISK_SMTP_HOST, CLIMATERISK_SMTP_PORT, "
            "CLIMATERISK_SMTP_USER, CLIMATERISK_SMTP_PASSWORD, and "
            "CLIMATERISK_SMTP_FROM."
        )
    try:
        port = int(port_value)
    except ValueError as error:
        raise ResetEmailNotConfigured(
            "CLIMATERISK_SMTP_PORT must be a valid port number."
        ) from error
    if not 1 <= port <= 65535:
        raise ResetEmailNotConfigured(
            "CLIMATERISK_SMTP_PORT must be between 1 and 65535."
        )
    return host, port, username, password, sender


def send_password_reset_email(recipient, reset_url):
    host, port, username, password, sender = reset_email_configuration()
    message = EmailMessage()
    message["Subject"] = "Reset your ClimateRisk AI password"
    message["From"] = sender
    message["To"] = recipient
    message.set_content(
        "Use this one-time link within 60 minutes to reset your ClimateRisk "
        "AI password:\n\n{}\n\nIf you did not request this, ignore this "
        "message.".format(reset_url)
    )

    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=15) as server:
            server.login(username, password)
            server.send_message(message)
    else:
        with smtplib.SMTP(host, port, timeout=15) as server:
            server.ehlo()
            server.starttls()
            server.ehlo()
            server.login(username, password)
            server.send_message(message)


def create_password_reset_token(email):
    normalized_email = normalize_email(email)
    if not normalized_email:
        return None

    now = int(time.time())
    with get_connection() as conn:
        user = conn.execute(
            "SELECT id, email FROM users WHERE email = ? COLLATE NOCASE",
            (normalized_email,),
        ).fetchone()
        if not user:
            return None

        recent = conn.execute(
            "SELECT created_at FROM password_reset_tokens "
            "WHERE user_id = ? AND created_at > ?",
            (user["id"], now - RESET_REQUEST_COOLDOWN_SECONDS),
        ).fetchone()
        if recent:
            return None

        conn.execute(
            "DELETE FROM password_reset_tokens WHERE user_id = ?",
            (user["id"],),
        )
        token = secrets.token_urlsafe(32)
        conn.execute(
            "INSERT INTO password_reset_tokens "
            "(token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
            (sha256(token.encode("utf-8")).hexdigest(), user["id"], now,
             now + RESET_TOKEN_LIFETIME_SECONDS),
        )
    return user["email"], token


def discard_password_reset_token(token):
    if not isinstance(token, str):
        return
    token_hash = sha256(token.encode("utf-8")).hexdigest()
    with get_connection() as conn:
        conn.execute(
            "DELETE FROM password_reset_tokens WHERE token_hash = ?",
            (token_hash,),
        )


def reset_password(token, password, confirm_password):
    if not isinstance(token, str) or not 32 <= len(token) <= 200:
        return False, "This password reset link is invalid or expired."
    if not validate_password(password):
        return False, "Password must contain 12–128 characters."
    if password != confirm_password:
        return False, "Passwords do not match."

    token_hash = sha256(token.encode("utf-8")).hexdigest()
    now = int(time.time())
    with get_connection() as conn:
        reset = conn.execute(
            "SELECT user_id FROM password_reset_tokens "
            "WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?",
            (token_hash, now),
        ).fetchone()
        if not reset:
            return False, "This password reset link is invalid or expired."
        password_hash = generate_password_hash(password)
        conn.execute(
            "UPDATE users SET password_hash = ? WHERE id = ?",
            (password_hash, reset["user_id"]),
        )
        conn.execute(
            "DELETE FROM password_reset_tokens WHERE user_id = ?",
            (reset["user_id"],),
        )
        conn.execute(
            "DELETE FROM server_sessions WHERE user_id = ?",
            (reset["user_id"],),
        )
    return True, "Password reset successfully. Please sign in."
