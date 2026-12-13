from .views import healthz


class HealthCheckMiddleware:
    """Answer /healthz before host validation and HTTPS redirects.

    Container healthchecks call http://127.0.0.1:8000/healthz, but in production ALLOWED_HOSTS lists only
    the public domain, so the normal path would return 400. The check still queries the database.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path == "/healthz":
            return healthz(request)
        return self.get_response(request)
