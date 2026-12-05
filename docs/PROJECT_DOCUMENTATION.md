# ProPrep AI: Project Documentation

> AI-powered interview preparation platform, built as a production-style MERN application and run on a local Kubernetes cluster with CI/CD, GitOps and observability.

---

## Table of contents

1. [What the project is](#1-what-the-project-is)
2. [Features](#2-features)
3. [Tech stack and why each piece was chosen](#3-tech-stack-and-why-each-piece-was-chosen)
4. [High-level architecture (HLD)](#4-high-level-architecture-hld)
5. [Low-level design (LLD)](#5-low-level-design-lld)
   - 5.1 Request pipeline (Express middleware order)
   - 5.2 Authentication: access token + rotating refresh token
   - 5.3 AI generation: queue, retry and circuit breaker
   - 5.4 Caching (cache-aside)
   - 5.5 Abuse protection: rate limits + daily AI quota
   - 5.6 Data model
   - 5.7 Cursor pagination
   - 5.8 File uploads and object storage
   - 5.9 Voice mock interview flow
   - 5.10 Frontend architecture
6. [API reference](#6-api-reference)
7. [Security](#7-security)
8. [Testing](#8-testing)
9. [Containers (Docker)](#9-containers-docker)
10. [Kubernetes deployment](#10-kubernetes-deployment)
11. [CI/CD and GitOps](#11-cicd-and-gitops)
12. [Observability: metrics, logs, dashboards](#12-observability-metrics-logs-dashboards)
13. [Reliability features](#13-reliability-features)
14. [Folder structure](#14-folder-structure)
15. [Configuration (environment variables)](#15-configuration-environment-variables)
16. [How to run](#16-how-to-run)
17. [Design decisions summary (the "why" table)](#17-design-decisions-summary-the-why-table)
18. [Known limitations and next steps](#18-known-limitations-and-next-steps)

---

## 1. What the project is

**ProPrep AI** helps a candidate prepare for technical interviews. The user enters a **target role, years of experience and topics**, and the app uses a large language model to generate:

- **Q&A sessions**: role-specific interview questions with model answers, plus a deeper AI "concept explanation" for any question.
- **MCQ mock tests**: multiple-choice questions with instant scoring and an explanation for every answer.
- **Voice mock interviews**: the AI asks questions out loud, the user answers by speaking, the speech is transcribed, and the AI returns a rating, strengths, improvements and an ideal answer per question.
- **Personalised study material**: after a test or interview, YouTube videos, articles and practice links targeted at the weak topics.

**Problem it solves:** generic question banks are not tailored to a person's role or level, and practising *speaking* answers is hard alone. ProPrep AI personalises the content and gives feedback.

**Engineering goal:** beyond the features, the project was hardened step by step into a **production-style system**: security, validation, caching, queues, resilience, tests, containers, Kubernetes, CI/CD, GitOps and monitoring. All of it runs on a single local machine (minikube).

---

## 2. Features

| Area | Feature |
|---|---|
| Accounts | Sign up with optional profile photo, log in, log out (all devices), silent session refresh |
| Q&A sessions | Generate 10 questions with answers; "generate 10 more"; pin important questions (pinned float to top); AI concept explanation in a side drawer with syntax-highlighted code |
| Mock tests | Generate MCQs; answer; submit with confirmation if unanswered; score + verdict; per-question correct/incorrect view with explanation; retake |
| Mock interviews | AI speaks each question (browser speech synthesis); user records answer (MediaRecorder) → Sarvam speech-to-text; AI feedback with overall rating, strengths, improvements, per-question feedback |
| Study material | AI-curated learning resources based on wrong answers / weak areas |
| Dashboard | Overview counts, tabs (state kept in URL `?tab=`), skeleton loaders, empty states, optimistic delete with rollback |
| UX quality | Route guards, 404 page, error boundary, toasts, keyboard accessible dialogs (Escape, focus ring), reduced-motion support, responsive mobile layout |

---

## 3. Tech stack and why each piece was chosen

### Frontend (`Client/`)

| Tech | Why |
|---|---|
| **React 19 + Vite** | Component model; Vite gives near-instant dev server and optimised production bundles (code splitting via lazy routes). |
| **React Router** | Client-side routing, protected routes, lazy-loaded pages. |
| **Tailwind CSS v4** | Utility-first styling; a small design system (`.btn-*`, `.card`, `.badge`, brand colour palette) defined once in `index.css` via `@theme`, so the whole app looks consistent. |
| **@tailwindcss/typography** | Clean formatting for AI-generated markdown answers. |
| **Framer Motion** | Subtle entrance animations (respects `prefers-reduced-motion`). |
| **Axios** | Interceptors: attach the access token, and transparently refresh it on 401. |
| **react-markdown + remark-gfm + react-syntax-highlighter (PrismLight)** | Render AI answers with tables and highlighted code. PrismLight + only ~20 registered languages cut that chunk from ~817 kB to ~285 kB. |
| **react-hot-toast** | Non-blocking success/error notifications. |
| **lucide-react** | One consistent icon set. |
| **Inter (self-hosted via @fontsource)** | Professional typography with no third-party font request (privacy and works offline). |
| **Vitest + React Testing Library** | Fast tests that share Vite's config; test behaviour the way a user sees it. |

### Backend (`server/`)

| Tech | Why |
|---|---|
| **Node.js + Express 5** | Non-blocking I/O suits an API that mostly waits on DB / AI calls. Express 5 forwards errors thrown in async handlers to the error middleware (no try/catch boilerplate). |
| **MongoDB + Mongoose 8** | Document model fits nested AI output (questions, options, feedback objects); schemas + indexes via Mongoose. |
| **Redis (ioredis)** | One shared, fast store for cache, rate-limit counters, AI quota counters and the job queue. Shared across all API pods. |
| **BullMQ** | Redis-backed job queue for AI calls: global concurrency/rate control across pods, separate worker process. |
| **Groq API (Llama 3.3 70B)** | Very fast LLM inference with an OpenAI-compatible API. |
| **opossum** | Circuit breaker around Groq. |
| **Sarvam AI** | Speech-to-text for the voice interview (good support for Indian English accents). |
| **zod** | Validate request bodies/params/queries **and** environment variables at startup (fail fast). |
| **jsonwebtoken + bcryptjs** | Stateless auth with short-lived access tokens; slow password hashing (12 rounds). |
| **helmet, cors, express-rate-limit + rate-limit-redis** | Security headers, origin allow-list, distributed rate limits. |
| **multer + magic-byte check** | Image/audio uploads with size limits; file type verified from content, not the client-supplied name. |
| **@aws-sdk/client-s3 → RustFS** | S3-compatible object storage so uploads survive pod restarts and work with many replicas. |
| **pino / pino-http** | Fast structured JSON logs with a request id (`reqId`) on every line. |
| **prom-client** | Prometheus metrics endpoint. |
| **Jest + Supertest + mongodb-memory-server + nock** | Unit + integration tests with a real in-memory MongoDB and mocked external HTTP (no real AI calls in tests). |

### Infrastructure

| Tech | Why |
|---|---|
| **Docker (multi-stage, non-root)** | Same artifact everywhere; small, hardened images. |
| **docker-compose** | Run the whole stack locally with one command. |
| **nginx (unprivileged)** | Serves the built React app, caches static assets, SPA fallback; proxies `/api` in compose mode. |
| **Kubernetes (minikube)** | Self-healing, scaling (HPA), rolling updates, probes, config/secrets management. |
| **ingress-nginx** | One entry point; routes `/api` + `/uploads` to API and `/` to web (same origin = no CORS, strict cookies). |
| **GitHub Actions** | CI: lint, audit, test, build, Trivy scan, push images, update manifests. |
| **ArgoCD + Gitea (in-cluster)** | GitOps: the cluster continuously matches what is in git. Gitea gives a local git server so everything stays on the machine. |
| **Prometheus + Grafana + Loki + Alloy** | Metrics, dashboards, and centralised logs. |

---

## 4. High-level architecture (HLD)

### 4.1 Runtime architecture

```mermaid
flowchart LR
    U[User's browser<br/>React SPA]

    subgraph K8S["Kubernetes cluster (minikube) - namespace: proprep"]
        ING[Ingress<br/>ingress-nginx<br/>proprep.localhost]
        WEB[web Deployment<br/>nginx + React build]
        API[api Deployment<br/>Express, 2-6 pods via HPA]
        WRK[worker Deployment<br/>BullMQ AI worker]
        MDB[(MongoDB<br/>PVC 2Gi)]
        RDS[(Redis<br/>cache / limits / quota / queue)]
        S3[(RustFS<br/>S3-compatible storage)]
    end

    GROQ[[Groq LLM API]]
    SARVAM[[Sarvam STT API]]

    U -->|HTTP| ING
    ING -->|/| WEB
    ING -->|/api, /uploads| API
    API --> MDB
    API --> RDS
    API --> S3
    API -->|add job, wait for result| RDS
    RDS -->|job| WRK
    WRK -->|chat completion| GROQ
    API -->|speech-to-text| SARVAM
```

**How a request flows (one sentence):** the browser hits the Ingress; static pages come from the `web` pods; API calls go to an `api` pod, which reads/writes MongoDB, uses Redis for cache, limits and the AI queue; AI jobs are executed by `worker` pods that call Groq; uploaded images live in RustFS.

### 4.2 Delivery and operations architecture

```mermaid
flowchart LR
    DEV[Developer] -->|git push| GH[GitHub repo]
    GH --> CI[GitHub Actions CI<br/>lint, audit, test, build,<br/>Trivy scan]
    CI -->|push images| GHCR[(ghcr.io registry)]
    CI -->|commit new image tags<br/>to k8s/*.yaml| GH

    DEV -->|local: ./push.sh| GITEA[Gitea in cluster<br/>proprep-deploy repo]
    GITEA -->|webhook| ARGO[ArgoCD]
    GH -.->|alternative source| ARGO
    ARGO -->|sync: apply manifests,<br/>prune, self-heal| APP[proprep namespace]

    subgraph MON["namespace: monitoring"]
        PROM[Prometheus] --> GRAF[Grafana]
        ALLOY[Alloy] --> LOKI[Loki] --> GRAF
    end
    PROM -->|scrape /metrics| APP
    ALLOY -->|tail pod logs| APP
```

- **CI** proves the code is good and produces images.
- **GitOps (ArgoCD)** deploys: git is the single source of truth for what runs in the cluster.
- Locally, images are built and loaded into minikube, the tag is bumped in the deploy repo (Gitea), and ArgoCD rolls it out.

---

## 5. Low-level design (LLD)

### 5.1 Request pipeline (Express middleware order)

Order matters: every request passes through these layers top to bottom (`server/app.js`).

```mermaid
flowchart TD
    A[Incoming request] --> B[requestLogger<br/>pino-http, assigns req.id / X-Request-Id]
    B --> C[metrics middleware<br/>times request for Prometheus]
    C --> M{/metrics?}
    M -->|yes| MX[Prometheus text output]
    M -->|no| D[helmet<br/>security headers]
    D --> E[CORS allow-list<br/>credentials: true]
    E --> F[body parsers with size limits<br/>json 1mb, urlencoded 100kb<br/>+ cookieParser]
    F --> G[sanitize<br/>strip $ operators - NoSQL injection]
    G --> H{/healthz or /readyz?}
    H -->|yes| HX[health response]
    H -->|no| I[global rate limit on /api<br/>300 req / 15 min / IP]
    I --> J["/api/v1 router"]
    J --> K[route-level: protect JWT -> rate limit -> AI quota -> zod validate]
    K --> L[controller -> service -> Mongo / Redis / queue]
    L --> N[response]
    J -.->|no match| O[notFound 404]
    L -.->|thrown error| P[central errorHandler<br/>consistent JSON error shape]
```

**Why this order:** logging first, so every later step can log with the request id; security headers and CORS before any work; body limits before parsing to stop memory abuse; sanitising before any DB query; cheap rejections (rate limit, auth, validation) before expensive work (DB, AI); one error handler last so all errors share one response format.

### 5.2 Authentication: access token + rotating refresh token

- **Access token**: JWT, **15 min**, returned in the response body, kept in `localStorage`, sent as `Authorization: Bearer`.
- **Refresh token**: JWT, **7 days**, stored in an **httpOnly cookie** scoped to `path=/api/v1/auth` (JavaScript cannot read it; it's only sent to auth endpoints).
- **Rotation**: every `/auth/refresh` issues a new refresh token.
- **Revocation**: each user has a `tokenVersion`; refresh tokens embed it. Logout increments it → every old refresh token becomes invalid (logs out all devices).
- **Timing-attack defence**: login compares against a dummy bcrypt hash when the email doesn't exist, so response time doesn't reveal which emails are registered.

```mermaid
sequenceDiagram
    participant B as Browser (axios)
    participant A as API
    participant DB as MongoDB

    B->>A: POST /auth/login {email, password}
    A->>DB: find user (+password, +tokenVersion)
    A->>A: bcrypt.compare
    A-->>B: 200 {token: access(15m)} + Set-Cookie refresh(7d, httpOnly)

    B->>A: GET /sessions/my-sessions (Bearer access)
    A-->>B: 200 data

    Note over B,A: 15 minutes later the access token expires
    B->>A: GET /sessions/my-sessions (expired token)
    A-->>B: 401
    B->>A: POST /auth/refresh (cookie sent automatically)
    A->>DB: user.tokenVersion == token.v ?
    A-->>B: 200 {token: new access} + new refresh cookie (rotation)
    B->>A: retry original request with new token
    A-->>B: 200 data

    Note over B: If 5 requests get 401 together,<br/>they share ONE refresh call (single in-flight promise)
```

**Frontend side:** `ProtectedRoute` shows a loader while the session is being restored, then either renders the page or redirects to `/login` remembering the target page (`state.from`), so after login the user lands where they wanted to go.

### 5.3 AI generation: queue, retry and circuit breaker

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API pod
    participant R as Redis (BullMQ)
    participant W as Worker pod
    participant G as Groq

    C->>A: POST /api/v1/ai/generate-questions
    A->>A: protect -> rate limit (10/min) -> daily quota (50/day) -> zod
    A->>R: queue.add(job {prompt, expectedType})
    A->>R: job.waitUntilFinished (max 110s)
    R->>W: deliver job (limiter: 30 jobs/min GLOBAL, concurrency 4/worker)
    W->>W: circuit breaker closed?
    W->>G: chat completion (timeout 30s)
    alt transient failure (network, 429, 5xx)
        W->>G: retry with exponential backoff + jitter (max 2 retries)
    end
    G-->>W: text
    W->>W: clean + parse JSON (strip code fences, trailing commas)
    W-->>R: job result
    R-->>A: result
    A->>A: save to MongoDB, invalidate list cache
    A-->>C: 200 JSON
```

Key design points:

- **Why a queue:** Groq's free tier allows ~30 requests/min. With several API pods, per-pod limits don't add up correctly; the **BullMQ limiter lives in Redis**, so it is global across all pods. Bursts wait in line instead of all failing with 429.
- **Request-reply over a queue:** the HTTP request waits for the job result, so the frontend API contract did not change. The fully async version (202 + job id + push via SSE/WebSocket) is a documented next step.
- **Retry at ONE layer only:** retries happen inside the Groq client (2 retries); BullMQ job `attempts: 1`. Retrying at every layer multiplies calls (3×3×3 = 27).
- **Circuit breaker states:** CLOSED (normal) → OPEN when ≥50% of at least 5 calls fail (fail instantly with 503 for 30s) → HALF_OPEN (one trial call). 4xx errors caused by our own request don't trip it.
- **Graceful degradation:** if Redis is unavailable, the API calls Groq directly.
- **Separate worker deployment:** AI jobs are slow but light on CPU; HTTP is fast. They scale independently (`RUN_WORKER_IN_PROCESS=false` on the API in Kubernetes).

### 5.4 Caching (cache-aside)

```mermaid
flowchart TD
    R[Read request] --> K{key in Redis?}
    K -->|hit| RET[return cached value]
    K -->|miss| IF{same key already<br/>being computed?}
    IF -->|yes| WAIT[await the same promise<br/>single-flight]
    IF -->|no| COMP[query MongoDB / call AI]
    COMP --> SET[SET key value EX ttl]
    SET --> RET
    WR[Write: create / delete] --> INV[INCR namespace version<br/>list:sessions:userId:v7 -> v8]
```

| What is cached | Key | TTL | Invalidation |
|---|---|---|---|
| Dashboard lists (sessions/tests/interviews) | `list:<type>:<userId>:v<version>:limit<n>` | 60 s | **Versioned keys**: bump version on write (O(1), no key scanning) |
| AI concept explanations | `ai:explain:<sha256(model+prompt)>` | 7 days | **Content-addressed**: same input → same answer; nothing to invalidate |

- **Stampede protection:** 100 simultaneous misses on the same key share one computation.
- **Fail open:** if Redis is down, it behaves like a cache miss; the app keeps working, only slower.
- Cache hits/misses are exported to Prometheus (`cache_requests_total`).

### 5.5 Abuse protection: rate limits + daily AI quota

| Limiter | Scope | Limit | Purpose |
|---|---|---|---|
| global | `/api/*` per IP | 300 / 15 min | General DoS / scraping protection |
| auth | login / register per IP | 10 failed / 15 min (successes not counted) | Brute-force protection |
| upload | image upload per IP | 20 / hour | Public endpoint (used at signup) |
| ai | AI + Sarvam routes per user | 10 / min (configurable) | Burst protection on a paid API |
| **AI quota** | per user per UTC day | 50 / day (configurable) | **Business limit** (like a SaaS plan) |

- Counters live in **Redis**, so limits are shared across all API pods (with an in-memory fallback).
- **Quota implementation:** `MULTI { INCR quota:ai:<user>:<date>; EXPIRE key 2d NX }`. INCR is atomic (no read-then-write race). The TTL cleans up old keys (no cron job). A rejected request is decremented back, and **failed AI calls (5xx) are refunded**.
- Response headers `X-AI-Quota-Limit` / `X-AI-Quota-Remaining`.
- **Fail-open choice:** if Redis fails, requests are allowed (availability over strictness for this product).

### 5.6 Data model

```mermaid
erDiagram
    USER ||--o{ SESSION : owns
    USER ||--o{ MOCK_TEST : owns
    USER ||--o{ MOCK_INTERVIEW : owns
    SESSION ||--o{ QUESTION : contains

    USER {
        ObjectId _id
        string name
        string email "unique, case-insensitive index"
        string password "bcrypt hash, select:false"
        string profileImageUrl
        number tokenVersion "refresh-token revocation, select:false"
    }
    SESSION {
        ObjectId user
        string role
        string experience
        string topicsToFocus
        string description
        ObjectIdArray questions
        date createdAt
    }
    QUESTION {
        ObjectId session
        string question
        string answer
        string note
        bool isPinned
    }
    MOCK_TEST {
        ObjectId user
        string role
        string experience
        string topicsToFocus
        array questions "embedded: question, options[4], correctOptionIndex, explanation"
        mixed studyMaterial
    }
    MOCK_INTERVIEW {
        ObjectId user
        string role
        string experience
        string topicsToFocus
        stringArray questions
        string status "in-progress | completed"
        mixed feedback
        date completedAt
        mixed studyMaterial
    }
```

**Modelling choices:**
- **Questions of a session are a separate collection** (referenced) because they are individually updated (pin, note) and appended ("generate 10 more").
- **Mock-test questions are embedded** because they are always read and written together with the test.
- **Indexes follow the ESR rule (Equality, Sort, Range):** `{ user: 1, createdAt: -1, _id: -1 }` serves "my items, newest first" with cursor pagination as an index scan (no collection scan, no in-memory sort). Questions: `{ session: 1, isPinned: -1, createdAt: 1 }` (pinned first).
- **Email uniqueness with a case-insensitive collation index**, so `John@x.com` and `john@x.com` can't both register.
- Sensitive fields (`password`, `tokenVersion`) are `select: false`, so they're never returned by accident.

### 5.7 Cursor pagination

`GET /sessions/my-sessions?limit=12&cursor=<base64url(createdAt|_id)>`

- Query: "items **older than** the last one I saw": `createdAt < c OR (createdAt == c AND _id < id)`; fetch `limit + 1` to know `hasMore`.
- **Why not offset (`skip`)?** `skip(10000)` still walks 10,000 entries, and inserts/deletes during paging cause duplicated or skipped items. A cursor is stable and uses the index directly.

### 5.8 File uploads and object storage

```mermaid
flowchart LR
    B[Browser] -->|multipart image| API
    API -->|multer: size limit, memory| CHK{magic bytes =<br/>jpeg/png/gif/webp?}
    CHK -->|no| REJ[400]
    CHK -->|yes| KEY[server-generated key<br/>timestamp-uuid.ext]
    KEY --> DRV{STORAGE_DRIVER}
    DRV -->|s3| S3[(RustFS bucket)]
    DRV -->|local| DISK[(uploads/ folder)]
    B2[Browser] -->|GET /uploads/key| API2[API]
    API2 -->|regex-validated key,<br/>stream from storage| B2
```

- **Why object storage:** with 2+ API pods and a read-only container filesystem, a local `uploads/` folder doesn't work (each pod would have different files and they're lost on restart).
- **Security:** the client's filename/MIME type is never trusted; the type is detected from the file's first bytes. Keys are server-generated and validated with a strict regex, which blocks path traversal (`..%2F`).
- **Caching:** keys are never reused, so responses are `Cache-Control: immutable, max-age=1y`.

### 5.9 Voice mock interview flow

```mermaid
sequenceDiagram
    participant U as User
    participant FE as React (MockInterview)
    participant API
    participant S as Sarvam STT
    participant Q as AI queue -> Groq

    FE->>U: speak question (browser speechSynthesis)
    U->>FE: press "Record answer"
    FE->>FE: getUserMedia + MediaRecorder
    U->>FE: press "Stop"
    FE->>API: POST /sarvam/stt (audio, max 10 MB)
    API->>S: transcribe
    S-->>API: text
    API-->>FE: transcript shown in the answer box
    Note over FE: repeat for every question
    FE->>API: POST /ai/generate-mock-interview-feedback (Q&A pairs)
    API->>Q: job
    Q-->>API: rating, strengths, improvements, per-question feedback
    API->>API: save feedback, status = completed
    API-->>FE: feedback screen
```

- Text-to-speech uses the **browser's built-in speech synthesis** (free, instant, no network). A server-side Sarvam TTS endpoint also exists.
- The microphone stream is released when the user leaves the page, and speech is cancelled, so the browser's mic indicator doesn't stay on.

### 5.10 Frontend architecture

```mermaid
flowchart TD
    MAIN[main.jsx] --> EB[ErrorBoundary]
    EB --> UP[UserProvider<br/>context: user, loading, updateUser, clearUser]
    UP --> APP[App.jsx Router + Toaster]
    APP --> L["/ LandingPage"]
    APP --> AUTH["/login, /signup: AuthPage"]
    APP --> PR{ProtectedRoute}
    PR --> D["/dashboard: Dashboard"]
    PR --> IP["/interview-prep/:id: InterviewPrep"]
    PR --> MT["/mock-test/:id: MockTest"]
    PR --> MI["/mock-interview/:id: MockInterview"]
    APP --> NF["* : NotFound"]

    D --> DL[DashboardLayout + Navbar + ProfileInfoCard]
    D --> CARDS[SummaryCard / MockTestSummaryCard / MockInterviewSummaryCard<br/>-> generic ItemCard]
    D --> FORMS[Create*Form -> shared PracticeSetupForm]
    IP --> QC[QuestionCard] & DR[Drawer -> AIResponsePreview]
    subgraph shared["Shared UI kit (components/ui)"]
        LOGO[Logo] --- AV[Avatar] --- SP[Spinner/PageLoader] --- ES[EmptyState] --- BL[BackLink]
    end
```

**Key frontend decisions:**
- **Lazy-loaded routes**: each page is its own JS chunk, so the landing page doesn't download the interview code.
- **Design system in CSS** (`index.css`): brand palette (indigo 50–900), button variants, card, badge, field; one change restyles the whole app.
- **Generic components** (`ItemCard`, `PracticeSetupForm`, `Modal`, `ConfirmationModal`) remove duplicated markup across the three practice types.
- **Optimistic UI**: deleting a card removes it immediately; if the API fails, it is put back and an error toast is shown.
- **URL as state**: the dashboard tab lives in `?tab=`, so refresh, back button and shared links keep the tab.
- **Accessibility**: labels linked to inputs (`useId`), dialogs with `role="dialog"`/`alertdialog`, Escape to close, scroll lock, visible focus ring, `aria-pressed`/`aria-expanded`, `prefers-reduced-motion`.
- **Context split**: the context object lives in `user-context.js` and the provider component in `UserContext.jsx` (keeps React Fast Refresh working and avoids a case-only filename clash on Windows).

---

## 6. API reference

Base path: `/api/v1` (old `/api/...` paths still work but return `Deprecation` + `Link` headers).

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/auth/register` | – | auth rate limit, zod |
| POST | `/auth/login` | – | auth rate limit, zod |
| POST | `/auth/refresh` | refresh cookie | rotates refresh token |
| POST | `/auth/logout` | – | bumps tokenVersion, clears cookie |
| GET | `/auth/profile` | JWT | |
| POST | `/auth/upload-image` | – | upload limit, magic-byte check |
| POST | `/sessions/create` | JWT | |
| GET | `/sessions/my-sessions` | JWT | cursor pagination, cached |
| GET | `/sessions/:id` | JWT | owner only, pinned questions first |
| DELETE | `/sessions/:id` | JWT | deletes its questions too |
| POST | `/questions/add` | JWT | append questions to a session |
| POST | `/questions/:id/pin` | JWT | toggle pin |
| POST | `/questions/:id/note` | JWT | save note |
| POST | `/mock-tests/create` · GET `/mock-tests/my-tests` · GET/DELETE `/mock-tests/:id` | JWT | |
| POST | `/mock-interviews/create` · GET `/mock-interviews/my-interviews` · GET/DELETE `/mock-interviews/:id` | JWT | |
| POST | `/ai/generate-questions` | JWT + ai limit + quota | queue → Groq |
| POST | `/ai/generate-explanation` | JWT + ai limit + quota | cached 7 days |
| POST | `/ai/generate-mock-test` | JWT + ai limit + quota | |
| POST | `/ai/generate-mock-interview-questions` | JWT + ai limit + quota | |
| POST | `/ai/generate-mock-interview-feedback` | JWT + ai limit + quota | marks interview completed |
| POST | `/ai/generate-study-material` | JWT + ai limit + quota | |
| POST | `/sarvam/stt` | JWT + ai limit | audio ≤ 10 MB |
| POST | `/sarvam/tts` | JWT + ai limit | |
| GET | `/healthz` | – | liveness: process alive |
| GET | `/readyz` | – | readiness: Mongo up and not shutting down; reports Redis, breaker, queue |
| GET | `/metrics` | internal only | Prometheus format; not exposed by the Ingress |
| GET | `/uploads/:key` | – | streams from storage |

**Error format** (from the central error handler): consistent JSON with a message, an error code and the request id, so a user-reported error can be matched to its log lines.

---

## 7. Security

| Threat | Mitigation |
|---|---|
| Stolen access token | Short life (15 min) |
| XSS stealing the session | Refresh token in **httpOnly** cookie, scoped path, SameSite |
| Session after logout | `tokenVersion` revocation + refresh rotation |
| Password leaks | bcrypt, 12 rounds; password `select:false` |
| User enumeration | Same error + equalised timing on login |
| Brute force | auth limiter (failed attempts only) |
| NoSQL injection (`{"$ne": null}`) | `sanitize` middleware strips `$`/`.` keys + zod validation |
| Invalid / oversized input | zod schemas on body/params/query; body size limits |
| Malicious uploads | magic-byte type detection, size limits, server-generated keys, path-traversal-proof regex |
| Cross-site API calls | CORS allow-list (no `*`), credentials only for listed origins |
| Clickjacking / sniffing | helmet headers; nginx security headers on the web app |
| Leaked config | `.env` git-ignored; Kubernetes **Secrets** created by script without printing values; env validated at startup |
| Vulnerable dependencies | `npm audit` in CI; **Trivy** image scan; GitHub Actions pinned to commit SHAs |
| Container breakout | non-root users, `readOnlyRootFilesystem`, `allowPrivilegeEscalation: false`, seccomp `RuntimeDefault`, dropped capabilities |
| Internal endpoints | `/metrics` not routed by Ingress or nginx |
| Cost abuse of AI | per-minute limit + daily quota per user + global queue limiter |

---

## 8. Testing

| Layer | Tooling | What is covered |
|---|---|---|
| Server unit | Jest | cache, retry/backoff, Groq JSON parsing, pagination cursor, sanitize, validators, image type detection |
| Server integration | Jest + Supertest + **mongodb-memory-server** + **nock** | auth (register/login/refresh/rotation/logout), sessions, mock tests/interviews, AI routes, uploads, security headers/CORS/injection, rate limits, Redis + queue + quota, health, metrics, Sarvam |
| Client | Vitest + React Testing Library | axios refresh interceptor, helpers, ErrorBoundary, ProtectedRoute (loader / redirect / render), Dashboard (list, empty state, optimistic rollback) |

**Current results:** server **124 passed** (3 skipped: tests that need a real Redis run in CI); client **22 passed**.

**Why these choices:**
- **Integration tests over mocks for the DB**: an in-memory real MongoDB catches query/index/schema problems that mocks hide.
- **nock** blocks real network calls, so tests are fast, free (no AI credits) and deterministic; error paths (429, 500, timeouts) can be simulated.
- `app.js` is separate from `server.js` so Supertest can test the app without opening a port.

---

## 9. Containers (Docker)

- **API image**: multi-stage (`deps` installs production dependencies only → `runtime`), Node alpine, runs as `node` user, `HEALTHCHECK`. The same image runs the **API** (`node server.js`) and the **worker** (`node worker.js`).
- **Web image**: stage 1 builds the React app with Node; stage 2 is **nginx-unprivileged** (port 8080, user 101) serving only the static files. Long-term caching for hashed `/assets/`, SPA fallback `try_files ... /index.html`, gzip, security headers, `/nginx-health`.
- **docker-compose**: mongo, redis, object-storage (RustFS), api, worker, web, with named volumes, healthchecks, read-only filesystems, tmpfs and resource limits.

**Why multi-stage:** build tools and dev dependencies never reach the final image, so it's smaller and has a smaller attack surface.

---

## 10. Kubernetes deployment

Manifests live in `k8s/`, numbered by apply order:

| File | Resources | Notes |
|---|---|---|
| `00-namespace.yaml` | Namespace `proprep` | isolation |
| `01-configmap.yaml` | ConfigMap `app-config` | non-secret config (S3 endpoint, CORS origins, flags) |
| `create-secrets.sh` | Secret `app-secrets` | JWT secrets, Groq/Sarvam keys, S3 keys: created from `.env` without printing values |
| `10-mongo.yaml` | PVC 2Gi + Deployment + Service | persistent data |
| `11-redis.yaml` | PVC 1Gi + Deployment + Service | |
| `12-object-storage.yaml` | PVC 2Gi + Deployment (RustFS) + Service | |
| `20-api.yaml` | Deployment + Service :8000 | probes, resources, preStop, security context, Prometheus annotations |
| `21-worker.yaml` | Deployment (1 replica) | same image, `node worker.js` |
| `22-web.yaml` | Deployment + Service :8080 | nginx |
| `30-hpa.yaml` | HorizontalPodAutoscaler | api: **min 2, max 6**, target **60% CPU**, fast scale-up, 120s scale-down window |
| `40-ingress.yaml` | Ingress `proprep.localhost` | `/api` + `/uploads` → api, `/` → web; 130s proxy timeout for AI; 12 MB body for audio |

**Probes (API):**
- **startup** `/healthz`: up to 60s to boot.
- **liveness** `/healthz` (checks nothing external): restart only if the process is stuck. Timeout 5s × 3 failures, a lesson from the HPA load test: with the 1s default, busy pods (bcrypt) were restarted mid-spike, causing a cascading failure.
- **readiness** `/readyz` (checks Mongo, returns 503 during shutdown): a pod is removed from load balancing without being restarted.
- **preStop sleep 5s** + graceful shutdown in `server.js`: no requests are dropped during rolling updates.

**Why min 2 replicas:** one pod can die or be replaced during a deploy with zero downtime.

---

## 11. CI/CD and GitOps

### CI pipeline (`.github/workflows/ci.yml`)

```mermaid
flowchart LR
    P[push / PR] --> S[server job<br/>npm ci, lint, audit,<br/>tests + coverage, Redis service]
    P --> C[client job<br/>npm ci, test, audit, build]
    S --> D[docker job matrix: api, web<br/>buildx, metadata tags,<br/>Trivy scan]
    C --> D
    D -->|main only| PUSH[push to ghcr.io<br/>tag sha-xxxxxxx]
    PUSH --> G[deploy job<br/>sed new tags into k8s/*.yaml<br/>commit + push]
    G --> A[ArgoCD sees git change -> syncs]
```

- **Images are only built from code that passed tests** (`needs: [server, client]`).
- **All third-party actions are pinned to a commit SHA**, not a moving tag (supply-chain protection).
- **Immutable tags** `sha-<commit>`: you always know exactly which code is running, and rollback is a git revert.
- The deploy job's commit uses `GITHUB_TOKEN`, which doesn't trigger another workflow run (no loop); a `concurrency` group serialises deploys.

### GitOps with ArgoCD

- ArgoCD `Application` points to the manifests folder in git (`gitops/application-local.yaml` → in-cluster Gitea repo; `application-github.yaml` → the GitHub repo).
- **automated sync + `prune: true`** (deleted from git → deleted from cluster) **+ `selfHeal: true`** (manual `kubectl edit` is reverted to git).
- **Sync waves** order the rollout: namespace (−1) → config, data stores (0) → apps (1) → HPA, Ingress (2).
- **Gitea webhook** → ArgoCD syncs within seconds instead of waiting for the 3-minute poll.

**Why GitOps instead of `kubectl apply` from CI:** the cluster pulls its state from git, so CI never needs cluster credentials; every change is reviewed, versioned and auditable; drift is corrected automatically; rollback = `git revert`.

---

## 12. Observability: metrics, logs, dashboards

```mermaid
flowchart LR
    API[api pods /metrics] -->|scrape every 15s<br/>kubernetes_sd + pod annotations| PROM[Prometheus]
    WRK[worker pods] --> PROM
    PODS[all pod stdout JSON logs] --> ALLOY[Grafana Alloy<br/>tails logs, adds labels]
    ALLOY --> LOKI[Loki]
    PROM --> GRAF[Grafana<br/>provisioned datasources + dashboard]
    LOKI --> GRAF
```

**Custom metrics (prom-client):**

| Metric | Type | Used for |
|---|---|---|
| `http_request_duration_seconds` (method, route, status) | Histogram | request rate, error rate, latency percentiles (RED) |
| `ai_job_duration_seconds` (outcome) | Histogram | AI latency p50/p95, success vs failure |
| `ai_queue_jobs` (state) | Gauge | queue depth (waiting/active/failed) |
| `ai_circuit_breaker_state` | Gauge | is Groq considered down? |
| `cache_requests_total` (cache, result) | Counter | cache hit ratio |
| `requests_rejected_total` (reason) | Counter | rate limit / quota rejections |
| default Node metrics | | event-loop lag, heap, CPU |

- Route labels use the **route pattern** (`/sessions/:id`), not the raw URL, to avoid **high-cardinality** labels that would explode Prometheus memory.
- **Grafana dashboard "ProPrep API"** (generated from `monitoring/dashboards/generate.py`, provisioned as code): Overview (RED), Traffic and latency, AI pipeline, Cache and abuse protection, Node.js runtime, Logs.
- **Logs:** pino JSON lines with `reqId`; Alloy ships them to Loki; in Grafana you can filter by level and jump from a metric spike to the matching logs. `/metrics` scrapes are not logged (noise).

---

## 13. Reliability features

| Feature | Where | Why |
|---|---|---|
| Env validation (zod) at startup | `config/env.js` | crash immediately with a clear message instead of failing later |
| Graceful shutdown | `server.js`, `worker.js` | on SIGTERM: stop accepting, report not-ready, finish in-flight requests/jobs, close DB/Redis |
| Health vs readiness split | `/healthz`, `/readyz` | DB outage removes pods from traffic instead of restarting them all |
| Timeouts everywhere | Groq 30s, queue wait 110s, Ingress 130s | nothing hangs forever; outer timeouts > inner ones |
| Retry with backoff + jitter | `utils/retry.js` | survive transient errors without synchronised retry storms |
| Circuit breaker | `services/ai/groqClient.js` | fail fast when Groq is down, let it recover |
| Fail-open Redis | cache, limiter, quota | Redis outage degrades performance, not availability |
| HPA + 2 min replicas | `k8s/30-hpa.yaml` | handle load spikes, survive pod loss |
| Resource requests/limits | all Deployments | fair scheduling; one pod can't starve the node |
| Persistent volumes | Mongo, Redis, RustFS | data survives pod restarts |
| Frontend ErrorBoundary | `components/ErrorBoundary.jsx` | a render error shows a recovery screen, not a blank page |

---

## 14. Folder structure

```
ProPrep-AI/
├── Client/                     React app
│   ├── src/
│   │   ├── Pages/              LandingPage, Auth, Home (Dashboard + create forms),
│   │   │                       InterviewPrep, MockTest, MockInterview, NotFound
│   │   ├── components/         ui/ (Logo, Avatar, Spinner, EmptyState, BackLink),
│   │   │                       Cards/, Inputs/, Layouts/, routing/ProtectedRoute,
│   │   │                       Modal, Drawer, ErrorBoundary, StudyMaterial/
│   │   ├── context/            user-context.js (context), UserContext.jsx (provider)
│   │   ├── hooks/              useDocumentTitle
│   │   ├── utils/              axiosInstance (refresh interceptor), apiPath, helper, data
│   │   └── index.css           Tailwind v4 design system
│   ├── nginx/                  default.conf, security-headers.conf
│   └── Dockerfile
├── server/
│   ├── app.js                  Express app + middleware pipeline
│   ├── server.js               start, connect DB/Redis, graceful shutdown
│   ├── worker.js               standalone BullMQ worker
│   ├── config/                 env (zod), db, redis, logger
│   ├── routes/                 versioned routers
│   ├── controllers/            request handlers
│   ├── middlewares/            auth, rateLimiter, aiQuota, validate, sanitize,
│   │                           upload, requestLogger, metrics, errorHandler
│   ├── services/               ai/groqClient, queue/aiQueue, cache, storage,
│   │                           userLists, metrics
│   ├── models/                 User, Session, Question, MockTest, MockInterview
│   ├── validators/             zod schemas
│   ├── utils/                  AppError, tokens, retry, pagination, prompts
│   ├── tests/                  unit/, integration/, helpers/, setup/
│   └── Dockerfile
├── k8s/                        Kubernetes manifests + create-secrets.sh
├── gitops/                     ArgoCD Application/Project, Gitea setup
├── monitoring/                 Prometheus, Loki, Alloy, Grafana + dashboard generator
├── .github/workflows/ci.yml    CI/CD pipeline
├── docker-compose.yml          whole stack locally
└── docs/                       this documentation, interview Q&A, phase notes
```

---

## 15. Configuration (environment variables)

Validated by zod in `server/config/env.js`; the app refuses to start if a required one is missing.

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | development | mode |
| `PORT` | 8000 | API port |
| `MONGO_URI` | required | database |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | required | token signing (different secrets) |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | 15m / 7d | token lifetimes |
| `COOKIE_SECURE`, `COOKIE_SAMESITE` | by env | refresh cookie flags |
| `CORS_ORIGINS` | – | allowed frontend origins |
| `LOG_LEVEL` | info | pino level |
| `GROQ_API_KEY` | required | LLM |
| `GROQ_TIMEOUT_MS` | 30000 | per-attempt timeout |
| `SARVAM_API_KEY` | optional | speech-to-text |
| `REDIS_URL` | optional | enables cache, distributed limits, quota, queue |
| `AI_DAILY_QUOTA` / `AI_PER_MINUTE` | 50 / 10 | per-user AI limits |
| `AI_CONCURRENCY` | 4 | jobs in parallel per worker |
| `RUN_WORKER_IN_PROCESS` | true | false in k8s (separate worker pods) |
| `STORAGE_DRIVER` | local | `s3` in compose/k8s |
| `S3_*` | – | endpoint, bucket, keys for RustFS |

---

## 16. How to run

**Option A: plain dev**
```bash
cd server && npm install && npm run dev      # needs server/.env
cd Client && npm install && npm run dev      # http://localhost:5173
```

**Option B: docker-compose (full stack)**
```bash
docker compose up -d --build                  # web on the port defined in docker-compose.yml
```

**Option C: Kubernetes (minikube) with GitOps**
```bash
minikube start -p proprep
minikube -p proprep addons enable ingress
docker build -t proprep-api:<tag> ./server && minikube -p proprep image load proprep-api:<tag>
docker build -t proprep-web:<tag> ./Client && minikube -p proprep image load proprep-web:<tag>
./k8s/create-secrets.sh                       # Secret from .env, values never printed
kubectl apply -f gitops/                      # ArgoCD app -> syncs k8s/ from git
kubectl -n ingress-nginx port-forward svc/ingress-nginx-controller 8081:80
# open http://proprep.localhost:8081
```
To deploy a new version: bump the image tag in the deploy repo's `k8s/*.yaml`, commit, `./push.sh` → ArgoCD rolls it out.

**Monitoring:** `kubectl apply -f monitoring/` (after `monitoring/create-secrets.sh`), then port-forward Grafana.

**Tests:** `cd server && npm test` · `cd Client && npm test`

---

## 17. Design decisions summary (the "why" table)

| Decision | Alternative | Why this one |
|---|---|---|
| JWT access + httpOnly refresh cookie | session in server memory / only long JWT | stateless & scalable across pods; short access token limits damage; cookie hidden from JS |
| `tokenVersion` revocation | token blacklist table | one integer per user, O(1) check, logs out all devices |
| Redis for cache, limits, quota, queue | per-pod memory | shared state across all replicas; one dependency for four needs |
| Cache-aside + versioned keys | delete keys by pattern (`SCAN`) | O(1) invalidation, no scanning; TTL as safety net |
| BullMQ queue for AI | call Groq inline | global rate limit across pods, load levelling, separate scaling |
| Retry in one layer only | retry everywhere | avoids multiplying calls during an outage |
| Circuit breaker | only retries | fail fast, protect the provider and our resources |
| Cursor pagination | skip/limit | constant speed, stable under inserts |
| zod validation | manual `if` checks | one schema = validation + clear errors; also validates env |
| S3-compatible storage | local disk | works with many pods & read-only filesystem |
| Separate worker Deployment | worker inside API | different workloads scale independently |
| Liveness without dependencies | liveness checks DB | DB outage shouldn't restart every pod |
| HPA min 2 | 1 replica | zero-downtime deploys, survives a pod failure |
| GitOps (ArgoCD) | `kubectl apply` in CI | pull-based, auditable, self-healing, no cluster creds in CI |
| SHA-pinned actions + Trivy | tags, no scan | supply-chain safety, catch CVEs before deploy |
| Prometheus + Loki + Grafana | logs only | metrics answer "is something wrong?", logs answer "why?" |
| Route-pattern metric labels | raw URLs | prevents high cardinality |
| PrismLight syntax highlighter | full Prism | ~65% smaller chunk |
| Optimistic delete | wait for server | instant UI; rollback keeps it correct |

---

## 18. Known limitations and next steps

- **AI requests are synchronous over the queue** (the HTTP request waits up to ~110s). Next: return `202 + jobId` and stream progress with Server-Sent Events.
- **Single replicas of MongoDB/Redis/RustFS** in the local cluster. In production: MongoDB replica set (or Atlas), Redis Sentinel/managed Redis, real S3.
- **Logout invalidates all devices** (by design of `tokenVersion`). Per-device logout needs a server-side list of refresh-token ids.
- **No HTTPS locally**. In production: cert-manager + Let's Encrypt on the Ingress (cookies then `Secure`).
- **ingress-nginx is retired upstream**; migrating to the **Gateway API** (HTTPRoute) is the long-term path.
- `react-syntax-highlighter` pulls an older prismjs with a moderate advisory; upgrade when a fixed major is adopted.
- Alerting (Alertmanager rules for error rate, latency, breaker open) is the natural next step after the dashboards.
