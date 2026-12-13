"""Production hardening: branding, client IP, storage, Sentry, admin 2FA, health check, deploy checks."""
import importlib
import io
import os
import secrets
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qs, urlparse

import boto3
import sentry_sdk
from django.conf import settings
from django.contrib import admin
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import CommandError, call_command
from django.db import OperationalError
from django.test import RequestFactory, TestCase, override_settings
from django.urls import clear_url_caches, reverse
from django_otp.oath import TOTP
from django_otp.plugins.otp_totp.models import TOTPDevice

try:  # dev-only dependency; absent from the production image
    from moto import mock_aws
except ImportError:
    mock_aws = None

from apps.accounts.models import User
from apps.ats.services import store_resume
from apps.web.ratelimit import client_ip
from config import urls as config_urls
from config.sentry import init_sentry

FIX = Path(__file__).parent / "fixtures"


class BrandingTests(TestCase):
    def test_brand_comes_from_settings(self):
        self.assertEqual(admin.site.site_header, f"{settings.BRAND_NAME} administration")

    def test_password_reset_email_uses_brand(self):
        User.objects.create_user("seeker@example.com", "S3cure-pass!", account_type=User.CANDIDATE)
        self.client.post(reverse("accounts:password_reset"), {"email": "seeker@example.com"})
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn(settings.BRAND_NAME, mail.outbox[0].subject)
        self.assertIn(settings.BRAND_NAME, mail.outbox[0].body.splitlines()[-1])


class ClientIpTests(TestCase):
    def ip(self, **meta):
        return client_ip(RequestFactory().get("/", REMOTE_ADDR="10.0.0.2", **meta))

    def test_one_proxy_takes_right_most_entry(self):
        # The client sent a fake 6.6.6.6; the proxy appended the real address.
        self.assertEqual(self.ip(HTTP_X_FORWARDED_FOR="6.6.6.6, 203.0.113.7"), "203.0.113.7")
        self.assertEqual(self.ip(HTTP_X_FORWARDED_FOR="203.0.113.7"), "203.0.113.7")

    def test_no_header_uses_remote_addr(self):
        self.assertEqual(self.ip(), "10.0.0.2")
        self.assertEqual(self.ip(HTTP_X_FORWARDED_FOR=" , "), "10.0.0.2")

    @override_settings(TRUSTED_PROXY_COUNT=2)
    def test_two_proxies(self):
        self.assertEqual(self.ip(HTTP_X_FORWARDED_FOR="6.6.6.6, 203.0.113.7, 172.18.0.5"), "203.0.113.7")
        self.assertEqual(self.ip(HTTP_X_FORWARDED_FOR="203.0.113.7"), "10.0.0.2")  # fewer hops than proxies

    @override_settings(TRUSTED_PROXY_COUNT=0)
    def test_zero_proxies_ignores_header(self):
        self.assertEqual(self.ip(HTTP_X_FORWARDED_FOR="6.6.6.6"), "10.0.0.2")

    @override_settings(TRUST_CLOUDFLARE=True)
    def test_cloudflare_header(self):
        self.assertEqual(self.ip(HTTP_CF_CONNECTING_IP="203.0.113.7", HTTP_X_FORWARDED_FOR="6.6.6.6"), "203.0.113.7")
        self.assertEqual(self.ip(HTTP_X_FORWARDED_FOR="6.6.6.6"), "10.0.0.2")

    def test_cloudflare_header_ignored_when_not_trusted(self):
        self.assertEqual(self.ip(HTTP_CF_CONNECTING_IP="6.6.6.6"), "10.0.0.2")


S3_OPTIONS = {"bucket_name": "ats-test-media", "region_name": "ap-south-1", "location": "media", "default_acl": None,
              "file_overwrite": False, "querystring_auth": True, "querystring_expire": 300,
              "signature_version": "s3v4", "addressing_style": "virtual"}
S3_STORAGES = {**settings.STORAGES, "default": {"BACKEND": "storages.backends.s3.S3Storage", "OPTIONS": S3_OPTIONS}}
FAKE_AWS_ENV = {"AWS_ACCESS_KEY_ID": "testing", "AWS_SECRET_ACCESS_KEY": "testing", "AWS_SESSION_TOKEN": "testing",
                "AWS_DEFAULT_REGION": "ap-south-1"}


@unittest.skipIf(mock_aws is None, "moto not installed (pip install -r requirements-dev.txt)")
@override_settings(STORAGES=S3_STORAGES)
class S3MediaTests(TestCase):
    """Private S3 storage, faked with moto: uploads land under media/, downloads are signed redirects."""

    def setUp(self):
        env = mock.patch.dict(os.environ, FAKE_AWS_ENV)
        env.start()
        self.addCleanup(env.stop)
        aws = mock_aws()
        aws.start()
        self.addCleanup(aws.stop)
        self.s3 = boto3.client("s3", region_name="ap-south-1")
        self.s3.create_bucket(Bucket="ats-test-media",
                              CreateBucketConfiguration={"LocationConstraint": "ap-south-1"})
        self.candidate = User.objects.create_user("seeker@example.com", "S3cure-pass!", account_type=User.CANDIDATE)
        upload = SimpleUploadedFile("My CV.txt", (FIX / "resume_strong.txt").read_bytes(), content_type="text/plain")
        self.resume = store_resume(upload, owner=self.candidate)

    def test_upload_is_private_object_under_prefix(self):
        key = self.resume.file.name
        self.assertTrue(key.startswith("resumes/"))
        obj = self.s3.head_object(Bucket="ats-test-media", Key=f"media/{key}")
        self.assertEqual(obj["ContentLength"], self.resume.size)
        grants = self.s3.get_object_acl(Bucket="ats-test-media", Key=f"media/{key}")["Grants"]
        self.assertFalse([g for g in grants if "URI" in g["Grantee"]])  # no AllUsers / AuthenticatedUsers grant
        self.assertTrue(self.resume.text)  # extracted from the uploaded bytes

    def test_download_redirects_to_signed_url(self):
        self.client.force_login(self.candidate)
        r = self.client.get(reverse("ats:resume_download", args=[self.resume.pk]))
        self.assertEqual(r.status_code, 302)
        url = urlparse(r["Location"])
        query = parse_qs(url.query)
        self.assertEqual(url.hostname, "ats-test-media.s3.ap-south-1.amazonaws.com")
        self.assertEqual(url.path, f"/media/{self.resume.file.name}")
        self.assertIn("X-Amz-Signature", query)
        self.assertEqual(query["X-Amz-Expires"], ["300"])
        self.assertEqual(query["response-content-disposition"], ['attachment; filename="My CV.txt"'])
        self.assertEqual(r["Cache-Control"], "private, no-store")

    def test_permission_checked_before_redirect(self):
        other = User.objects.create_user("other@example.com", "S3cure-pass!", account_type=User.CANDIDATE)
        self.client.force_login(other)
        self.assertEqual(self.client.get(reverse("ats:resume_download", args=[self.resume.pk])).status_code, 404)


class LocalMediaTests(TestCase):
    def test_local_disk_streams_file(self):
        with tempfile.TemporaryDirectory() as media, override_settings(MEDIA_ROOT=media):
            candidate = User.objects.create_user("seeker@example.com", "S3cure-pass!", account_type=User.CANDIDATE)
            resume = store_resume(SimpleUploadedFile("cv.txt", (FIX / "resume_strong.txt").read_bytes()),
                                  owner=candidate)
            self.client.force_login(candidate)
            r = self.client.get(reverse("ats:resume_download", args=[resume.pk]))
            self.assertEqual(r.status_code, 200)
            self.assertIn('attachment; filename="cv.txt"', r["Content-Disposition"])
            self.assertEqual(b"".join(r.streaming_content), (FIX / "resume_strong.txt").read_bytes())


class SentryTests(TestCase):
    def tearDown(self):
        sentry_sdk.get_global_scope().set_client(None)

    def test_off_without_dsn(self):
        self.assertFalse(init_sentry(""))
        self.assertFalse(sentry_sdk.get_client().is_active())

    def test_on_with_dsn_and_no_personal_data(self):
        # A real init (no network until an event is sent), so unknown or renamed options fail here.
        self.assertTrue(init_sentry("https://key@o0.ingest.sentry.io/1", environment="staging",
                                    traces_sample_rate=0.1))
        client = sentry_sdk.get_client()
        self.assertTrue(client.is_active())
        self.assertEqual(client.options["environment"], "staging")
        self.assertEqual(client.options["traces_sample_rate"], 0.1)
        collected = client.options["data_collection"]
        self.assertFalse(collected["user_info"])
        self.assertFalse(collected["stack_frame_variables"])
        self.assertFalse(collected["database_query_data"])
        self.assertEqual(collected["http_bodies"], [])
        self.assertEqual(collected["cookies"]["mode"], "off")
        self.assertEqual(collected["url_query_params"]["mode"], "off")
        self.assertIn("django", client.integrations)
        self.assertIn("celery", client.integrations)


class AdminTwoFactorTests(TestCase):
    def setUp(self):
        self.staff = User.objects.create_superuser("admin@example.com", "S3cure-pass!")
        self.login_url = reverse("admin:login")

    def token(self, device):
        return TOTP(device.bin_key, device.step, device.t0, device.digits, device.drift).token()

    def test_password_alone_is_refused(self):
        TOTPDevice.objects.create(user=self.staff, name="phone", confirmed=True)
        r = self.client.post(self.login_url, {"username": "admin@example.com", "password": "S3cure-pass!",
                                              "next": reverse("admin:index")})
        self.assertEqual(r.status_code, 200)  # form shown again
        self.assertEqual(self.client.get(reverse("admin:index")).status_code, 302)  # still sent to login

    def test_password_and_valid_code_logs_in(self):
        device = TOTPDevice.objects.create(user=self.staff, name="phone", confirmed=True)
        r = self.client.post(self.login_url, {"username": "admin@example.com", "password": "S3cure-pass!",
                                              "otp_device": device.persistent_id, "otp_token": self.token(device),
                                              "next": reverse("admin:index")})
        self.assertRedirects(r, reverse("admin:index"))
        self.assertEqual(self.client.get(reverse("admin:index")).status_code, 200)

    def test_logged_in_staff_without_otp_cannot_open_admin(self):
        self.client.force_login(self.staff)
        self.assertEqual(self.client.get(reverse("admin:index")).status_code, 302)

    def test_wrong_code_is_refused(self):
        device = TOTPDevice.objects.create(user=self.staff, name="phone", confirmed=True)
        bad = f"{(int(self.token(device)) + 1) % 1_000_000:06d}"
        self.client.post(self.login_url, {"username": "admin@example.com", "password": "S3cure-pass!",
                                          "otp_device": device.persistent_id, "otp_token": bad})
        self.assertEqual(self.client.get(reverse("admin:index")).status_code, 302)


class AdminUrlTests(TestCase):
    def tearDown(self):
        importlib.reload(config_urls)
        clear_url_caches()

    def load_urls(self, admin_url):
        with override_settings(ADMIN_URL=admin_url):
            importlib.reload(config_urls)
        clear_url_caches()

    def test_admin_path_from_settings(self):
        self.load_urls("manage-7f3k9/")
        self.assertEqual(reverse("admin:index"), "/manage-7f3k9/")
        self.assertEqual(self.client.get("/manage-7f3k9/").status_code, 302)  # to its login page
        self.assertEqual(self.client.get("/admin/").status_code, 404)

    def test_default_admin_path(self):
        self.assertEqual(reverse("admin:index"), "/admin/")


class TotpEnrollCommandTests(TestCase):
    def run_command(self, *args):
        out = io.StringIO()
        call_command("totp_enroll", *args, stdout=out)
        return out.getvalue()

    def test_creates_confirmed_device_and_prints_link(self):
        staff = User.objects.create_superuser("admin@example.com", "S3cure-pass!")
        out = self.run_command("ADMIN@example.com")
        device = TOTPDevice.objects.get(user=staff)
        self.assertTrue(device.confirmed)
        self.assertIn(device.config_url, out)
        self.assertIn(f"issuer={settings.BRAND_NAME.replace(' ', '%20')}", device.config_url)

    def test_refuses_non_staff_and_duplicates(self):
        User.objects.create_user("seeker@example.com", "S3cure-pass!", account_type=User.CANDIDATE)
        with self.assertRaisesMessage(CommandError, "not a staff user"):
            self.run_command("seeker@example.com")
        with self.assertRaisesMessage(CommandError, "No user"):
            self.run_command("nobody@example.com")
        User.objects.create_superuser("admin@example.com", "S3cure-pass!")
        self.run_command("admin@example.com")
        with self.assertRaisesMessage(CommandError, "--replace"):
            self.run_command("admin@example.com")
        self.run_command("admin@example.com", "--replace")
        self.assertEqual(TOTPDevice.objects.filter(user__email="admin@example.com").count(), 1)


class HealthzTests(TestCase):
    def test_db_ok_redis_skipped_without_redis(self):
        r = self.client.get("/healthz")
        self.assertEqual((r.status_code, r.json()), (200, {"ok": True, "db": "ok", "redis": "skipped"}))

    @override_settings(REDIS_URL="redis://redis:6379/0")
    def test_redis_round_trip(self):
        r = self.client.get("/healthz")  # the cache backend stands in for Redis here
        self.assertEqual((r.status_code, r.json()["redis"]), (200, "ok"))

    @override_settings(REDIS_URL="redis://redis:6379/0")
    def test_redis_down_is_503(self):
        with mock.patch("apps.web.views.cache.set", side_effect=ConnectionError("refused")), \
                self.assertLogs("apps.web.views", "ERROR"):
            r = self.client.get("/healthz")
        self.assertEqual((r.status_code, r.json()), (503, {"ok": False, "db": "ok", "redis": "error"}))

    def test_db_down_is_503(self):
        with mock.patch("apps.web.views.connection.cursor", side_effect=OperationalError("down")), \
                self.assertLogs("apps.web.views", "ERROR"):
            r = self.client.get("/healthz")
        self.assertEqual((r.status_code, r.json()["db"], r.json()["ok"]), (503, "error", False))


class DeployCheckTests(TestCase):
    def test_check_deploy_is_clean_with_production_settings(self):
        env = {"PATH": os.environ.get("PATH", ""), "DJANGO_DEBUG": "0", "DJANGO_ALLOWED_HOSTS": "hire.example.com",
               "DJANGO_SECRET_KEY": secrets.token_urlsafe(50)}
        result = subprocess.run([sys.executable, "manage.py", "check", "--deploy", "--fail-level", "WARNING"],
                                cwd=settings.BASE_DIR, env=env, capture_output=True, text=True, timeout=120)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("no issues", result.stdout)

    @override_settings(SECURE_SSL_REDIRECT=True)
    def test_https_redirect_exempts_healthz(self):
        self.assertEqual(self.client.get("/healthz").status_code, 200)
        self.assertEqual(self.client.get("/").status_code, 301)


class BrandMarkTests(TestCase):
    def test_default_brand_and_logo_letters(self):
        r = self.client.get(reverse("web:home"))
        self.assertContains(r, f'<span class="logo-mark" aria-hidden="true">{settings.BRAND_MARK}</span>', count=2)
        self.assertContains(r, f"<small>by {settings.COMPANY_NAME}</small>")

    @override_settings(BRAND_NAME="Acme Hire", COMPANY_NAME="Acme Hire", BRAND_MARK="AH")
    def test_no_by_line_when_company_is_the_brand(self):
        r = self.client.get(reverse("web:home"))
        self.assertContains(r, "Acme Hire")
        self.assertNotContains(r, "by Acme Hire")
        self.assertNotContains(r, "developed by")

    @override_settings(BRAND_NAME="Acme Hire", COMPANY_NAME="Acme Labs")
    def test_by_line_when_company_differs(self):
        r = self.client.get(reverse("web:home"))
        self.assertContains(r, "<small>by Acme Labs</small>", html=False)
