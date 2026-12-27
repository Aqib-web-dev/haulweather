import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

# Off unless it says True, so a missing value can't leave debugging on when hosted.
DEBUG = os.environ.get("DJANGO_DEBUG", "False") == "True"

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not DEBUG and not SECRET_KEY:
    raise ImproperlyConfigured("Set DJANGO_SECRET_KEY. It is required when DJANGO_DEBUG is off.")

ALLOWED_HOSTS = [
    host.strip() for host in os.environ.get("DJANGO_ALLOWED_HOSTS", "").split(",") if host.strip()
]

TOMTOM_API_KEY = os.environ.get("TOMTOM_API_KEY", "")
WEATHER_URL = os.environ.get("WEATHER_URL", "")
WORKER_SECRET = os.environ.get("WORKER_SECRET", "")

INSTALLED_APPS = ["rest_framework", "trips"]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.gzip.GZipMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {}

# Visitor limit counts have their own cache, so nothing else can push them out. The default room
# for 300 would drop counts.
CACHES = {
    "default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"},
    "visitor_limits": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "visitor_limits",
        # Room for 10,000 visitors, with one entry for each of the 3 limits.
        "OPTIONS": {"MAX_ENTRIES": 30_000},
    },
    "forecasts": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "forecasts",
        "TIMEOUT": 3 * 60 * 60,  # 3 hours, so a search's weather and heatmap can share them
        # As many places as Open-Meteo allows in a day, at about 8 KB each.
        "OPTIONS": {"MAX_ENTRIES": 10_000},
    },
}

# All sums are in UTC. Left unset, Django sets the process to America/Chicago.
TIME_ZONE = "UTC"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "UNAUTHENTICATED_USER": None,
    "DEFAULT_PERMISSION_CLASSES": [],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "NUM_PROXIES": int(os.environ.get("NUM_PROXIES", "0")),
    # Per visitor. "weather" is shared with the heatmap, and "routes" with backup routes.
    "DEFAULT_THROTTLE_RATES": {"places": "100/day", "routes": "40/day", "weather": "200/day"},
    "EXCEPTION_HANDLER": "trips.views.handle_error",
}

# The built React page, served at the root of the site.
FRONTEND_DIST = BASE_DIR.parent / "frontend" / "dist"
if FRONTEND_DIST.exists():
    WHITENOISE_ROOT = FRONTEND_DIST
WHITENOISE_INDEX_FILE = True
# Vite puts an 8 character content hash in these names, so browsers can keep them for good.
WHITENOISE_IMMUTABLE_FILE_TEST = r"^/assets/.+-[\w-]{8}\.\w+$"

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {
        "console": {"class": "logging.StreamHandler"},
        "nothing": {"class": "logging.NullHandler"},
    },
    "loggers": {
        "trips": {"handlers": ["console"], "level": "INFO"},
        # runserver logs each request with its query string, which holds the place text.
        "django.server": {"handlers": ["nothing"], "propagate": False},
    },
}
