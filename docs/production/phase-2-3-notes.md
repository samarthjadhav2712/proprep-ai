# Phase 2 & 3: Performance, Redis, scalability (short notes for interviews)

Everything runs on **your own machine/server**. No cloud services are used. `docker compose up -d` starts MongoDB, Redis and RustFS (S3-compatible storage) locally.

**Verified:**

- 29 new end-to-end checks plus 7 circuit-breaker and degraded-mode checks, run against real Docker Mongo, Redis and RustFS, with a **fake Groq server** (no real AI credits spent).
- The Phase 1 suite of 45 checks still passes.
- MongoDB `explain()` confirms the queries use the indexes.

---

## Quick start (your local server)

```bash
docker compose up -d              # Mongo + Redis + RustFS (ports bound to 127.0.0.1 only)
cd server && npm run dev          # API (also runs the AI worker in-process)
npm run worker                    # optional: worker as a separate process (set RUN_WORKER_IN_PROCESS=false)
npm run db:sync-indexes           # create/verify indexes (run on deploy)
```

Add these to `server/.env` (see `.env.example`):

```
REDIS_URL=redis://localhost:6379
STORAGE_DRIVER=s3          # or keep "local"
S3_ENDPOINT=http://localhost:9000
S3_ACCESS_KEY=proprep
S3_SECRET_KEY=proprep-dev-password
MONGO_URI=mongodb://localhost:27017/proprep   # if you switch to the local Mongo
```

RustFS console: http://localhost:9001. **Change the default S3 keys** before real use.

---

# PHASE 2: Database & performance

### 1. Indexes

- **What:** a sorted lookup structure (B-tree) on fields, like a book's index.
- **Why:** none existed, so every dashboard query did a **COLLSCAN** (read every document, then sort in memory). That's O(n) and gets slower as data grows.
- **How:** `{ user: 1, createdAt: -1, _id: -1 }` on sessions, mock tests and interviews; `{ session: 1, isPinned: -1, createdAt: 1 }` on questions; **unique, case-insensitive** `email` on users.
- **Proof:** `explain()` shows `IXSCAN`, with docsExamined 13 = returned 13 (zero wasted reads).
- **Interview points:**
  - **ESR rule** for compound indexes: **E**quality fields first, then **S**ort, then **R**ange.
  - The unique index makes the **database** enforce uniqueness. "Check if exists, then insert" in code has a **race condition**: two parallel signups both pass the check.
  - Indexes cost write speed and RAM. Index what you query, not everything.
  - `autoIndex` is off in production. Building an index on a big collection is heavy, so it runs deliberately via `npm run db:sync-indexes`, not on every restart.

### 2. Cursor (keyset) pagination

- **What:** "give me 12 items older than this cursor" instead of `skip(N).limit(12)`.
- **Why:** list endpoints returned **everything** (unbounded queries), so a power user with 500 sessions meant a huge response. `skip()` gets slower with every page, because it still walks N entries, and it shows duplicates or skips items when new data is inserted.
- **How:** [utils/pagination.js](../../server/utils/pagination.js). The cursor is `base64(createdAt|_id)`. Fetch `limit + 1` rows to know whether there's a next page. Response: `{ items, pageInfo: { hasMore, nextCursor } }`. `limit` is capped at 50.
- **Interview point:** offset vs cursor. Cursor pagination is O(1) per page and stable under inserts, but you can't "jump to page 7". `_id` is the tiebreaker when timestamps are equal.

### 3. Projection + `$size` (stop over-fetching)

- **What:** return only the fields the UI shows.
- **Why:** the sessions list used `.populate("questions")`, loading **every question and answer** of every session just to display "10 Q&A". Mock-test lists shipped every MCQ plus the study material.
- **How:** an aggregation `$project` with `questionCount: { $size: "$questions" }`. Full data loads only on the detail page.
- **Interview point:** the **N+1 / over-fetching** problem. Gotcha: `aggregate()` **doesn't cast types**, so you must convert the string id to an `ObjectId` yourself or the query silently matches nothing.

### 4. Timeouts, retries, circuit breaker (resilience for external APIs)

| Layer                                                                                       | What                                                                                                                          | Why                                                                         |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Timeout**                                                                           | every Groq/Sarvam call gives up after 30s / 60s                                                                               | a hung call holds a connection and a worker slot forever                    |
| **Retry** ([utils/retry.js](../../server/utils/retry.js))                              | 2 retries, **exponential backoff + full jitter**, honours `Retry-After`                                               | most failures are transient (blips, 502, 429)                               |
| **Circuit breaker** (opossum, [groqClient.js](../../server/services/ai/groqClient.js)) | after ≥50% of ≥5 calls fail, **OPEN**: fail instantly with 503 for 30s, then **HALF_OPEN** sends one trial call | stop hammering a dead service; users get a fast error instead of a 30s wait |

- **Proof from the test:** with Groq down, each request made 3 attempts. After 5 failures the breaker opened and answered in **15ms** without calling Groq. It closed again by itself 30s after Groq recovered.
- **Interview points:**
  - Retry only **idempotent / transient** errors (5xx, 429, network), never 4xx.
  - **Jitter** prevents the **thundering herd** (everyone retrying at the same instant).
  - **Retry at ONE layer only:** 3 layers × 3 retries = 27 calls (retry amplification). That's why queue jobs use `attempts: 1`.
  - Client errors (4xx) must **not** trip the breaker (`errorFilter`).

### 5. Frontend performance

- **Code splitting:** `React.lazy` + `Suspense` per route ([App.jsx](../../Client/src/App.jsx)). Each page is its own chunk (Landing ≈ 12 KB, Dashboard ≈ 26 KB) and downloads only when visited, so the first load is faster.
- **Error boundary** ([ErrorBoundary.jsx](../../Client/src/components/ErrorBoundary.jsx)): one render crash no longer leaves a blank white page. (It doesn't catch errors in event handlers or async code.)
- **Dashboard:** "Load more" buttons use `pageInfo.nextCursor`.
- **Skipped on purpose:** TanStack Query (client-side caching and deduping). It would mean rewriting every page's data fetching. A good next step.

---

# PHASE 3: Redis & scalability

### 6. Redis (what and why)

- **What:** an in-memory key-value store with sub-millisecond reads and writes.
- **Used for:** shared rate-limit counters, daily quotas, cache, and the job queue.
- **Key design: graceful degradation.** Redis is *optional*. If it's down, rate limits fall back to memory, the cache is skipped (`X-Cache: BYPASS`), quotas aren't enforced, and AI calls go direct (no queue). **Tested:** with Redis stopped, login, lists and AI all still worked, and it reconnected on its own.
- **Interview points:**
  - **Fail fast:** `enableOfflineQueue: false` makes commands error immediately instead of piling up while Redis is down.
  - BullMQ needs `maxRetriesPerRequest: null` (it uses blocking commands).
  - Redis runs with `maxmemory-policy noeviction`, **required by BullMQ** so Redis never silently evicts queue data. Cache keys have TTLs anyway.
  - **Readiness:** a required dependency (Mongo) being down = NOT ready. An optional one (Redis) being down = "degraded" but still ready.

### 7. Rate limiting ([middlewares/rateLimiter.js](../../server/middlewares/rateLimiter.js))

| Limiter               | Rule                         | Key               | Why                                                        |
| --------------------- | ---------------------------- | ----------------- | ---------------------------------------------------------- |
| global                | 300 / 15 min                 | IP                | flood protection                                           |
| auth (login/register) | 10 **failed** / 15 min | IP                | brute force (successful logins don't count)                |
| upload                | 20 / hour                    | IP                | public endpoint                                            |
| ai (+ STT)            | 10 / min                     | **user id** | cost control; per user because a college NAT shares one IP |

- Counters live in Redis, so the limit holds **across all instances** (in-memory counters with 3 instances = 3× the limit). Responses are `429` + `Retry-After` + standard `RateLimit` headers. **Fails open** if Redis errors.
- **Interview points:** algorithms (fixed window, sliding window, token bucket, leaky bucket) and their trade-offs. Fail-open vs fail-closed. IPv6 clients are grouped by `/56` subnet, because a single user can rotate through many IPv6 addresses.

### 8. Daily AI quota ([middlewares/aiQuota.js](../../server/middlewares/aiQuota.js))

- **What:** 50 AI generations per user per day (`AI_DAILY_QUOTA`).
- **Rate limit vs quota:** a rate limit protects the **system** (bursts). A quota is a **business** limit on total usage, the basis of free and paid tiers.
- **How:** `MULTI → INCR quota:ai:<user>:<date> → EXPIRE NX 2d`. `INCR` is **atomic**, so there's no read-then-write race. The key expires on its own, so no cleanup cron is needed. **Refunded** if the AI call fails with a 5xx (tested).

### 9. Caching ([services/cache.js](../../server/services/cache.js))

- **Pattern:** **cache-aside**. Read the cache; on a miss, compute, store with a TTL, and return.
- **AI explanations:** cached 7 days. The key is `sha256(model + prompt)` (content-addressed), so the same question gives the same answer for **every** user with no second Groq call (tested). A new prompt template or model automatically means new keys.
- **Dashboard lists (page 1):** cached 60s.
- **Invalidation (the hard part):**
  1. **TTL** as a safety net
  2. **Versioned keys**: on create/delete/add-questions/interview-complete, run `INCR ver:list:sessions:<user>`. Old keys are never read again and expire on their own. That's O(1), with no key scanning (`KEYS *` is forbidden in production because it blocks Redis).
- **Stampede protection:** single-flight. 100 simultaneous misses on the same key cause **one** computation.
- `X-Cache: HIT | MISS | BYPASS` headers let you watch the cache work in the browser's network tab.
- **Interview points:** cache-aside vs write-through vs write-behind. What to cache: read-heavy, expensive, and tolerant of slight staleness. Cache stampede. Why a TTL alone isn't enough.

### 10. Job queue: BullMQ ([services/queue/aiQueue.js](../../server/services/queue/aiQueue.js), [worker.js](../../server/worker.js))

- **What:** the API adds a job to a Redis list, and **workers** process it.
- **Why:**
  1. **global concurrency and rate control**: at most 30 Groq calls a minute across *all* instances (Groq's limit)
  2. **load levelling**: bursts wait in line instead of causing a wave of 429s
  3. **decoupling**: workers scale separately (`npm run worker`)
  4. **visibility**: failed jobs are kept for 24h
- **Pattern used:** request-reply over a queue (`job.waitUntilFinished`). The API contract didn't change, so the frontend needed no changes. Falls back to a direct call without Redis.
- **Next step (not done):** fully async. Respond `202 + jobId` and push the result over **SSE/WebSocket**, which also allows **streaming tokens** as the AI writes them.
- **Interview points:** sync vs async processing, at-least-once delivery (so jobs should be idempotent), dead-letter/failed queues, worker concurrency, and graceful worker shutdown (`worker.close()` waits for active jobs).

### 11. Object storage (S3-compatible, self-hosted RustFS) ([services/storage.js](../../server/services/storage.js))

- **What:** uploads go to an S3-compatible object store instead of the server's disk.
- **Why:** local disk breaks with 2+ instances (an image saved on A is missing on B) and in containers (wiped on redeploy). This makes the API server **stateless**: all state lives in Mongo, Redis and object storage. **Stateless means horizontally scalable.**
- **How:** the **Strategy pattern** (`STORAGE_DRIVER=local|s3`). Files are always served through `/uploads/<key>`, so the bucket stays private and old URLs keep working. There's a fallback to local disk for images uploaded before the switch (tested).
- **Real-world lesson:** the plan was MinIO, but **MinIO archived its community edition in 2026 and removed its Docker images.** Because the code uses the standard S3 API rather than a vendor SDK, switching to RustFS took **zero code changes**. *Code against standards, not vendors.*
- **Magic-byte check:** the client-sent `mimetype` is untrusted, so the file's real signature is checked (PNG = `89 50 4E 47…`). An `.exe` renamed to `.png` is rejected (tested).

---

## What you need to do

1. `docker compose up -d`, then add `REDIS_URL` (and optionally the S3 vars) to `server/.env`.
2. Run `npm run db:sync-indexes` once against your real DB. If it reports duplicate emails, merge or delete those accounts first.
3. Change the default RustFS keys (`S3_ACCESS_KEY` / `S3_SECRET_KEY`, read by both compose and the server).
4. Commit (nothing has been committed yet).

## Known gaps → later phases

- No automated test suite yet (these were one-off scripts): **Phase 4**
- App not containerized yet (only infra is): **Phase 5**
- SSE streaming, TanStack Query, per-device logout: optional follow-ups

---

## Rapid-fire interview Q&A

1. **Offset vs cursor pagination?** Cursor is O(1) per page and stable under inserts; offset gets slower per page and duplicates or skips items.
2. **How did you find the slow query?** `explain("executionStats")`: COLLSCAN vs IXSCAN, docsExamined vs nReturned.
3. **Compound index field order?** ESR: Equality, Sort, Range.
4. **Why a unique index if the code already checks?** The race condition between check and insert.
5. **Retry safely?** Only transient errors and idempotent operations, with exponential backoff + jitter, at one layer.
6. **Circuit breaker states?** Closed → Open (fail fast) → Half-open (one trial) → Closed/Open.
7. **Rate limit vs quota?** System protection vs business limit.
8. **Why Redis for rate limits?** Shared counters across instances; atomic INCR.
9. **Cache invalidation strategies?** TTL, versioned keys, explicit delete, write-through.
10. **Cache stampede?** Many misses at once cause duplicate work; fix with single-flight or locks.
11. **Why a queue for AI calls?** Global concurrency control, load levelling, decoupling, scaling workers separately.
12. **What makes a service stateless, and why care?** No local disk or memory state, so it can be scaled, replaced and load-balanced freely.
13. **What if Redis goes down?** Graceful degradation: fail open, report "degraded", stay ready.
14. **How do you validate uploads?** Size limit, allowlisted type, **magic bytes**, server-generated filenames.
