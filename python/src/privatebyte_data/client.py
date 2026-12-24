"""Official zero-dependency Python SDK for the PrivateByte Data API."""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple, Union

DEFAULT_BASE_URL = "https://my.privatebyte.com"
SDK_VERSION = "0.1.0"

RECORD_LIST_KEYS = (
    "records",
    "items",
    "results",
    "posts",
    "videos",
    "comments",
    "products",
    "jobs",
    "places",
    "reviews",
    "tweets",
    "markets",
    "events",
    "repos",
    "models",
    "datasets",
    "companies",
    "filings",
    "channels",
    "episodes",
)


class PrivateByteDataError(Exception):
    """Raised when the PrivateByte Data API returns an error or network failure."""

    def __init__(
        self,
        message: str,
        *,
        status: int = 0,
        code: str = "unknown_error",
        request_id: Optional[str] = None,
        details: Any = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.request_id = request_id
        self.details = details

    @property
    def is_payment_required(self) -> bool:
        return self.status == 402 or self.code == "insufficient_balance"

    @property
    def is_rate_limited(self) -> bool:
        return self.status == 429


@dataclass
class BatchCsvResult:
    csv: str
    batch_id: str
    total: int
    succeeded: int
    failed: int
    charged_micros: int


def extract_records(response: Any) -> List[Dict[str, Any]]:
    """Unwrap structured records from a Data API response envelope or payload."""
    if not isinstance(response, dict):
        return []
    container = response.get("data") if isinstance(response.get("data"), (dict, list)) else response
    if isinstance(container, list):
        return [x if isinstance(x, dict) else {"value": x} for x in container]
    if isinstance(container, dict):
        for key in RECORD_LIST_KEYS:
            val = container.get(key)
            if isinstance(val, list):
                return [x if isinstance(x, dict) else {"value": x} for x in val]
        return [container]
    return []


class _VerticalNamespace:
    def __init__(self, client: "PrivateByteData") -> None:
        self._c = client


class WebReaderAPI(_VerticalNamespace):
    def markdown(self, target: str, **kwargs: Any) -> Dict[str, Any]:
        return self._c.run("web_reader", "markdown", {"target": target}, **kwargs)

    def map(self, target: str, *, query: Optional[str] = None, limit: Optional[int] = None, **kwargs: Any) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"target": target}
        if query:
            payload["query"] = query
        if limit is not None:
            payload["limit"] = limit
        return self._c.run("web_reader", "map", payload, **kwargs)

    def crawl(self, target: str, *, include_path: Optional[str] = None, limit: Optional[int] = None, **kwargs: Any) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"target": target}
        if include_path:
            payload["include_path"] = include_path
        if limit is not None:
            payload["limit"] = limit
        return self._c.run("web_reader", "crawl", payload, **kwargs)

    def contacts(self, target: str, *, limit: Optional[int] = None, **kwargs: Any) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"target": target}
        if limit is not None:
            payload["limit"] = limit
        return self._c.run("web_reader", "contacts", payload, **kwargs)


class GoogleMapsAPI(_VerticalNamespace):
    def search(self, target: str, *, limit: Optional[int] = None, hl: Optional[str] = None, gl: Optional[str] = None, **kwargs: Any) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"target": target}
        if limit is not None:
            payload["limit"] = limit
        if hl:
            payload["hl"] = hl
        if gl:
            payload["gl"] = gl
        return self._c.run("google_maps", "search", payload, **kwargs)

    def leads(self, target: str, *, limit: Optional[int] = None, hl: Optional[str] = None, gl: Optional[str] = None, **kwargs: Any) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"target": target}
        if limit is not None:
            payload["limit"] = limit
        if hl:
            payload["hl"] = hl
        if gl:
            payload["gl"] = gl
        return self._c.run("google_maps", "leads", payload, **kwargs)

    def autocomplete(self, target: str, *, limit: Optional[int] = None, **kwargs: Any) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"target": target}
        if limit is not None:
            payload["limit"] = limit
        return self._c.run("google_maps", "autocomplete", payload, **kwargs)


class AtsJobsAPI(_VerticalNamespace):
    def _board(self, board: str, target: Optional[str] = None, *, query: Optional[str] = None, location: Optional[str] = None, limit: Optional[int] = None, **kwargs: Any) -> Dict[str, Any]:
        payload: Dict[str, Any] = {}
        if target:
            payload["target"] = target
        if query:
            payload["query"] = query
        if location:
            payload["location"] = location
        if limit is not None:
            payload["limit"] = limit
        return self._c.run("ats_jobs", board, payload, **kwargs)

    def greenhouse(self, target: str, **kwargs: Any) -> Dict[str, Any]:
        return self._board("greenhouse", target, **kwargs)

    def lever(self, target: str, **kwargs: Any) -> Dict[str, Any]:
        return self._board("lever", target, **kwargs)

    def ashby(self, target: str, **kwargs: Any) -> Dict[str, Any]:
        return self._board("ashby", target, **kwargs)

    def remoteok(self, target: Optional[str] = None, **kwargs: Any) -> Dict[str, Any]:
        return self._board("remoteok", target, **kwargs)

    def remotive(self, target: Optional[str] = None, **kwargs: Any) -> Dict[str, Any]:
        return self._board("remotive", target, **kwargs)


class GooglePlayAPI(_VerticalNamespace):
    def search(self, target: str, *, limit: Optional[int] = None, hl: Optional[str] = None, gl: Optional[str] = None, **kwargs: Any) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"target": target}
        if limit is not None:
            payload["limit"] = limit
        if hl:
            payload["hl"] = hl
        if gl:
            payload["gl"] = gl
        return self._c.run("google_play", "search", payload, **kwargs)

    def app(self, target: str, *, hl: Optional[str] = None, gl: Optional[str] = None, **kwargs: Any) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"target": target}
        if hl:
            payload["hl"] = hl
        if gl:
            payload["gl"] = gl
        return self._c.run("google_play", "app", payload, **kwargs)

    def reviews(self, target: str, *, limit: Optional[int] = None, hl: Optional[str] = None, gl: Optional[str] = None, **kwargs: Any) -> Dict[str, Any]:
        payload: Dict[str, Any] = {"target": target}
        if limit is not None:
            payload["limit"] = limit
        if hl:
            payload["hl"] = hl
        if gl:
            payload["gl"] = gl
        return self._c.run("google_play", "reviews", payload, **kwargs)


class PrivateByteData:
    """Zero-dependency Python client for the PrivateByte Data API."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        *,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 75.0,
        max_retries: int = 2,
        transport: Optional[Callable[[urllib.request.Request, float], Tuple[int, Dict[str, str], bytes]]] = None,
        trial_info: Optional[Dict[str, Any]] = None,
    ) -> None:
        self.api_key = (api_key or os.environ.get("PRIVATEBYTE_API_KEY") or "").strip()
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.max_retries = max(0, max_retries)
        self._transport = transport
        self.trial_info = trial_info

        self.web_reader = WebReaderAPI(self)
        self.google_maps = GoogleMapsAPI(self)
        self.ats_jobs = AtsJobsAPI(self)
        self.google_play = GooglePlayAPI(self)

    @classmethod
    def trial(
        cls,
        *,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 75.0,
        max_retries: int = 2,
        transport: Optional[Callable[[urllib.request.Request, float], Tuple[int, Dict[str, str], bytes]]] = None,
    ) -> "PrivateByteData":
        """Mint an instant 24h temporary trial key (`pbt_...`, 20 free calls across 128 owned endpoints, zero signup)."""
        probe = cls(api_key="", base_url=base_url, timeout=timeout, max_retries=max_retries, transport=transport)
        _, _, raw = probe._send(
            "POST",
            "/api/v1/data/trial-key",
            headers={"Accept": "application/json", "User-Agent": f"privatebyte-data-python/{SDK_VERSION}"},
            body=b"{}",
            retryable=False,
        )
        info = json.loads(raw.decode("utf-8"))
        api_key = info.get("api_key") if isinstance(info, dict) else None
        if not isinstance(api_key, str) or not api_key:
            raise PrivateByteDataError("Trial key response missing api_key", status=502, code="invalid_trial_response", details=info)
        return cls(api_key, base_url=base_url, timeout=timeout, max_retries=max_retries, transport=transport, trial_info=info)

    def _auth_headers(self, extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
        if not self.api_key:
            raise PrivateByteDataError(
                "Missing PrivateByte API key. Pass api_key=..., set PRIVATEBYTE_API_KEY, or call PrivateByteData.trial() for 20 free calls without signup.",
                status=401,
                code="missing_api_key",
            )
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "User-Agent": f"privatebyte-data-python/{SDK_VERSION}",
        }
        if extra:
            headers.update(extra)
        return headers

    def _send(
        self,
        method: str,
        path: str,
        *,
        headers: Dict[str, str],
        body: Optional[bytes] = None,
        timeout: Optional[float] = None,
        retryable: bool = True,
    ) -> Tuple[int, Dict[str, str], bytes]:
        url = f"{self.base_url}{path}"
        eff_timeout = timeout if timeout is not None else self.timeout
        retries = self.max_retries if retryable else 0

        for attempt in range(retries + 1):
            req = urllib.request.Request(url, data=body, headers=headers, method=method)
            try:
                if self._transport is not None:
                    status, resp_headers, raw = self._transport(req, eff_timeout)
                else:
                    with urllib.request.urlopen(req, timeout=eff_timeout) as r:
                        status = int(r.status)
                        resp_headers = {k.lower(): v for k, v in r.headers.items()}
                        raw = r.read()
            except urllib.error.HTTPError as e:
                status = int(e.code)
                resp_headers = {k.lower(): v for k, v in (e.headers.items() if e.headers else [])}
                raw = e.read() if e.fp else b""
            except Exception as e:
                if attempt < retries:
                    time.sleep(0.4 * (2**attempt))
                    continue
                raise PrivateByteDataError(str(e), status=0, code="network_error", details=e) from e

            if status in (429, 502, 503, 504) and attempt < retries:
                ra = resp_headers.get("retry-after")
                try:
                    delay = min(float(ra), 10.0) if ra is not None else 0.4 * (2**attempt)
                except ValueError:
                    delay = 0.4 * (2**attempt)
                if delay > 0:
                    time.sleep(delay)
                continue

            if status >= 400:
                payload: Any = None
                text = raw.decode("utf-8", errors="replace")
                try:
                    payload = json.loads(text)
                except Exception:
                    pass
                err_val = payload.get("error") if isinstance(payload, dict) else None
                if isinstance(err_val, str):
                    code = err_val
                elif isinstance(err_val, dict) and isinstance(err_val.get("code"), str):
                    code = err_val["code"]
                else:
                    code = f"http_{status}"
                req_id = payload.get("request_id") if isinstance(payload, dict) and isinstance(payload.get("request_id"), str) else None
                raise PrivateByteDataError(
                    f"PrivateByte Data API error ({status} {code})",
                    status=status,
                    code=code,
                    request_id=req_id,
                    details=payload,
                )

            return status, resp_headers, raw

        raise PrivateByteDataError("Exhausted retries", status=0, code="retry_exhausted")

    def run(
        self,
        platform_or_endpoint: str,
        action_or_input: Union[str, Dict[str, Any]],
        input_data: Optional[Dict[str, Any]] = None,
        *,
        idempotency_key: Optional[str] = None,
        timeout: Optional[float] = None,
    ) -> Dict[str, Any]:
        """Run any Data API endpoint: `run("web_reader/contacts", {"target": "stripe.com"})` or `run("web_reader", "contacts", ...)`."""
        if isinstance(action_or_input, str):
            platform = platform_or_endpoint.strip()
            action = action_or_input.strip()
            payload = input_data or {}
        else:
            parts = platform_or_endpoint.strip().lstrip("/").split("/")
            if len(parts) != 2 or not parts[0] or not parts[1]:
                raise PrivateByteDataError(
                    f'Invalid endpoint "{platform_or_endpoint}". Expected "platform/action".',
                    status=400,
                    code="invalid_endpoint",
                )
            platform, action = parts[0], parts[1]
            payload = action_or_input or {}

        if platform == "truth_social":
            platform = "truth-social"
        idem = (idempotency_key or f"pb_{uuid.uuid4().hex}").strip()
        path = f"/api/v1/data/run/{urllib.parse.quote(platform, safe='')}/{urllib.parse.quote(action, safe='')}"
        _, _, raw = self._send(
            "POST",
            path,
            headers=self._auth_headers(
                {
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "Idempotency-Key": idem,
                }
            ),
            body=json.dumps(payload).encode("utf-8"),
            timeout=timeout,
            retryable=True,
        )
        return json.loads(raw.decode("utf-8"))

    def batch(
        self,
        items: Sequence[Dict[str, Any]],
        *,
        endpoint: Optional[str] = None,
        platform: Optional[str] = None,
        action: Optional[str] = None,
        concurrency: Optional[int] = None,
        stop_on_insufficient_balance: bool = True,
        idempotency_key: Optional[str] = None,
        timeout: float = 240.0,
    ) -> Dict[str, Any]:
        """Run up to 50 Data API items in parallel in a single metered request."""
        body: Dict[str, Any] = {
            "items": list(items),
            "stopOnInsufficientBalance": stop_on_insufficient_balance,
            "format": "json",
        }
        if endpoint:
            body["endpoint"] = endpoint
        if platform:
            body["platform"] = platform
        if action:
            body["action"] = action
        if concurrency is not None:
            body["concurrency"] = concurrency

        idem = (idempotency_key or f"pb_{uuid.uuid4().hex}").strip()
        _, _, raw = self._send(
            "POST",
            "/api/v1/data/batch",
            headers=self._auth_headers(
                {
                    "Content-Type": "application/json",
                    "Accept": "application/json",
                    "Idempotency-Key": idem,
                }
            ),
            body=json.dumps(body).encode("utf-8"),
            timeout=timeout,
            retryable=True,
        )
        return json.loads(raw.decode("utf-8"))

    def batch_csv(
        self,
        items: Sequence[Dict[str, Any]],
        *,
        endpoint: Optional[str] = None,
        platform: Optional[str] = None,
        action: Optional[str] = None,
        concurrency: Optional[int] = None,
        stop_on_insufficient_balance: bool = True,
        idempotency_key: Optional[str] = None,
        timeout: float = 240.0,
    ) -> BatchCsvResult:
        """Run up to 50 items in parallel and return RFC-4180 CSV directly."""
        body: Dict[str, Any] = {
            "items": list(items),
            "stopOnInsufficientBalance": stop_on_insufficient_balance,
            "format": "csv",
        }
        if endpoint:
            body["endpoint"] = endpoint
        if platform:
            body["platform"] = platform
        if action:
            body["action"] = action
        if concurrency is not None:
            body["concurrency"] = concurrency

        idem = (idempotency_key or f"pb_{uuid.uuid4().hex}").strip()
        _, headers, raw = self._send(
            "POST",
            "/api/v1/data/batch?format=csv",
            headers=self._auth_headers(
                {
                    "Content-Type": "application/json",
                    "Accept": "text/csv",
                    "Idempotency-Key": idem,
                }
            ),
            body=json.dumps(body).encode("utf-8"),
            timeout=timeout,
            retryable=True,
        )
        return BatchCsvResult(
            csv=raw.decode("utf-8"),
            batch_id=headers.get("x-pb-batch-id", ""),
            total=int(headers.get("x-pb-batch-total", "0") or 0),
            succeeded=int(headers.get("x-pb-batch-succeeded", "0") or 0),
            failed=int(headers.get("x-pb-batch-failed", "0") or 0),
            charged_micros=int(headers.get("x-pb-batch-charged-micros", "0") or 0),
        )

    def catalog(self) -> Dict[str, Any]:
        """Fetch the keyless catalog of all 56 platforms / 195 live endpoints and pricing."""
        _, _, raw = self._send(
            "GET",
            "/api/v1/data",
            headers={"Accept": "application/json", "User-Agent": f"privatebyte-data-python/{SDK_VERSION}"},
            retryable=True,
        )
        return json.loads(raw.decode("utf-8"))

    def usage(self) -> Dict[str, Any]:
        """Fetch current balance (micro-USD & USD) and recent runs."""
        _, _, raw = self._send(
            "GET",
            "/api/v1/data/usage-summary",
            headers=self._auth_headers({"Accept": "application/json"}),
            retryable=True,
        )
        data = json.loads(raw.decode("utf-8"))
        data["balanceUsd"] = round(int(data.get("balanceMicros") or 0) / 1_000_000.0, 6)
        return data
