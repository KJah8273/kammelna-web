#!/usr/bin/env python3
"""Wait for one uploaded Pages artifact to be visible before deployment."""

import email.utils
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request


class ArtifactError(Exception):
    """An error safe to print without request headers or response bodies."""


class RetryableError(ArtifactError):
    def __init__(self, delay=0):
        super().__init__("GitHub artifact API is temporarily unavailable.")
        self.delay = delay


def retry_after(headers):
    value = headers.get("Retry-After", "")
    try:
        return max(0, float(value))
    except (TypeError, ValueError):
        try:
            return max(0, email.utils.parsedate_to_datetime(value).timestamp() - time.time())
        except (TypeError, ValueError, OverflowError):
            return 0


def request_json(url, token, timeout):
    request = urllib.request.Request(url, headers={
        "Authorization": "Bearer " + token,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "kammelna-pages-artifact-check",
    })
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = json.load(response)
            return data, response.headers
    except urllib.error.HTTPError as error:
        status = error.code
        delay = retry_after(error.headers)
        error.close()
        if status == 429 or 500 <= status <= 599:
            raise RetryableError(delay) from None
        raise ArtifactError(f"GitHub artifact API returned HTTP {status}.") from None
    except (urllib.error.URLError, TimeoutError, ConnectionError, OSError):
        raise RetryableError() from None
    except (ValueError, UnicodeError):
        raise ArtifactError("GitHub artifact API returned invalid JSON.") from None


def list_artifacts(base_url, token, deadline, clock, request):
    artifacts = []
    page = 1
    while True:
        remaining = deadline - clock()
        if remaining <= 0:
            raise ArtifactError("Timed out waiting for the uploaded Pages artifact.")
        data, headers = request(
            f"{base_url}?per_page=100&page={page}", token, min(15, remaining)
        )
        if not isinstance(data, dict) or not isinstance(data.get("artifacts"), list):
            raise ArtifactError("GitHub artifact API returned an invalid artifact list.")
        batch = data["artifacts"]
        if not all(isinstance(artifact, dict) for artifact in batch):
            raise ArtifactError("GitHub artifact API returned an invalid artifact list.")
        artifacts.extend(batch)
        has_next = bool(re.search(r'rel=["\']?next\b', headers.get("Link", "")))
        total = data.get("total_count", 0)
        if not isinstance(total, int) or isinstance(total, bool) or total < 0:
            raise ArtifactError("GitHub artifact API returned an invalid artifact count.")
        if not has_next and len(batch) < 100 and len(artifacts) >= total:
            return artifacts
        if not batch:
            raise RetryableError()
        page += 1


def wait_for_artifact(base_url, token, expected_name, expected_id, *, budget=90,
                      interval=5, clock=time.monotonic, sleep=time.sleep,
                      request=request_json):
    deadline = clock() + budget
    while clock() < deadline:
        delay = interval
        try:
            artifacts = list_artifacts(base_url, token, deadline, clock, request)
            matches = [item for item in artifacts if item.get("name") == expected_name]
            if len(matches) > 1:
                raise ArtifactError("Duplicate Pages artifacts exist in this run; deployment stopped.")
            if matches:
                artifact = matches[0]
                if artifact.get("id") != expected_id:
                    raise ArtifactError("Pages artifact ID does not match the upload output; deployment stopped.")
                if artifact.get("expired") is not False:
                    raise ArtifactError("Pages artifact is expired or its expiry state is missing; deployment stopped.")
                size = artifact.get("size_in_bytes")
                if not isinstance(size, int) or isinstance(size, bool) or size <= 0:
                    raise ArtifactError("Pages artifact has no positive size; deployment stopped.")
                return artifact
        except RetryableError as error:
            delay = max(interval, error.delay)
        remaining = deadline - clock()
        if remaining <= 0:
            break
        # A longer Retry-After consumes the remaining budget, never retries early.
        sleep(min(delay, remaining))
    raise ArtifactError("Timed out waiting for the uploaded Pages artifact.")


def main():
    try:
        repository = os.environ.get("GITHUB_REPOSITORY", "")
        run_id = os.environ.get("GITHUB_RUN_ID", "")
        artifact_id = os.environ.get("PAGES_ARTIFACT_ID", "")
        token = os.environ.get("GH_TOKEN", "")
        name = os.environ.get("PAGES_ARTIFACT_NAME", "")
        api_url = os.environ.get("GITHUB_API_URL", "https://api.github.com").rstrip("/")
        parsed = urllib.parse.urlsplit(api_url)
        if (not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repository)
                or not run_id.isdecimal() or not artifact_id.isdecimal()
                or int(artifact_id) <= 0 or not token or not name
                or parsed.scheme != "https" or not parsed.netloc
                or parsed.username or parsed.password or parsed.query or parsed.fragment):
            raise ArtifactError("Missing or invalid Pages artifact check environment.")
        artifact = wait_for_artifact(
            f"{api_url}/repos/{repository}/actions/runs/{run_id}/artifacts",
            token, name, int(artifact_id),
        )
        print(f"Pages artifact ready: id={artifact['id']}, size={artifact['size_in_bytes']} bytes.")
        return 0
    except ArtifactError as error:
        print(f"Pages artifact check failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
