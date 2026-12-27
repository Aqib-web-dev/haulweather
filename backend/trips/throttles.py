from django.core.cache import caches
from rest_framework.throttling import ScopedRateThrottle


class VisitorLimit(ScopedRateThrottle):
    """A visitor's daily limit for the view's `throttle_scope`."""

    cache = caches["visitor_limits"]
