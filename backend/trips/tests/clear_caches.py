from django.conf import settings
from django.core.cache import caches


class ClearCachesMixin:
    """Caches stay in memory for the whole run, so clear every one before each test."""

    def setUp(self):
        super().setUp()
        for alias in settings.CACHES:
            caches[alias].clear()
