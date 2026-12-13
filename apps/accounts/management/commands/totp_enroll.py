"""Create a TOTP device for a staff user so they can log in to the admin.

Run it on the server and scan the QR code (or add the otpauth:// link) in an authenticator app.
The output is a login secret: do not paste it into chat, tickets or logs.
"""
import io

import qrcode
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django_otp.plugins.otp_totp.models import TOTPDevice


class Command(BaseCommand):
    help = "Enroll an authenticator app (TOTP) for a staff user. Prints a QR code and otpauth:// link."

    def add_arguments(self, parser):
        parser.add_argument("email")
        parser.add_argument("--name", default="authenticator", help="Device name shown in the admin.")
        parser.add_argument("--replace", action="store_true", help="Delete the user's existing TOTP devices first.")

    def handle(self, email, name, replace, **options):
        user = get_user_model().objects.filter(email__iexact=email).first()
        if user is None:
            raise CommandError(f"No user with email {email}.")
        if not user.is_staff:
            raise CommandError(f"{email} is not a staff user; the admin is for staff only.")
        devices = TOTPDevice.objects.devices_for_user(user, confirmed=None)
        if devices.exists():
            if not replace:
                raise CommandError(f"{email} already has a TOTP device. Use --replace to start over.")
            devices.delete()
        device = TOTPDevice.objects.create(user=user, name=name, confirmed=True)

        qr = qrcode.QRCode(border=1)
        qr.add_data(device.config_url)
        art = io.StringIO()
        qr.print_ascii(out=art, invert=True)
        self.stdout.write(art.getvalue())
        self.stdout.write(device.config_url)
        self.stdout.write(self.style.SUCCESS(f"TOTP device '{name}' created for {email}. Scan it now."))
