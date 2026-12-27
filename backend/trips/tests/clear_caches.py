from django.conf import settings
from django.core.cache import caches

from trips.clients.open_meteo import counted_tries


class ClearCachesMixin:
    """Caches and our count of Open-Meteo places stay in memory for the whole run, so clear
    every one before each test."""

    def setUp(self):
        super().setUp()
        for alias in settings.CACHES:
            caches[alias].clear()
        counted_tries.clear()
