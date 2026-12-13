from django.conf import settings
from django.contrib import admin
from django.contrib.sitemaps.views import index as sitemap_index
from django.contrib.sitemaps.views import sitemap
from django.urls import include, path
from django.views.decorators.cache import cache_page
from django_otp.admin import OTPAdminSite

from apps.web.sitemaps import SITEMAPS

# Staff must enter a TOTP code from an enrolled device (manage.py totp_enroll) to use the admin.
admin.site.__class__ = OTPAdminSite

admin.site.site_header = f"{settings.BRAND_NAME} administration"
admin.site.site_title = f"{settings.BRAND_NAME} admin"

urlpatterns = [
    path(settings.ADMIN_URL, admin.site.urls),
    path("sitemap.xml", cache_page(3600)(sitemap_index), {"sitemaps": SITEMAPS,
                                                          "sitemap_url_name": "sitemap_section"}),
    path("sitemap-<section>.xml", cache_page(3600)(sitemap), {"sitemaps": SITEMAPS}, name="sitemap_section"),
    path("accounts/", include("apps.accounts.urls")),
    path("", include("apps.ats.urls")),
    path("", include("apps.web.urls")),
]
