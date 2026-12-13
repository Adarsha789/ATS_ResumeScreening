"""Production hardening: branding, client IP, storage, Sentry, admin 2FA, health check, deploy checks."""
import os
import tempfile
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qs, urlparse

import boto3
import sentry_sdk
from django.conf import settings
from django.contrib import admin
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import RequestFactory, TestCase, override_settings
from django.urls import reverse

from moto import mock_aws

from apps.accounts.models import User
from apps.ats.services import store_resume
from apps.web.ratelimit import client_ip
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
        self.assertIn(f"{settings.BRAND_NAME}, by {settings.COMPANY_NAME}", mail.outbox[0].body)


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
