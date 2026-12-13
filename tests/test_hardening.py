"""Production hardening: branding, client IP, storage, Sentry, admin 2FA, health check, deploy checks."""
from django.conf import settings
from django.contrib import admin
from django.core import mail
from django.test import RequestFactory, TestCase, override_settings
from django.urls import reverse

from apps.accounts.models import User
from apps.web.ratelimit import client_ip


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
