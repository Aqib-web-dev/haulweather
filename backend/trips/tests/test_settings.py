import subprocess
import sys

from django.conf import settings
from django.test import SimpleTestCase


def load_settings(environment, code="import config.settings"):
    """Load the settings in a new process that sees only these variables."""
    return subprocess.run(
        [sys.executable, "-c", code],
        cwd=settings.BASE_DIR,
        env=environment,
        capture_output=True,
        text=True,
    )


class SecretKeyTests(SimpleTestCase):
    def test_hosted_settings_load_without_the_weather_variables(self):
        result = load_settings({"DJANGO_DEBUG": "False", "DJANGO_SECRET_KEY": "test-key"})

        self.assertEqual(result.returncode, 0, result.stderr)

    def test_missing_secret_key_is_refused_when_debug_is_off(self):
        result = load_settings({"DJANGO_DEBUG": "False"})

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("DJANGO_SECRET_KEY", result.stderr)

    def test_debug_is_off_when_its_variable_is_missing(self):
        result = load_settings({})

        self.assertNotEqual(result.returncode, 0)
        self.assertIn("DJANGO_SECRET_KEY", result.stderr)


class VisitorAddressTests(SimpleTestCase):
    def test_num_proxies_reaches_the_rest_framework_settings(self):
        # The hosted visitor limits depend on it.
        result = load_settings(
            {"DJANGO_SECRET_KEY": "test-key", "NUM_PROXIES": "3"},
            "from config import settings; print(settings.REST_FRAMEWORK['NUM_PROXIES'])",
        )

        self.assertEqual(result.stdout.strip(), "3", result.stderr)
