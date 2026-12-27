"""A limit on how long we wait for work, counted from when it starts."""

from collections.abc import Callable
from concurrent.futures import Future
from threading import Thread


def _run(work: Callable, answer: Future):
    try:
        answer.set_result(work())
    except BaseException as error:  # even SystemExit, or we'd wait the whole limit
        answer.set_exception(error)
        del answer  # the error remembers this function, so keeping it would be a circle


def start[Answer](work: Callable[[], Answer]) -> Future[Answer]:
    """Run the work in its own thread, which can't keep Python from exiting.

    A thread pool would make Python wait for stuck work. If the thread can't start, that error
    is in the answer, like the work's own errors.
    """
    answer = Future()
    try:
        Thread(target=_run, args=(work, answer), daemon=True).start()
    except Exception as error:
        answer.set_exception(error)
    return answer


def run_within[Answer](seconds: float, work: Callable[[], Answer]) -> Answer:
    """The work's answer or its own error. TimeoutError if it takes longer than `seconds`.

    Work past its limit isn't stopped, but whatever it ends with is thrown away.
    """
    return start(work).result(timeout=seconds)
