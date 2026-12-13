"""Production hardening: branding, client IP, storage, Sentry, admin 2FA, health check, deploy checks."""
from django.conf import settings
from django.contrib import admin
from django.core import mail
from django.test import TestCase
from django.urls import reverse

from apps.accounts.models import User


class BrandingTests(TestCase):
    def test_brand_comes_from_settings(self):
        self.assertEqual(admin.site.site_header, f"{settings.BRAND_NAME} administration")

    def test_password_reset_email_uses_brand(self):
        User.objects.create_user("seeker@example.com", "S3cure-pass!", account_type=User.CANDIDATE)
        self.client.post(reverse("accounts:password_reset"), {"email": "seeker@example.com"})
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn(settings.BRAND_NAME, mail.outbox[0].subject)
        self.assertIn(f"{settings.BRAND_NAME}, by {settings.COMPANY_NAME}", mail.outbox[0].body)
