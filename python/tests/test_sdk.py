import json
import unittest

from privatebyte_data import (
    PrivateByteData,
    PrivateByteDataError,
    crewai_tools,
    extract_records,
    langchain_tools,
    openai_tools,
)


class TestPrivateByteDataPythonSDK(unittest.TestCase):
    def test_run_with_retry_preserves_idempotency_key(self) -> None:
        calls = []

        def transport(req, timeout):
            calls.append((req.full_url, dict(req.header_items()), json.loads(req.data.decode())))
            if len(calls) == 1:
                return 429, {"retry-after": "0"}, b'{"error":"rate_limited"}'
            return (
                200,
                {"content-type": "application/json"},
                json.dumps(
                    {
                        "request_id": "req_1",
                        "endpoint": "web_reader/contacts",
                        "status": "succeeded",
                        "charged_micros": 3000,
                        "data": {"records": [{"domain": "stripe.com", "emails": ["hi@stripe.com"]}]},
                    }
                ).encode(),
            )

        client = PrivateByteData("pbs_test", max_retries=2, transport=transport)
        res = client.run("web_reader/contacts", {"target": "stripe.com"})
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0][0], "https://my.privatebyte.com/api/v1/data/run/web_reader/contacts")
        self.assertEqual(calls[0][1]["Idempotency-key"], calls[1][1]["Idempotency-key"])
        self.assertEqual(extract_records(res), [{"domain": "stripe.com", "emails": ["hi@stripe.com"]}])

    def test_batch_and_batch_csv(self) -> None:
        def transport(req, timeout):
            if "format=csv" in req.full_url:
                return (
                    200,
                    {
                        "content-type": "text/csv",
                        "x-pb-batch-id": "bat_pycsv",
                        "x-pb-batch-total": "1",
                        "x-pb-batch-succeeded": "1",
                        "x-pb-batch-failed": "0",
                        "x-pb-batch-charged-micros": "3000",
                    },
                    b"_batch_index,domain\r\n0,stripe.com\r\n",
                )
            return (
                200,
                {"content-type": "application/json"},
                json.dumps({"batch_id": "bat_py1", "status": "completed", "total": 2, "succeeded": 2, "failed": 0, "skipped": 0, "charged_micros": 6000, "results": []}).encode(),
            )

        client = PrivateByteData("pbs_test", transport=transport)
        b = client.batch([{"target": "stripe.com"}, {"target": "vercel.com"}], endpoint="web_reader/contacts")
        self.assertEqual(b["batch_id"], "bat_py1")

        c = client.batch_csv([{"target": "stripe.com"}], endpoint="web_reader/contacts")
        self.assertEqual(c.batch_id, "bat_pycsv")
        self.assertIn("stripe.com", c.csv)

    def test_402_error_classification(self) -> None:
        client = PrivateByteData("pbs_test", transport=lambda r, t: (402, {}, b'{"error":"insufficient_balance"}'))
        with self.assertRaises(PrivateByteDataError) as ctx:
            client.google_maps.leads("dentists Austin TX", limit=5)
        self.assertTrue(ctx.exception.is_payment_required)
        self.assertEqual(ctx.exception.code, "insufficient_balance")

    def test_agent_tool_adapters(self) -> None:
        def transport(req, timeout):
            if req.full_url.endswith("/api/v1/data"):
                return 200, {}, json.dumps({"catalogue": [{"platform": "ats_jobs", "action": "greenhouse", "name": "Greenhouse"}]}).encode()
            return 200, {}, json.dumps({"status": "succeeded", "data": {"records": [{"title": "SWE"}]}}).encode()

        client = PrivateByteData("pbs_test", transport=transport)
        tools, exec_fn = openai_tools(client)
        self.assertEqual(len(tools), 3)
        listed = exec_fn("privatebyte_list_data_apis", json.dumps({"platform": "ats_jobs"}))
        self.assertEqual(listed["total"], 1)

        lc = langchain_tools(client)
        self.assertEqual(len(lc), 3)
        self.assertEqual(json.loads(lc[0]["func"](query="greenhouse"))["total"], 1)

        cr = crewai_tools(client)
        self.assertEqual(len(cr), 3)
        self.assertEqual(json.loads(cr[1]["run"](platform="ats_jobs", action="greenhouse", input={"target": "stripe"}))["status"], "succeeded")

    def test_trial_classmethod(self) -> None:
        seen = []

        def transport(req, timeout):
            seen.append((req.full_url, req.get_method(), dict(req.header_items())))
            if req.full_url.endswith("/api/v1/data/trial-key"):
                return (
                    201,
                    {"content-type": "application/json"},
                    json.dumps({"api_key": "pbt_py_trial_12345678901234567890", "remaining_calls": 20, "total_calls": 20}).encode(),
                )
            return (
                200,
                {"content-type": "application/json"},
                json.dumps({"request_id": "trl_py", "status": "succeeded", "charged_usd": 0, "data": {"records": [{"title": "OpenAI"}]}}).encode(),
            )

        client = PrivateByteData.trial(transport=transport)
        self.assertEqual(client.trial_info["remaining_calls"], 20)
        res = client.run("wikipedia/summary", {"target": "OpenAI"})
        self.assertEqual(res["status"], "succeeded")
        self.assertEqual(seen[0][0], "https://my.privatebyte.com/api/v1/data/trial-key")
        self.assertEqual(seen[1][2]["Authorization"], "Bearer pbt_py_trial_12345678901234567890")


if __name__ == "__main__":
    unittest.main()
