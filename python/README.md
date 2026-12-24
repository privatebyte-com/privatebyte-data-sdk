# privatebyte-data

Official zero-dependency Python SDK for the **[PrivateByte Data API](https://privatebyte.com/data)** — **57 platforms / 206 live structured JSON endpoints**, **Batch API (JSON & CSV)**, and drop-in **AI Agent Tool Adapters** (OpenAI, LangChain, CrewAI).

- **Zero runtime dependencies:** Pure Python 3.9+ stdlib (`urllib`), automatic `Idempotency-Key` + transient retry backoff.
- **Pay-per-success:** `$0` on failed calls (`$0.10` free starter credit at [my.privatebyte.com/data](https://my.privatebyte.com/data)).

## Install

```bash
pip install privatebyte-data
```

## Quick Start (Zero Signup — 20 Free Calls / 24h)

```python
from privatebyte_data import PrivateByteData, extract_records

# Instant 24h trial key (no account required — 20 free calls across 128 owned endpoints):
pb = PrivateByteData.trial()

# Or use your permanent key from https://my.privatebyte.com/data ($0.10 free starter credit):
# pb = PrivateByteData()  # reads PRIVATEBYTE_API_KEY env var

# 1. Google Maps enriched leads (emails, phones, socials, tech stack)
leads = pb.google_maps.leads("dental clinics in Austin TX", limit=10)
print(extract_records(leads))

# 2. ATS Jobs (10 boards: Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Breezy, HN Hiring, RemoteOK, Remotive)
jobs = pb.ats_jobs.greenhouse("stripe", query="engineer", limit=25)

# 3. Web Reader Pro (Markdown, Map, Crawl, Contacts, Product)
contacts = pb.web_reader.contacts("vercel.com")

# 4. Run ANY of the 206 live endpoints (OpenAlex, Wikipedia, SEC 13F, Domain Intel, Google Play, etc.)
app = pb.run("google_play/app", {"target": "com.whatsapp"})
```

## Batch / Bulk Enrichment (Up to 50 Items — JSON or CSV)

```python
batch = pb.batch(
    [{"target": "stripe.com"}, {"target": "linear.app"}, {"target": "vercel.com"}],
    endpoint="web_reader/contacts",
    concurrency=5,
)
print(batch["succeeded"], batch["charged_usd"])

csv_res = pb.batch_csv(
    [{"target": "dentists Austin TX", "limit": 10}],
    endpoint="google_maps/leads",
)
open("leads.csv", "w").write(csv_res.csv)
```

## AI Agent Tool Adapters (OpenAI, LangChain, CrewAI)

```python
from privatebyte_data import PrivateByteData, openai_tools, langchain_tools, crewai_tools

pb = PrivateByteData()
tools, execute_tool_call = openai_tools(pb)
lc_tools = langchain_tools(pb)
crew_tools = crewai_tools(pb)
```
