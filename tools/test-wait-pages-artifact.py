#!/usr/bin/env python3
"""Offline tests of Pages upload visibility and deployment gating."""

import contextlib
import importlib.util
import io
import os
from pathlib import Path
import unittest
from unittest.mock import patch
import urllib.error


spec = importlib.util.spec_from_file_location("wait_pages_artifact", Path(__file__).with_name("wait-pages-artifact.py"))
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


def artifact(**overrides):
    return {"id": 123, "name": "github-pages", "expired": False, "size_in_bytes": 4096, **overrides}


class Clock:
    def __init__(self):
        self.now = 0
        self.sleeps = []

    def time(self):
        return self.now

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds


class ArtifactGateTests(unittest.TestCase):
    def check(self, responses, **kwargs):
        self.clock = Clock()
        self.urls = []
        responses = iter(responses)

        def request(url, token, timeout):
            self.urls.append(url)
            response = next(responses)
            if isinstance(response, Exception):
                raise response
            return {"artifacts": response}, {}

        return gate.wait_for_artifact("https://api.github.com/repos/a/b/actions/runs/1/artifacts", "SECRET", "github-pages", 123,
                                      clock=self.clock.time, sleep=self.clock.sleep, request=request, **kwargs)

    def test_eventual_visibility(self):
        result = self.check([[], [], [artifact()]])
        self.assertEqual(result["id"], 123)
        self.assertEqual(self.clock.sleeps, [5, 5])

    def test_wrong_id_and_duplicates_fail_without_retry(self):
        for rows, message in [([artifact(id=456)], "ID does not match"),
                              ([artifact(), artifact(id=456)], "Duplicate")]:
            with self.subTest(rows=rows), self.assertRaisesRegex(gate.ArtifactError, message):
                self.check([rows])
            self.assertEqual(self.clock.sleeps, [])

    def test_expired_and_invalid_size_rejected(self):
        for change in [{"expired": True}, {"expired": None}, {"size_in_bytes": 0}, {"size_in_bytes": -1}, {"size_in_bytes": True}]:
            with self.subTest(change=change), self.assertRaises(gate.ArtifactError):
                self.check([[artifact(**change)]])

    def test_timeout_is_bounded(self):
        with self.assertRaisesRegex(gate.ArtifactError, "Timed out"):
            self.check([[], [], []], budget=12)
        self.assertEqual(self.clock.sleeps, [5, 5, 2])
        self.assertEqual(self.clock.now, 12)

    def test_transient_retry_after_and_budget(self):
        self.check([gate.RetryableError(7), [artifact()]])
        self.assertEqual(self.clock.sleeps, [7])
        with self.assertRaisesRegex(gate.ArtifactError, "Timed out"):
            self.check([gate.RetryableError(120)], budget=90)
        self.assertEqual(self.clock.sleeps, [90])

    def test_pagination_finds_later_artifact_and_duplicate(self):
        for first, fails in [([artifact(name="other")], False), ([artifact()], True)]:
            calls = []
            def request(url, token, timeout):
                calls.append(url)
                if len(calls) == 1:
                    return {"artifacts": first, "total_count": 2}, {"Link": '<next>; rel="next"'}
                return {"artifacts": [artifact()], "total_count": 2}, {}
            with self.subTest(fails=fails):
                if fails:
                    with self.assertRaisesRegex(gate.ArtifactError, "Duplicate"):
                        gate.wait_for_artifact("https://example/artifacts", "SECRET", "github-pages", 123, request=request)
                else:
                    self.assertEqual(gate.wait_for_artifact("https://example/artifacts", "SECRET", "github-pages", 123, request=request)["id"], 123)
                self.assertIn("page=2", calls[1])

    def test_http_transient_network_and_sanitized_errors(self):
        for status in [429, 500, 502, 503, 504]:
            error = urllib.error.HTTPError("https://SECRET", status, "SECRET", {"Retry-After": "8"}, None)
            with self.subTest(status=status), patch.object(gate.urllib.request, "urlopen", side_effect=error):
                with self.assertRaises(gate.RetryableError) as caught:
                    gate.request_json("https://example", "SECRET", 1)
                self.assertEqual(caught.exception.delay, 8)
                self.assertNotIn("SECRET", str(caught.exception))
        with patch.object(gate.urllib.request, "urlopen", side_effect=urllib.error.URLError("SECRET")):
            with self.assertRaises(gate.RetryableError) as caught:
                gate.request_json("https://example", "SECRET", 1)
            self.assertNotIn("SECRET", str(caught.exception))
        with patch.object(gate.urllib.request, "urlopen", side_effect=urllib.error.HTTPError("https://SECRET", 401, "SECRET", {}, None)):
            with self.assertRaisesRegex(gate.ArtifactError, "HTTP 401") as caught:
                gate.request_json("https://example", "SECRET", 1)
            self.assertNotIn("SECRET", str(caught.exception))

    def test_main_logs_safe_failure_without_token(self):
        environment = {"GITHUB_REPOSITORY": "a/b", "GITHUB_RUN_ID": "1", "GH_TOKEN": "TOP_SECRET", "PAGES_ARTIFACT_NAME": "github-pages", "PAGES_ARTIFACT_ID": "123"}
        output = io.StringIO()
        with patch.dict(os.environ, environment, clear=True), patch.object(gate, "wait_for_artifact", side_effect=gate.ArtifactError("Timed out waiting for the uploaded Pages artifact.")), contextlib.redirect_stderr(output):
            self.assertEqual(gate.main(), 1)
        self.assertIn("Timed out", output.getvalue())
        self.assertNotIn("TOP_SECRET", output.getvalue())


if __name__ == "__main__":
    unittest.main()
