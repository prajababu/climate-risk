import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qs, urlsplit


BACKEND_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_DIR))

import auth


class AuthenticationFlowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp_directory = tempfile.TemporaryDirectory()
        cls.database_patch = mock.patch.object(
            auth,
            "DB_PATH",
            Path(cls.temp_directory.name) / "test_users.db",
        )
        cls.database_patch.start()
        cls.secret_patch = mock.patch.dict(
            os.environ,
            {"CLIMATERISK_SECRET_KEY": "test-only-random-secret-key-1234567890"},
        )
        cls.secret_patch.start()
        import app as climate_app

        cls.climate_app = climate_app
        cls.climate_app.init_auth_db()

    @classmethod
    def tearDownClass(cls):
        cls.secret_patch.stop()
        cls.database_patch.stop()
        cls.temp_directory.cleanup()

    def setUp(self):
        self.client = self.climate_app.app.test_client()
        self.user = {
            "full_name": "Climate Test User",
            "email": "climate-test@example.com",
            "phone": "+14155550123",
            "password": "RainfallSecurePass123",
            "confirm_password": "RainfallSecurePass123",
        }
        with auth.get_connection() as conn:
            conn.execute("DELETE FROM audit_logs")
            conn.execute("DELETE FROM login_history")
            conn.execute("DELETE FROM system_events")
            conn.execute("DELETE FROM server_sessions")
            conn.execute("DELETE FROM password_reset_tokens")
            conn.execute("DELETE FROM users")
        self.admin = {
            "full_name": "Climate Admin",
            "email": "climate-admin@example.com",
            "phone": "+14155550124",
            "password": "ClimateAdminSecurePass123",
        }
        created, message = auth.create_admin_user(
            self.admin["full_name"],
            self.admin["email"],
            self.admin["phone"],
            self.admin["password"],
            self.admin["password"],
        )
        self.assertTrue(created, message)

    def api_post(self, path, json=None, headers=None):
        token = self.client.get("/api/auth/csrf").get_json()["csrf_token"]
        request_headers = dict(headers or {})
        request_headers["X-CSRF-Token"] = token
        return self.client.post(
            path,
            json=json,
            headers=request_headers,
        )

    def api_put(self, path, json=None, headers=None):
        token = self.client.get("/api/auth/csrf").get_json()["csrf_token"]
        request_headers = dict(headers or {})
        request_headers["X-CSRF-Token"] = token
        return self.client.put(
            path,
            json=json,
            headers=request_headers,
        )

    def api_delete(self, path, headers=None):
        token = self.client.get("/api/auth/csrf").get_json()["csrf_token"]
        request_headers = dict(headers or {})
        request_headers["X-CSRF-Token"] = token
        return self.client.delete(path, headers=request_headers)

    def approve_registered_user(self):
        with auth.get_connection() as conn:
            user = conn.execute(
                "SELECT id FROM users WHERE email = ?",
                (self.user["email"],),
            ).fetchone()
        self.assertIsNotNone(user)
        self.assertEqual(
            self.login(self.admin["email"], self.admin["password"]).status_code,
            200,
        )
        response = self.api_post(
            "/api/admin/users/{}/approve".format(user["id"]),
            json={},
        )
        self.assertEqual(response.status_code, 200, response.get_json())
        self.assertEqual(self.api_post("/api/auth/logout").status_code, 200)
        return user["id"]

    def register(self):
        return self.api_post("/api/auth/signup", json=self.user)

    def login(self, identifier, password=None):
        return self.api_post(
            "/api/auth/login",
            json={
                "identifier": identifier,
                "password": password or self.user["password"],
            },
        )

    def test_registration_hashes_password_and_rejects_duplicate_email_and_phone(self):
        response = self.register()
        self.assertEqual(response.status_code, 201)
        with auth.get_connection() as conn:
            record = conn.execute(
                "SELECT password_hash, status, role FROM users WHERE email = ?",
                (self.user["email"],),
            ).fetchone()
        self.assertNotEqual(record["password_hash"], self.user["password"])
        self.assertEqual(record["status"], "pending")
        self.assertEqual(record["role"], "user")
        self.assertIn("Admin approval", response.get_json()["message"])
        self.assertTrue(
            auth.check_password_hash(
                record["password_hash"],
                self.user["password"],
            )
        )

        duplicate_email = dict(
            self.user,
            email="CLIMATE-TEST@example.com",
            phone="+14155550124",
        )
        response = self.api_post("/api/auth/signup", json=duplicate_email)
        self.assertEqual(response.status_code, 409)

        duplicate_phone = dict(
            self.user,
            email="another@example.com",
            phone="+1 415-555-0123",
        )
        response = self.api_post("/api/auth/signup", json=duplicate_phone)
        self.assertEqual(response.status_code, 409)

    def test_registration_rejects_mismatched_confirmation(self):
        mismatched = dict(self.user, confirm_password="DifferentPassword123")
        response = self.api_post("/api/auth/signup", json=mismatched)
        self.assertEqual(response.status_code, 400)
        self.assertIn("do not match", response.get_json()["message"])

    def test_login_accepts_email_and_phone_and_rejects_wrong_password(self):
        self.assertEqual(self.register().status_code, 201)
        pending_response = self.login(self.user["email"])
        self.assertEqual(pending_response.status_code, 403)
        self.assertEqual(
            pending_response.get_json()["message"],
            "Your account is waiting for Admin approval.",
        )
        self.approve_registered_user()
        user_login = self.login(self.user["email"])
        self.assertEqual(
            user_login.status_code,
            200,
            user_login.get_json(),
        )
        self.api_post("/api/auth/logout")
        self.assertEqual(
            self.login("+1 415-555-0123").status_code,
            200,
        )
        self.api_post("/api/auth/logout")
        self.assertEqual(
            self.login(self.user["email"], "IncorrectPassword123").status_code,
            401,
        )

    def test_profile_requires_session_and_logout_clears_it(self):
        self.assertEqual(
            self.client.get("/api/auth/profile").status_code,
            401,
        )
        self.assertEqual(self.register().status_code, 201)
        self.approve_registered_user()
        login_response = self.login(self.user["email"])
        self.assertEqual(login_response.status_code, 200)
        session_cookie = login_response.headers.get("Set-Cookie", "")
        self.assertIn("HttpOnly", session_cookie)
        self.assertIn("SameSite=Lax", session_cookie)

        profile_response = self.client.get("/api/auth/profile")
        self.assertEqual(profile_response.status_code, 200)
        profile = profile_response.get_json()["user"]
        self.assertEqual(
            set(profile),
            {
                "full_name", "email", "phone", "created_at", "role",
                "status", "access_enabled", "permissions",
            },
        )

        self.assertEqual(
            self.api_post("/api/auth/logout").status_code,
            200,
        )
        self.assertEqual(
            self.client.get("/api/auth/profile").status_code,
            401,
        )

    def test_auth_cors_allows_local_frontend_but_not_untrusted_origins(self):
        local_response = self.client.options(
            "/api/auth/login",
            headers={
                "Origin": "http://127.0.0.1:5500",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        self.assertEqual(
            local_response.headers.get("Access-Control-Allow-Origin"),
            "http://127.0.0.1:5500",
        )
        self.assertEqual(
            local_response.headers.get("Access-Control-Allow-Credentials"),
            "true",
        )

        untrusted_response = self.client.options(
            "/api/auth/login",
            headers={"Origin": "https://untrusted.example"},
        )
        self.assertIsNone(
            untrusted_response.headers.get("Access-Control-Allow-Origin")
        )

    def test_admin_approval_and_admin_only_api(self):
        self.assertEqual(self.register().status_code, 201)
        user_id = self.approve_registered_user()
        self.assertEqual(self.login(self.user["email"]).status_code, 200)
        self.assertEqual(
            self.client.get("/api/admin/summary").status_code,
            403,
        )
        climate_response = self.api_post("/api/climate-risk", json={})
        self.assertEqual(climate_response.status_code, 400)
        self.api_post("/api/auth/logout")

        self.assertEqual(
            self.login(self.admin["email"], self.admin["password"]).status_code,
            200,
        )
        summary = self.client.get("/api/admin/summary")
        self.assertEqual(summary.status_code, 200)
        self.assertEqual(summary.get_json()["users"]["approved"], 1)
        users = self.client.get("/api/admin/users?q=Climate+Test")
        self.assertEqual(users.status_code, 200)
        self.assertEqual(users.get_json()["users"][0]["id"], user_id)
        self.assertEqual(
            self.client.get("/api/admin/login-history").status_code,
            200,
        )
        self.assertEqual(
            self.client.get("/api/admin/audit-logs").status_code,
            200,
        )
        self.assertEqual(
            self.client.get("/api/admin/system").status_code,
            200,
        )

    def test_admin_feature_permissions_are_enforced_by_apis(self):
        self.assertEqual(self.register().status_code, 201)
        user_id = self.approve_registered_user()
        self.assertEqual(
            self.login(self.admin["email"], self.admin["password"]).status_code,
            200,
        )
        permissions_response = self.api_put(
            "/api/admin/users/{}/permissions".format(user_id),
            json={"permissions": ["dashboard"]},
        )
        self.assertEqual(permissions_response.status_code, 200)
        invalid_permissions = self.api_put(
            "/api/admin/users/{}/permissions".format(user_id),
            json={"permissions": ["not-a-feature"]},
        )
        self.assertEqual(invalid_permissions.status_code, 400)
        self.api_post("/api/auth/logout")

        self.assertEqual(self.login(self.user["email"]).status_code, 200)
        self.assertEqual(self.client.get("/api/geocode").status_code, 403)
        climate_response = self.api_post(
            "/api/climate-risk",
            json={},
            headers={"X-ClimateRisk-Feature": "risk-prediction"},
        )
        self.assertEqual(climate_response.status_code, 403)

    def test_blocking_revokes_existing_session_and_protects_climate_api(self):
        self.assertEqual(self.register().status_code, 201)
        user_id = self.approve_registered_user()

        user_client = self.climate_app.app.test_client()
        token = user_client.get("/api/auth/csrf").get_json()["csrf_token"]
        login_response = user_client.post(
            "/api/auth/login",
            json={
                "identifier": self.user["email"],
                "password": self.user["password"],
            },
            headers={"X-CSRF-Token": token},
        )
        self.assertEqual(login_response.status_code, 200)
        self.assertEqual(user_client.get("/api/auth/profile").status_code, 200)

        self.assertEqual(
            self.login(self.admin["email"], self.admin["password"]).status_code,
            200,
        )
        block_response = self.api_post(
            "/api/admin/users/{}/block".format(user_id),
            json={},
        )
        self.assertEqual(block_response.status_code, 200)
        self.assertEqual(
            user_client.get("/api/auth/profile").status_code,
            401,
        )
        token = user_client.get("/api/auth/csrf").get_json()["csrf_token"]
        climate_response = user_client.post(
            "/api/climate-risk",
            json={},
            headers={
                "X-CSRF-Token": token,
                "X-ClimateRisk-Feature": "risk-prediction",
            },
        )
        self.assertEqual(climate_response.status_code, 401)
        unblock_response = self.api_post(
            "/api/admin/users/{}/unblock".format(user_id),
            json={},
        )
        self.assertEqual(unblock_response.status_code, 200)
        token = user_client.get("/api/auth/csrf").get_json()["csrf_token"]
        login_response = user_client.post(
            "/api/auth/login",
            json={
                "identifier": self.user["email"],
                "password": self.user["password"],
            },
            headers={"X-CSRF-Token": token},
        )
        self.assertEqual(login_response.status_code, 200)

    def test_rejected_user_cannot_log_in_or_use_protected_apis(self):
        self.assertEqual(self.register().status_code, 201)
        with auth.get_connection() as conn:
            user = conn.execute(
                "SELECT id FROM users WHERE email = ?",
                (self.user["email"],),
            ).fetchone()
        self.assertEqual(
            self.login(self.admin["email"], self.admin["password"]).status_code,
            200,
        )
        response = self.api_post(
            "/api/admin/users/{}/reject".format(user["id"]),
            json={},
        )
        self.assertEqual(response.status_code, 200)
        self.api_post("/api/auth/logout")
        denied = self.login(self.user["email"])
        self.assertEqual(denied.status_code, 403)
        self.assertEqual(denied.get_json()["status"], "rejected")

    def test_csrf_is_required_and_session_expires_server_side(self):
        raw_response = self.client.post("/api/auth/signup", json=self.user)
        self.assertEqual(raw_response.status_code, 403)
        self.assertEqual(self.register().status_code, 201)
        user_id = self.approve_registered_user()
        self.assertEqual(self.login(self.user["email"]).status_code, 200)

        with auth.get_connection() as conn:
            conn.execute(
                "UPDATE server_sessions SET expires_at = 0 WHERE user_id = ?",
                (user_id,),
            )
        self.assertEqual(
            self.client.get("/api/auth/profile").status_code,
            401,
        )

    def test_profile_update_changes_password_and_keeps_hash_private(self):
        self.assertEqual(self.register().status_code, 201)
        self.approve_registered_user()
        self.assertEqual(self.login(self.user["email"]).status_code, 200)
        new_password = "UpdatedClimatePassword987"
        response = self.api_put(
            "/api/auth/profile",
            json={
                "full_name": "Updated Climate User",
                "email": "updated-climate@example.com",
                "phone": "+14155550129",
                "current_password": self.user["password"],
                "password": new_password,
                "confirm_password": new_password,
            },
        )
        self.assertEqual(response.status_code, 200, response.get_json())
        self.assertNotIn("password_hash", response.get_json()["user"])
        self.assertEqual(
            self.client.get("/api/auth/profile").get_json()["user"]["email"],
            "updated-climate@example.com",
        )
        self.api_post("/api/auth/logout")
        self.assertEqual(
            self.login("updated-climate@example.com", new_password).status_code,
            200,
        )

    def test_admin_setup_is_single_and_public_signup_cannot_assign_admin(self):
        created, message = auth.create_admin_user(
            "Second Admin",
            "second-admin@example.com",
            "+14155550125",
            "AnotherSecureAdminPassword123",
            "AnotherSecureAdminPassword123",
        )
        self.assertFalse(created)
        self.assertIn("already been configured", message)

        with auth.get_connection() as conn:
            conn.execute("DELETE FROM users")
        runner = self.climate_app.app.test_cli_runner()
        setup_result = runner.invoke(
            args=["setup-admin"],
            input=(
                "CLI Climate Admin\n"
                "cli-admin@example.com\n"
                "+14155550126\n"
                "CliAdminSecurePassword123\n"
                "CliAdminSecurePassword123\n"
            ),
        )
        self.assertEqual(setup_result.exit_code, 0, setup_result.output)
        self.assertNotIn("CliAdminSecurePassword123", setup_result.output)
        with auth.get_connection() as conn:
            admin_count = conn.execute(
                "SELECT COUNT(*) FROM users WHERE role = 'admin'"
            ).fetchone()[0]
        self.assertEqual(admin_count, 1)

        self.assertEqual(self.register().status_code, 201)
        with auth.get_connection() as conn:
            user = conn.execute(
                "SELECT role, status FROM users WHERE email = ?",
                (self.user["email"],),
            ).fetchone()
        self.assertEqual(user["role"], "user")
        self.assertEqual(user["status"], "pending")

    def test_production_session_secret_uses_documented_variable(self):
        expected_secret = "test-production-secret-key-at-least-32-chars"
        with mock.patch.dict(
            os.environ,
            {
                "CLIMATERISK_ENV": "production",
                "CLIMATERISK_SECRET_KEY": expected_secret,
                "CLIMATERISK_COOKIE_SECURE": "true",
            },
            clear=True,
        ):
            self.assertEqual(
                self.climate_app.get_session_secret(),
                expected_secret,
            )

    def test_production_session_secret_must_come_from_environment(self):
        with mock.patch.dict(
            os.environ,
            {"CLIMATERISK_ENV": "production"},
            clear=True,
        ):
            with self.assertRaises(RuntimeError):
                self.climate_app.get_session_secret()

    def test_password_reset_requires_smtp_configuration(self):
        smtp_keys = (
            "CLIMATERISK_SMTP_HOST",
            "CLIMATERISK_SMTP_USER",
            "CLIMATERISK_SMTP_PASSWORD",
            "CLIMATERISK_SMTP_FROM",
        )
        with mock.patch.dict(os.environ, {}, clear=False):
            for key in smtp_keys:
                os.environ.pop(key, None)
            response = self.api_post(
                "/api/auth/forgot-password",
                json={"email": self.user["email"]},
            )
        self.assertEqual(response.status_code, 503)
        self.assertIn("SMTP", response.get_json()["message"])

    def test_admin_password_reset_sends_a_single_use_email_link(self):
        self.assertEqual(self.register().status_code, 201)
        user_id = self.approve_registered_user()
        self.assertEqual(
            self.login(self.admin["email"], self.admin["password"]).status_code,
            200,
        )
        sent_links = []
        smtp_environment = {
            "CLIMATERISK_SMTP_HOST": "smtp.example.test",
            "CLIMATERISK_SMTP_PORT": "587",
            "CLIMATERISK_SMTP_USER": "mailer",
            "CLIMATERISK_SMTP_PASSWORD": "test-secret",
            "CLIMATERISK_SMTP_FROM": "no-reply@example.test",
            "CLIMATERISK_PUBLIC_BASE_URL": "https://climaterisk.example.test",
        }
        with mock.patch.dict(os.environ, smtp_environment):
            with mock.patch.object(
                self.climate_app,
                "send_password_reset_email",
                side_effect=lambda email, link: sent_links.append((email, link)),
            ):
                response = self.api_post(
                    "/api/admin/users/{}/password-reset".format(user_id),
                    json={},
                )
        self.assertEqual(response.status_code, 202, response.get_json())
        self.assertEqual(sent_links[0][0], self.user["email"])
        token = parse_qs(
            urlsplit(sent_links[0][1]).fragment
        )["reset_token"][0]
        token_hash = auth.sha256(token.encode("utf-8")).hexdigest()
        with auth.get_connection() as conn:
            stored_token = conn.execute(
                "SELECT token_hash FROM password_reset_tokens "
                "WHERE user_id = ?",
                (user_id,),
            ).fetchone()
        self.assertEqual(stored_token["token_hash"], token_hash)

    def test_password_reset_link_is_one_time_and_changes_password(self):
        self.assertEqual(self.register().status_code, 201)
        self.approve_registered_user()
        self.assertEqual(self.login(self.user["email"]).status_code, 200)
        sent_links = []
        smtp_environment = {
            "CLIMATERISK_SMTP_HOST": "smtp.example.test",
            "CLIMATERISK_SMTP_PORT": "587",
            "CLIMATERISK_SMTP_USER": "mailer",
            "CLIMATERISK_SMTP_PASSWORD": "test-secret",
            "CLIMATERISK_SMTP_FROM": "no-reply@example.test",
        }
        with mock.patch.dict(os.environ, smtp_environment):
            with mock.patch.object(
                self.climate_app,
                "send_password_reset_email",
                side_effect=lambda email, link: sent_links.append(link),
            ):
                response = self.api_post(
                    "/api/auth/forgot-password",
                    json={"email": self.user["email"]},
                )
        self.assertEqual(response.status_code, 202)
        self.assertEqual(len(sent_links), 1)
        token = parse_qs(urlsplit(sent_links[0]).fragment)["reset_token"][0]

        new_password = "NewClimatePassword456"
        response = self.api_post(
            "/api/auth/reset-password",
            json={
                "token": token,
                "password": new_password,
                "confirm_password": new_password,
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self.client.get("/api/auth/profile").status_code,
            401,
        )
        self.assertEqual(
            self.api_post(
                "/api/auth/reset-password",
                json={
                    "token": token,
                    "password": new_password,
                    "confirm_password": new_password,
                },
            ).status_code,
            400,
        )
        self.assertEqual(
            self.login(self.user["email"], self.user["password"]).status_code,
            401,
        )
        self.assertEqual(
            self.login(self.user["email"], new_password).status_code,
            200,
        )


if __name__ == "__main__":
    unittest.main()
