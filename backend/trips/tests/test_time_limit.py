import gc
import subprocess
import sys
import threading
import time
import weakref
from unittest.mock import patch

from django.conf import settings
from django.test import SimpleTestCase

from trips.clients.time_limit import run_within, start


class RunWithinTests(SimpleTestCase):
    def test_it_returns_the_answer(self):
        self.assertEqual(run_within(5, lambda: "answer"), "answer")

    def test_it_passes_on_the_works_own_error(self):
        own_error = ValueError("from the work")

        def fail():
            raise own_error

        with self.assertRaises(ValueError) as caught:
            run_within(5, fail)
        self.assertIs(caught.exception, own_error)

    def test_work_that_tries_to_exit_is_passed_on_at_once(self):
        # Python ends a thread quietly on SystemExit, so we'd wait the whole limit.
        with self.assertRaises(SystemExit):
            run_within(1, sys.exit)

    def test_a_thread_that_cannot_start_is_an_error_in_the_answer(self):
        cannot_start = RuntimeError("can't start new thread")
        with patch("trips.clients.time_limit.Thread") as thread:
            thread.return_value.start.side_effect = cannot_start
            self.assertIs(start(lambda: "answer").exception(timeout=0), cannot_start)

    def test_a_handled_error_lets_go_of_the_work_at_once(self):
        class Reply:
            pass

        replies, threads = [], []

        def fail():
            reply = Reply()
            replies.append(weakref.ref(reply))
            threads.append(threading.current_thread())
            raise ValueError("from the work")

        self.addCleanup(gc.enable)
        gc.disable()
        try:  # `assertRaises` would take the traceback away, and what it holds with it
            run_within(5, fail)
        except ValueError:
            pass
        threads[0].join(10)
        self.assertIsNone(replies[0]())

    def test_it_stops_waiting_at_the_limit_while_the_work_still_runs(self):
        release, finished = threading.Event(), threading.Event()
        self.addCleanup(release.set)

        def work():
            release.wait(10)
            finished.set()

        started = time.monotonic()
        with self.assertRaises(TimeoutError):
            run_within(0.1, work)
        self.assertLess(time.monotonic() - started, 1)
        self.assertFalse(finished.is_set())

    def test_a_late_answer_or_error_is_thrown_away_without_a_sound(self):
        def answer_late():
            return "late"

        def fail_late():
            raise ValueError("late and private")

        for late in [answer_late, fail_late]:
            with self.subTest(late=late.__name__):
                release, threads = threading.Event(), []

                def work(late=late, release=release, threads=threads):
                    threads.append(threading.current_thread())
                    release.wait(10)
                    return late()

                with patch("threading.excepthook") as print_error:
                    with self.assertRaises(TimeoutError):
                        run_within(0.05, work)
                    release.set()
                    threads[0].join(10)
                self.assertFalse(threads[0].is_alive())
                print_error.assert_not_called()
                self.assertEqual(run_within(5, lambda: "next"), "next")

    def test_stuck_work_does_not_keep_python_from_exiting(self):
        script = (
            "import time\n"
            "from trips.clients.time_limit import run_within\n"
            "try:\n"
            "    run_within(0.05, lambda: time.sleep(60))\n"
            "except TimeoutError:\n"
            "    print('stopped')\n"
        )
        # Raises TimeoutExpired if Python waits for the stuck work.
        ended = subprocess.run(
            [sys.executable, "-c", script],
            cwd=settings.BASE_DIR,
            capture_output=True,
            text=True,
            timeout=10,
        )
        self.assertEqual((ended.stdout, ended.stderr), ("stopped\n", ""))
