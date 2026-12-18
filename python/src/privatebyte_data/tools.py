"""Drop-in AI Agent tool adapters for OpenAI, LangChain, and CrewAI (zero mandatory deps)."""
from __future__ import annotations

import json
from typing import Any, Callable, Dict, List, Tuple, Union

from .client import PrivateByteData

TOOL_SPECS: List[Dict[str, Any]] = [
    {
        "name": "privatebyte_list_data_apis",
        "description": (
            "List available PrivateByte Data API platforms and endpoints (56 platforms / 195 live endpoints). "
            "Optionally filter by platform or keyword."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "platform": {"type": "string", "description": "Optional platform filter (e.g. google_maps, web_reader, ats_jobs, shopify, sec_edgar)"},
                "query": {"type": "string", "description": "Optional keyword filter across platform and action names"},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "privatebyte_run_data_api",
        "description": (
            "Run any PrivateByte Data API endpoint and return structured JSON records (pay-per-success, $0 on failed calls)."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "platform": {"type": "string", "description": "Platform slug (e.g. web_reader, google_maps, ats_jobs, google_play, shopify, sec_edgar)"},
                "action": {"type": "string", "description": "Action slug (e.g. contacts, markdown, crawl, leads, greenhouse, app, products)"},
                "input": {"type": "object", "description": 'Endpoint JSON input payload (e.g. {"target": "stripe.com"})'},
            },
            "required": ["platform", "action", "input"],
            "additionalProperties": False,
        },
    },
    {
        "name": "privatebyte_batch_data_api",
        "description": (
            "Run up to 50 Data API items in parallel in a single request (e.g. enrich 25 domains via web_reader/contacts)."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "endpoint": {"type": "string", "description": "Default platform/action for all items (e.g. web_reader/contacts)"},
                "items": {"type": "array", "items": {"type": "object"}, "description": "Array of 1-50 input payloads or {endpoint, input} envelopes"},
                "concurrency": {"type": "integer", "minimum": 1, "maximum": 6, "description": "Parallel workers (1-6, default 5)"},
            },
            "required": ["items"],
            "additionalProperties": False,
        },
    },
]


def _dispatch(client: PrivateByteData, name: str, args: Dict[str, Any]) -> Any:
    if name == "privatebyte_list_data_apis":
        cat = client.catalog()
        plat = str(args.get("platform") or "").strip().lower()
        q = str(args.get("query") or "").strip().lower()
        eps = cat.get("catalogue") or []
        if plat:
            eps = [e for e in eps if str(e.get("platform", "")).lower() == plat]
        if q:
            eps = [
                e
                for e in eps
                if q in str(e.get("platform", "")).lower()
                or q in str(e.get("action", "")).lower()
                or q in str(e.get("name", "")).lower()
            ]
        return {
            "total": len(eps),
            "endpoints": [
                {"endpoint": f"{e.get('platform')}/{e.get('action')}", "name": e.get("name"), "inputs": e.get("inputs")}
                for e in eps[:60]
            ],
        }
    if name == "privatebyte_run_data_api":
        return client.run(str(args.get("platform", "")), str(args.get("action", "")), args.get("input") or {})
    if name == "privatebyte_batch_data_api":
        return client.batch(
            args.get("items") or [],
            endpoint=args.get("endpoint"),
            concurrency=args.get("concurrency"),
        )
    raise ValueError(f"Unknown PrivateByte tool: {name}")


def openai_tools(
    client: PrivateByteData,
) -> Tuple[List[Dict[str, Any]], Callable[[str, Union[str, Dict[str, Any]]], Any]]:
    """Return `(tools, execute_tool_call)` ready for OpenAI Chat Completions / Responses / Agents."""
    tools = [
        {
            "type": "function",
            "function": {
                "name": s["name"],
                "description": s["description"],
                "parameters": s["parameters"],
            },
        }
        for s in TOOL_SPECS
    ]

    def execute_tool_call(name: str, raw_args: Union[str, Dict[str, Any]]) -> Any:
        args = json.loads(raw_args) if isinstance(raw_args, str) else (raw_args or {})
        return _dispatch(client, name, args)

    return tools, execute_tool_call


def langchain_tools(client: PrivateByteData) -> List[Dict[str, Any]]:
    """Return tool descriptors (or live LangChain StructuredTool instances if `langchain_core` is installed)."""
    out: List[Dict[str, Any]] = []
    for spec in TOOL_SPECS:
        tool_name = spec["name"]
        out.append(
            {
                "name": tool_name,
                "description": spec["description"],
                "parameters": spec["parameters"],
                "func": lambda _n=tool_name, **kwargs: json.dumps(_dispatch(client, _n, kwargs)),
            }
        )
    return out


def crewai_tools(client: PrivateByteData) -> List[Dict[str, Any]]:
    """Return CrewAI-compatible callable tool specs (`name`, `description`, `args_schema`, `run`)."""
    out: List[Dict[str, Any]] = []
    for spec in TOOL_SPECS:
        tool_name = spec["name"]
        out.append(
            {
                "name": tool_name,
                "description": spec["description"],
                "args_schema": spec["parameters"],
                "run": lambda _n=tool_name, **kwargs: json.dumps(_dispatch(client, _n, kwargs)),
            }
        )
    return out
