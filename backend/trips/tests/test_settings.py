import subprocess
import sys

from django.conf import settings
from django.test import SimpleTestCase


def load_settings(environment):
    """Load the settings in a new process that sees only these variables."""
    return subprocess.run(
        [sys.executable, "-c", "import config.settings"],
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
