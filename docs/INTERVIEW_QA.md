# ProPrep AI: Interview Questions and Answers

> How to use this: read an answer, close the file, and say it out loud in your own words. Interviewers reward **clear reasoning ("I did X because Y; the trade-off was Z")** much more than memorised text.
> Numbers to remember are in **bold**.

---

## Contents

1. [Project overview and pitch](#1-project-overview-and-pitch)
2. [Architecture](#2-architecture)
3. [Frontend (React)](#3-frontend-react)
4. [Backend (Node.js / Express)](#4-backend-nodejs--express)
5. [Database (MongoDB)](#5-database-mongodb)
6. [Authentication and security](#6-authentication-and-security)
7. [AI integration (Groq, Sarvam)](#7-ai-integration-groq-sarvam)
8. [Redis: caching, rate limiting, quota](#8-redis-caching-rate-limiting-quota)
9. [Queues and resilience (BullMQ, retry, circuit breaker)](#9-queues-and-resilience-bullmq-retry-circuit-breaker)
10. [Testing](#10-testing)
11. [Docker](#11-docker)
12. [Kubernetes](#12-kubernetes)
13. [CI/CD](#13-cicd)
14. [GitOps (ArgoCD)](#14-gitops-argocd)
15. [Observability (Prometheus, Grafana, Loki)](#15-observability-prometheus-grafana-loki)
16. [Scaling and system design follow-ups](#16-scaling-and-system-design-follow-ups)
17. [Behavioural / challenges](#17-behavioural--challenges)
18. [Rapid-fire one-liners](#18-rapid-fire-one-liners)

---

## 1. Project overview and pitch

**Q1. Tell me about your project (30-second pitch).**
> ProPrep AI is an AI-powered interview preparation platform. A user enters their target role, experience and topics, and the app generates role-specific interview questions with answers, MCQ mock tests with instant scoring, and voice mock interviews where the AI asks questions out loud, I transcribe the spoken answer, and the AI gives a rating and feedback. It's built with React, Node/Express, MongoDB and Redis, uses the Groq LLM API, and I deployed it on Kubernetes with a CI/CD pipeline, GitOps through ArgoCD, and monitoring with Prometheus, Grafana and Loki.

**Q2. Why did you build it?**
> Generic question banks aren't tailored to a person's role or level, and practising *spoken* answers alone is hard. I wanted personalised practice with feedback. On the engineering side, I wanted to take a normal MERN app and learn what makes it production-grade: security, caching, queues, resilience, testing, containers, Kubernetes and monitoring.

**Q3. What was your role?**
> I built it end to end: frontend, backend, database design, the AI integration, and all the DevOps work: Docker, Kubernetes manifests, the CI pipeline, GitOps and observability.

**Q4. What makes it "production-level" and not just a college project?**
> Short answer: it handles failure and scale, not just the happy path. Concretely:
> - **Security**: short-lived JWT plus a rotating httpOnly refresh cookie, input validation with zod, NoSQL-injection sanitising, rate limits, helmet, a CORS allow-list, and secure uploads.
> - **Performance**: Redis caching and cursor pagination with proper indexes.
> - **Resilience**: a job queue for AI calls, retries with backoff, a circuit breaker, timeouts, graceful shutdown, and health/readiness probes.
> - **Quality**: about **146 automated tests** (124 server + 22 client).
> - **Operations**: Docker images, Kubernetes with autoscaling, CI with security scans, GitOps deployment, and metrics, logs and dashboards.

**Q5. What is the hardest part of the project?**
> Making the AI calls reliable. LLM APIs are slow (several seconds), rate-limited (about **30 requests/min** on Groq's free tier) and sometimes fail. I solved it in layers: a BullMQ queue with a **global** rate limiter in Redis, retries with exponential backoff and jitter for temporary errors, a circuit breaker that fails fast when Groq is down, timeouts at every level, and caching of repeated explanations.

---

## 2. Architecture

**Q6. Explain the high-level architecture.**
> The browser loads the React app. All traffic enters through a Kubernetes **Ingress**: `/` goes to the **web** pods (nginx serving the React build), and `/api` and `/uploads` go to the **API** pods (Express). The API uses **MongoDB** for data, **Redis** for cache, rate limits, quota and the job queue, and **RustFS** (S3-compatible) for uploaded images. AI work is put on a BullMQ queue and processed by separate **worker** pods that call **Groq**. Speech-to-text goes to **Sarvam**. Prometheus, Loki and Grafana monitor everything.

**Q7. Why did you separate the worker from the API?**
> They are different workloads. HTTP requests are quick; AI jobs take seconds but barely use CPU. Running them separately means I can scale them independently, for example 2 API pods and 5 workers, and a slow AI backlog can't slow down normal API requests. It's the same Docker image, just a different start command (`node worker.js`).

**Q8. Why put everything behind one domain with an Ingress?**
> With the frontend and API on the same origin there is no CORS preflight, and the refresh cookie can use strict SameSite settings. It also gives one entry point for routing, timeouts and body-size limits.

**Q9. Walk me through what happens when a user clicks "Create session".**
> 1. React calls `POST /api/v1/ai/generate-questions` with the role, experience and topics. Axios attaches the access token.
> 2. The request passes the middleware chain: logging with a request ID, metrics, security headers, CORS, body-size limits, sanitising, the global rate limit, then JWT auth, the per-user AI rate limit, the daily quota, and zod validation.
> 3. The controller adds a job to the BullMQ queue and waits for it.
> 4. A worker picks up the job (respecting the global 30/min limit), calls Groq through the circuit breaker and retry logic, and parses the JSON.
> 5. The frontend then calls `POST /sessions/create`. The session and questions are saved in MongoDB, and the user's cached session list is invalidated.
> 6. The frontend navigates to the session page.

**Q10. What does the middleware order look like, and why does order matter?**
> Logger → metrics → helmet → CORS → body parsers with limits → sanitise → health routes → global rate limit → versioned router (auth → limits → validation) → controller → 404 → error handler. Logging comes first so everything after it can log with the request ID. Cheap rejections (rate limit, auth, validation) come before expensive work (DB, AI). The error handler is last so every error gets the same JSON format.

---

## 3. Frontend (React)

**Q11. How is the frontend structured?**
> - **Pages**: Landing, Auth, Dashboard, InterviewPrep, MockTest, MockInterview and NotFound.
> - **Reusable components**: a small UI kit (Logo, Avatar, Spinner, EmptyState, BackLink), generic ItemCard and PracticeSetupForm, Modal, ConfirmationModal and Drawer.
> - **State and API**: a UserContext for auth state, an axios instance with interceptors, and lazy-loaded routes.

**Q12. How do you protect routes?**
> With a `ProtectedRoute` component. While the session is being restored it shows a loader, so nothing flashes. If there's no user, it redirects to `/login` and stores the page they were trying to reach in router state. After login they land back on that page. This is tested with Vitest.

**Q13. How does the frontend handle an expired token?**
> An axios response interceptor catches the 401, calls `/auth/refresh` (the browser sends the httpOnly cookie automatically), stores the new access token and retries the original request. The user never notices. If several requests fail at the same time, they all share **one** in-flight refresh promise instead of calling refresh five times. If refresh also fails, the session has really expired and the user is logged out.

**Q14. Why Context API and not Redux?**
> The only truly global state is the logged-in user. Context is built in and enough for that. Page data is fetched per page. Redux or Zustand would add boilerplate without benefit at this size. If shared server state grew, I'd use something like TanStack Query for caching.

**Q15. What is optimistic UI, and where did you use it?**
> Updating the UI before the server confirms. When a user deletes a card on the dashboard, it disappears immediately. If the API call fails, I put the card back and show an error toast. It feels instant but stays correct. I have a test that forces a 500 and checks that the card comes back.

**Q16. How did you improve performance on the frontend?**
> - **Route-level code splitting** with `React.lazy`, so each page is a separate chunk.
> - **A lighter syntax highlighter**: I switched to PrismLight and registered only about 20 languages, which cut that chunk from about **817 kB to 285 kB**.
> - **Self-hosted fonts**: no third-party font request.
> - **Long-term caching** of hashed assets in nginx.
> - **Skeleton loaders**, so the page feels faster while data loads.

**Q17. How did you make it look professional and consistent?**
> I built a small design system in Tailwind v4: a brand colour palette (indigo 50–900) and component classes like `.btn-primary`, `.card`, `.badge` and `.field` defined once in `index.css`. Every page uses them, so one change restyles the whole app. I verified every screen at desktop and mobile sizes with automated screenshots.

**Q18. What did you do for accessibility?**
> - Labels are linked to inputs with `useId`.
> - Dialogs have proper roles, close on Escape and lock background scrolling.
> - A visible focus ring for keyboard users.
> - `aria-expanded` and `aria-pressed` on toggles; clickable cards work with Enter and Space.
> - Animations respect `prefers-reduced-motion`.

**Q19. Why keep the dashboard tab in the URL (`?tab=tests`)?**
> So refresh, the back button and shared links keep the selected tab. The URL is the source of truth for that piece of UI state.

**Q20. What is an Error Boundary?**
> A React component that catches errors thrown while rendering its children. Instead of a blank white page, the user sees a "Something went wrong" screen with Reload and Home buttons.

---

## 4. Backend (Node.js / Express)

**Q21. Why Node.js for this backend?**
> The API mostly waits: on MongoDB, Redis and the AI provider. Node's non-blocking, event-loop model handles many concurrent waiting requests efficiently with little memory. It's also one language across the whole stack.

**Q22. Why is `app.js` separate from `server.js`?**
> `app.js` builds the Express app; `server.js` connects to the DB, calls `listen()` and handles shutdown signals. Tests import `app.js` and send requests in memory with Supertest, without opening a port.

**Q23. How do you handle errors?**
> Express 5 forwards errors thrown in async handlers to the error middleware automatically, so there's no try/catch in every controller. I throw a custom `AppError` (with helpers like `notFound`, `conflict`, `unauthorized`), and one central error handler turns everything, including Mongoose validation errors, duplicate-key errors and multer errors, into a consistent JSON response: `{ success: false, message, code, requestId }`.

**Q24. Why include a `requestId` in errors and logs?**
> Every request gets an ID (or reuses the incoming `X-Request-Id`). It appears in every log line and in error responses. If a user reports an error, I can search Loki for that ID and see exactly what happened.

**Q25. How do you validate input?**
> With **zod** schemas for body, params and query, applied as a middleware before the controller. Invalid input returns a 400 with clear details. I also validate **environment variables** with zod at startup, so the app fails immediately with a clear message if, say, `JWT_SECRET` is missing, instead of failing later in production.

**Q26. Why API versioning (`/api/v1`)?**
> Once clients depend on the API, I can't change response shapes without breaking them. With versioning I can ship `/v2` alongside `/v1`. The old unversioned paths still work but return a `Deprecation` header pointing to `/api/v1`.

**Q27. What is graceful shutdown, and why do you need it?**
> When Kubernetes stops a pod it sends SIGTERM. My server then marks itself not-ready (so `/readyz` returns 503 and traffic stops coming), stops accepting new connections, finishes in-flight requests, closes the MongoDB and Redis connections, and exits, with a forced exit after a timeout. The worker does the same and waits for active jobs. Combined with a 5-second `preStop` sleep, rolling deploys drop **zero** requests.

**Q28. What's the difference between `/healthz` and `/readyz`?**
> - `/healthz` is **liveness**: is the process alive? It checks nothing external. If it fails, Kubernetes **restarts** the container.
> - `/readyz` is **readiness**: can this pod serve traffic? It checks MongoDB and the shutdown flag. If it fails, the pod is **removed from the load balancer but not restarted**.
>
> If liveness checked the database, a DB outage would make Kubernetes restart every pod, which doesn't help and makes recovery slower.

---

## 5. Database (MongoDB)

**Q29. Why MongoDB?**
> The AI returns nested, flexible data: questions with options, feedback objects and study material lists. Documents map naturally to that, and Mongoose still gives me schemas, validation and indexes.

**Q30. Explain your data model.**
> - Five collections: **User**, **Session**, **Question**, **MockTest** and **MockInterview**.
> - Sessions reference their Questions (a separate collection) because questions are updated individually (pin, note) and appended ("generate 10 more").
> - MockTest questions are **embedded**, because they're always read and written together with the test.

**Q31. Embedding vs referencing: how do you decide?**
> Embed when the data is always read together, bounded in size and not updated independently. Reference when the child is large, unbounded, shared, or updated on its own.

**Q32. What indexes did you create and why?**
> - `{ user: 1, createdAt: -1, _id: -1 }` on sessions, tests and interviews: this serves "my items, newest first" plus cursor pagination as an index scan instead of a full collection scan and in-memory sort. It follows the **ESR rule**: Equality field first, then Sort, then Range.
> - `{ session: 1, isPinned: -1, createdAt: 1 }` on questions, so pinned questions come first.
> - A **unique, case-insensitive** index on email (collation strength 2), so `John@x.com` and `john@x.com` can't both register.

**Q33. Why cursor pagination instead of skip/limit?**
> `skip(10000)` still walks through 10,000 entries, so it gets slower the deeper you page. And if items are added or deleted while paging, you see duplicates or miss items. A cursor (the last item's `createdAt` + `_id`) asks for "items older than this", which uses the index directly and stays stable. I fetch `limit + 1` to know whether there's a next page.

**Q34. How do you stop sensitive fields from leaking?**
> `password` and `tokenVersion` have `select: false` in the schema, so they're never returned unless explicitly requested (only login and refresh do that). The user response object is built explicitly with only safe fields.

---

## 6. Authentication and security

**Q35. Explain your authentication.**
> Two tokens.
> - The **access token** is a JWT valid for **15 minutes**, sent in the `Authorization` header.
> - The **refresh token** is a JWT valid for **7 days**, stored in an **httpOnly cookie** that JavaScript can't read, scoped to the `/api/v1/auth` path.
>
> When the access token expires, the frontend silently calls `/auth/refresh` to get a new one. Every refresh also issues a new refresh token (**rotation**).

**Q36. Why two tokens instead of one long-lived JWT?**
> A JWT can't easily be revoked before it expires. If a long-lived token is stolen, the attacker has access for days. With a 15-minute access token the damage window is small, and the refresh token, which can be revoked, is hidden from JavaScript in an httpOnly cookie, so XSS can't read it.

**Q37. How does logout actually revoke tokens if JWTs are stateless?**
> Each user has a `tokenVersion` number, and refresh tokens carry that version. On refresh I compare them. Logout increments `tokenVersion`, so every existing refresh token becomes invalid: one integer, an O(1) check, no blacklist table. The trade-off is that it logs out all devices. Per-device logout would need a stored list of token IDs.

**Q38. How do you store passwords?**
> Hashed with **bcrypt at 12 rounds** (about 250 ms per hash). It's slow on purpose, so brute-forcing leaked hashes is expensive, and it's salted, so identical passwords produce different hashes.

**Q39. What is a timing attack, and how did you prevent it at login?**
> If login returns faster when the email doesn't exist (no bcrypt comparison), an attacker can measure response times to find which emails are registered. When the user isn't found, I still compare against a dummy bcrypt hash, so both paths take the same time. I also return the same error message for a wrong email and a wrong password.

**Q40. How do you prevent NoSQL injection?**
> An attacker can send `{"email": {"$ne": null}}` to match any user. My `sanitize` middleware strips keys starting with `$` or containing `.` from the body, query and params, and zod validation ensures fields have the right types (a string, not an object).

**Q41. How do you secure file uploads?**
> - **Size limits** with multer.
> - **Content check**: I detect the real file type from the file's first bytes (magic bytes) instead of trusting the filename or MIME type the client sends.
> - **Safe names**: the server generates the storage key (`timestamp-uuid.ext`), and serving validates the key against a strict regex, which blocks path traversal like `..%2F..%2Fserver.js`.

**Q42. What does helmet do? What about CORS?**
> - **helmet** sets security headers: no MIME sniffing, clickjacking protection, HSTS, and it removes `X-Powered-By`.
> - **CORS** controls which websites' JavaScript can call the API from a browser. I use an **allow-list** from `CORS_ORIGINS` instead of `*`. `*` would let any site call the API, and browsers don't allow it together with cookies anyway.

**Q43. How are secrets managed?**
> Locally in a `.env` file that is git-ignored. In Kubernetes they're a **Secret**, created by a script from the `.env` file without printing the values. Non-secret config goes in a ConfigMap. The app validates everything at startup.

**Q44. Any supply-chain security?**
> Yes. `npm audit` runs in CI, Docker images are scanned with **Trivy**, and every GitHub Action is pinned to a **commit SHA** instead of a tag, because a tag can be moved to malicious code (this has happened in real incidents).

---

## 7. AI integration (Groq, Sarvam)

**Q45. Why Groq?**
> Very fast inference for open models like **Llama 3.3 70B**, an OpenAI-compatible API, and a free tier that suited the project. Because the client is isolated in one module, switching providers is a small change.

**Q46. How do you get reliable JSON from an LLM?**
> - The prompts ask for a strict JSON shape.
> - LLMs still wrap output in markdown fences or add trailing commas, so a parser strips code fences, removes trailing commas, and extracts the first complete JSON object or array by bracket matching.
> - I then check it's the expected type (array or object).
>
> This parser has its own unit tests with messy real-world outputs.

**Q47. How do you control AI cost and abuse?**
> Three layers:
> 1. **Per-user rate limit**: **10 requests/min**.
> 2. **Daily per-user quota**: **50 generations/day**. It's a business limit, like a SaaS plan.
> 3. **A global queue limiter**: **30 jobs/min** across all pods, matching the provider limit.
>
> Concept explanations are also **cached for 7 days**, keyed by a hash of the prompt, so repeated questions cost nothing.

**Q48. How does the voice interview work?**
> 1. The question is read aloud using the browser's built-in speech synthesis, which is free and instant.
> 2. The user records the answer with the MediaRecorder API.
> 3. The audio (up to **10 MB**) is uploaded to my API, which sends it to **Sarvam** for speech-to-text.
> 4. The transcript appears in the answer box.
> 5. At the end, all question-answer pairs go to the AI for feedback: overall rating, strengths, improvements and an ideal answer per question.
>
> When the user leaves the page I release the microphone and cancel any speech.

**Q49. Why Sarvam for speech-to-text?**
> It handles Indian English accents well, and it's an API, so there's no heavy speech model to run myself. The STT route has the same auth and rate limiting as the AI routes, because it's also a paid external API.

---

## 8. Redis: caching, rate limiting, quota

**Q50. Why did you add Redis?**
> With several API pods, in-memory state doesn't work. Each pod would have its own cache and its own rate-limit counters, so a user could get N× the limit. Redis is one shared, fast store that I use for four things: **cache, rate limits, daily quota and the job queue**.

**Q51. Explain your caching strategy.**
> **Cache-aside**: on a read, check Redis. On a hit, return it. On a miss, compute it (DB query or AI call), store it with a TTL, and return it. On a write, invalidate.
>
> | What | TTL | Invalidation |
> |---|---|---|
> | Dashboard lists | **60 s** | versioned keys |
> | AI concept explanations | **7 days** | content-addressed (hash of model + prompt) |

**Q52. What are versioned cache keys?**
> Instead of finding and deleting every key for "user 42's sessions" (all page sizes, all cursors), the keys contain a version number: `list:sessions:42:v7:...`. On a write I just `INCR` the version to 8. Old keys are never read again and expire on their own through the TTL. That's one O(1) command with no key scanning.

**Q53. What is a cache stampede, and how do you prevent it?**
> When a popular key expires, many requests miss at once and all hit the database or AI together. I use **single-flight**: concurrent misses for the same key share one in-progress promise, so the work happens only once.

**Q54. What happens if Redis goes down?**
> Everything **fails open**. The cache acts like a miss, rate limiting falls back to memory, the quota isn't enforced, and AI calls go to Groq directly without the queue. The app gets slower but stays available. That was a deliberate choice: for this product, availability matters more than strict limits. A bank's login limiter might choose fail-closed.

**Q55. How is the daily quota implemented?**
> One Redis counter per user per day: `quota:ai:<userId>:<date>`. I run `MULTI { INCR, EXPIRE 2 days NX }` as one atomic transaction.
> - **No race condition**: `INCR` is atomic, so two parallel requests can't both read "49" and both get in.
> - **No cleanup job**: the TTL removes old keys automatically.
> - **Fair**: if a request is rejected, or the AI fails with a 5xx (our fault), the unit is refunded with `DECR`.
>
> Remaining quota is returned in response headers.

**Q56. Rate limit vs quota?**
> A rate limit protects the **system** from bursts ("10 per minute"). A quota is a **business** limit on total usage ("50 per day").

**Q57. Which rate-limit algorithm do you use?**
> A **fixed window** (express-rate-limit with a Redis store). Alternatives are sliding window (smoother at window edges), token bucket (allows controlled bursts) and leaky bucket (constant output rate). Fixed window is simple and good enough here. For logins I count **only failed attempts** (**10 per 15 minutes**), so normal users are never blocked.

---

## 9. Queues and resilience (BullMQ, retry, circuit breaker)

**Q58. Why use a job queue for AI calls?**
> - **Global rate control**: the limiter lives in Redis, so the 30/min Groq limit is respected across all pods. Per-pod limits don't add up correctly.
> - **Load levelling**: a burst of 200 requests waits in line instead of becoming 200 calls that mostly fail with 429.
> - **Independent scaling** of workers.
> - **Visibility**: failed jobs and their reasons are kept for **24 hours**.

**Q59. The HTTP request still waits for the AI result. Isn't that blocking?**
> It doesn't block Node's event loop. The request just awaits a promise (`job.waitUntilFinished`, max **110 s**), and the API pod keeps serving other requests. I chose "request-reply over a queue" so the frontend contract didn't change. The next step for long jobs is fully async: return `202 + jobId` immediately and push the result with Server-Sent Events or WebSockets.

**Q60. Explain your retry strategy.**
> - **What I retry**: only errors that can succeed next time, such as network errors, timeouts, 429 and 5xx. A 400 is my bug and is never retried.
> - **Exponential backoff with jitter**: delays of about 0.5 s, then 1 s, and so on, plus randomness, so many clients don't retry at the same moment (a "thundering herd").
> - **Maximum 2 retries**.
> - **Only one layer retries**: if the HTTP client, the queue and the browser each retried 3 times, one failure would become 27 calls. So the BullMQ job has `attempts: 1`.

**Q61. What is a circuit breaker? How does yours work?**
> Like an electrical breaker, it stops calling something that is clearly broken. Mine uses `opossum`:
> - **CLOSED** (normal): calls go through.
> - **OPEN**: once at least **5** calls have been made and **≥50%** of them failed, every call fails immediately with a 503 for **30 seconds**, without touching Groq.
> - **HALF-OPEN**: after that, one trial call is allowed. If it succeeds, the breaker closes; if it fails, it opens again.
>
> Users get a fast, clear error instead of waiting for timeouts, and the provider gets time to recover. Only provider failures count; my own 4xx errors don't trip it. The breaker state is exposed as a Prometheus metric and in `/readyz`.

**Q62. How do your timeouts relate to each other?**
> Each outer timeout is longer than the inner work. Groq gets **30 s** per attempt; the queue wait is **110 s** (longer than the worst case of attempts plus backoff); the Ingress proxy timeout is **130 s**. If an outer timeout were shorter, it would cut off requests that were about to succeed.

---

## 10. Testing

**Q63. How did you test the project?**
> - **Server**: **124 tests** with Jest. Unit tests cover the cache, retry, JSON parsing, pagination, sanitiser and validators. Integration tests use **Supertest**, a real in-memory MongoDB (**mongodb-memory-server**), and **nock** to mock Groq and Sarvam.
> - **Client**: **22 tests** with **Vitest** and **React Testing Library**, covering the token-refresh interceptor, the route guard, the dashboard empty state and the optimistic-delete rollback.
>
> All of them run in CI on every push.

**Q64. Why an in-memory MongoDB instead of mocking Mongoose?**
> Mocks only test that I called a function. A real database catches wrong queries, schema validation, unique-index conflicts and population bugs. It's still fast, and each test starts with a clean database.

**Q65. Why nock?**
> It intercepts outgoing HTTP calls, so tests never call the real AI API. They're fast, free and deterministic, and I can simulate 429s, 500s and timeouts to test the retry and circuit-breaker paths.

**Q66. What do you test on the frontend?**
> Behaviour from the user's point of view: what's on the screen and what happens on a click, not implementation details. For example: a logged-out user is redirected to `/login` with the original page remembered; deleting a card when the API returns 500 puts the card back.

**Q67. Unit vs integration tests?**
> A unit test checks one function in isolation and is fast and precise. An integration test checks several pieces together, such as route, middleware, controller and database, and catches wiring bugs. I use both: unit tests for logic-heavy utilities, integration tests for API endpoints.

---

## 11. Docker

**Q68. How did you containerise the app?**
> Two images:
> - **API image**: multi-stage on Node alpine, with production dependencies only. It runs as the non-root `node` user and has a healthcheck. The same image runs the API and the worker.
> - **Web image**: stage 1 builds React with Node; stage 2 is **nginx-unprivileged**, serving only the static files on port 8080.
>
> docker-compose runs the whole stack: Mongo, Redis, RustFS, the API, the worker and the web app.

**Q69. Why multi-stage builds?**
> Build tools, source files and dev dependencies stay in the build stage. The final image has only what's needed to run, so it's smaller, faster to pull and has fewer vulnerabilities.

**Q70. How did you harden the containers?**
> - Non-root users.
> - Read-only root filesystems, with a writable `/tmp` only.
> - All Linux capabilities dropped, and privilege escalation disabled.
> - The seccomp `RuntimeDefault` profile.
> - Resource limits.
> - Trivy scanning in CI.

**Q71. What does nginx do in the web container?**
> - Serves the React build.
> - Caches hashed `/assets/` files for a long time; `index.html` is not cached.
> - SPA fallback (`try_files ... /index.html`), so deep links like `/dashboard` work.
> - gzip compression and security headers.
> - A `/nginx-health` endpoint for probes.
> - In compose mode it also proxies `/api` to the API.

---

## 12. Kubernetes

**Q72. Which Kubernetes resources did you use?**
> - **Namespace**: isolation.
> - **Deployments**: api, worker, web, mongo, redis and RustFS.
> - **Services**: stable internal DNS names and load balancing.
> - **ConfigMap** for config and **Secret** for credentials.
> - **PersistentVolumeClaims** for the data stores.
> - **HorizontalPodAutoscaler** for the API.
> - **Ingress** for external routing.
>
> I ran it on **minikube** locally.

**Q73. Deployment vs pod vs service?**
> A **pod** runs one or more containers and is temporary. A **Deployment** keeps the desired number of pods running, replaces failed ones and does rolling updates. A **Service** gives a stable name and IP that load-balances across the matching pods, because pod IPs change.

**Q74. How does your autoscaling work?**
> The HPA keeps the API between **2 and 6 replicas**, targeting **60% average CPU**. It scales up immediately on spikes and waits **120 s** before scaling down, to avoid flapping. The minimum is 2 so one pod can fail, or be replaced during a deploy, without downtime. CPU **requests** must be set for the HPA to calculate utilisation.

**Q75. Tell me about a problem you hit with probes.**
> During an HPA load test, the busy API pods (bcrypt is CPU-heavy) answered `/healthz` slower than the default **1-second** timeout. The liveness probe failed and Kubernetes **restarted healthy-but-busy pods** mid-spike. That killed their in-flight requests and pushed more load onto the remaining pods: a cascading failure. I fixed it by giving liveness a **5-second timeout and 3 failures** (about 30 seconds of being stuck). Lesson: liveness should mean "stuck", not "busy".

**Q76. How do you get zero-downtime deploys?**
> - A rolling update with `maxUnavailable: 0`, so new pods start before old ones stop.
> - Readiness probes, so traffic goes only to ready pods.
> - A `preStop` sleep of 5 seconds, so the ingress stops routing before shutdown begins.
> - Graceful shutdown in the app.

**Q77. Requests vs limits?**
> **Requests** are what the scheduler reserves for a pod; the HPA uses them to calculate utilisation. **Limits** are the maximum. A pod over its CPU limit is throttled; one over its memory limit is killed (OOMKilled). My API requests 100m CPU and 192Mi memory, with limits of 1 CPU and 512Mi.

**Q78. How do pods find each other?**
> Kubernetes DNS. The API connects to `mongo:27017`, `redis:6379` and `object-storage:9000` by Service name inside the namespace.

**Q79. Why an Ingress instead of NodePort/LoadBalancer services?**
> One entry point with host- and path-based routing (`/api` → api, `/` → web), central timeouts and body-size limits, and one origin for the browser. I'd also mention that ingress-nginx has been retired upstream and the Gateway API is its successor; the concepts carry over.

---

## 13. CI/CD

**Q80. Explain your CI pipeline.**
> GitHub Actions, on every push and PR:
> 1. **Server job**: install from the lockfile (`npm ci`), lint, `npm audit`, then the tests with coverage. It uses a Redis service container, so the queue and quota tests run against a real Redis.
> 2. **Client job**: test, audit and build.
> 3. **Docker job**: runs only if both pass. It builds the api and web images, scans them with **Trivy**, and on `main` pushes them to **ghcr.io** tagged `sha-<commit>`.
> 4. **Deploy job**: updates the image tags in the Kubernetes manifests and commits them. ArgoCD then deploys that change.

**Q81. Why tag images with the commit SHA instead of `latest`?**
> It's immutable and traceable: I always know exactly which code is running, and rollback means pointing back to an older tag (a git revert). `latest` changes silently and Kubernetes may not even pull the new one.

**Q82. Why `npm ci` instead of `npm install`?**
> `npm ci` installs exactly what's in the lockfile and fails if `package.json` and the lockfile disagree, so builds are reproducible.

**Q83. Doesn't the deploy job's commit trigger CI again, in a loop?**
> No. Commits made with the default `GITHUB_TOKEN` don't trigger new workflow runs. I also added a concurrency group, so two quick merges deploy one after the other, not in parallel.

---

## 14. GitOps (ArgoCD)

**Q84. What is GitOps?**
> Git is the single source of truth for what runs in the cluster. An agent inside the cluster (**ArgoCD**) continuously compares the cluster with git and applies any difference. To deploy, you commit; to roll back, you revert.

**Q85. Why GitOps instead of running `kubectl apply` from CI?**
> - **Pull-based**: CI never needs cluster credentials, which is more secure.
> - **Auditable**: every change is a reviewed git commit.
> - **Self-healing**: if someone edits the cluster by hand, ArgoCD reverts it.
> - **Easy rollback**: `git revert`.

**Q86. How did you configure ArgoCD?**
> Automated sync with `prune: true` (deleted from git means deleted from the cluster) and `selfHeal: true` (manual drift is reverted). **Sync waves** order the rollout: namespace, then config and data stores, then the apps, then the HPA and Ingress. Locally, the manifests live in an **in-cluster Gitea** repo. A webhook tells ArgoCD to sync within seconds instead of waiting for the **3-minute** poll.

**Q87. How do you deploy a new version?**
> Build the image with a new tag, load it into minikube, bump the tag in the deploy repo's manifest, commit and push. ArgoCD detects the commit and performs a rolling update. In the GitHub flow, CI does the build, push and tag bump automatically.

---

## 15. Observability (Prometheus, Grafana, Loki)

**Q88. How do you monitor the app?**
> - **Metrics**: the API exposes `/metrics` with prom-client. **Prometheus** discovers pods through Kubernetes service discovery and scrapes them every **15 s**.
> - **Logs**: pino writes JSON to stdout, **Grafana Alloy** tails the pod logs and ships them to **Loki**.
> - **Dashboards**: **Grafana** shows both, with datasources and the dashboard provisioned as code.

**Q89. What metrics do you collect?**
> - **Request duration** as a histogram, labelled by method, route and status. From it I get Rate, Errors and Duration: the **RED method**.
> - **AI pipeline**: AI job duration and outcome, queue depth, and circuit-breaker state.
> - **Protection**: cache hits and misses, and rejected requests (by rate limit or quota).
> - **Node.js defaults**: event-loop lag, heap and CPU.

**Q90. What is metric cardinality, and how did you handle it?**
> Every unique label combination is a separate time series. If I labelled by raw URL (`/sessions/66a1...`), every ID would create a new series and Prometheus memory would explode. I label by the **route pattern** (`/sessions/:id`) instead, and unmatched routes get one fixed label.

**Q91. Metrics vs logs: why both?**
> Metrics are cheap numbers over time that answer "is something wrong, and since when?" They suit dashboards and alerts. Logs are detailed events that answer "why exactly did it fail?" In Grafana I can spot a latency spike and then open the logs from that time.

**Q92. Why is `/metrics` not public?**
> It reveals internals: routes, error rates, memory. Neither the Ingress nor nginx routes it; Prometheus scrapes the pod IP directly inside the cluster. I also stopped logging scrape requests, which were just noise.

**Q93. What would you alert on?**
> - 5xx error rate above about 1–2% for 5 minutes.
> - p95 latency above a threshold.
> - The circuit breaker open.
> - The AI queue backlog growing.
> - Fewer than 2 API pods up.
>
> That's the next step with Alertmanager.

---

## 16. Scaling and system design follow-ups

**Q94. How would you scale this to 100,000 users?**
> - **API**: it's stateless, so add pods (the HPA already does this) and nodes.
> - **AI**: scale workers, raise provider limits or a paid tier, cache more, and possibly route between several providers.
> - **Data**: a MongoDB replica set for availability and read scaling, sharded by `user` if needed; managed Redis with replication; real S3 plus a CDN for images and static files.
> - **Async**: move AI to fully async jobs with SSE.

**Q95. What are the single points of failure in your local setup?**
> MongoDB, Redis and RustFS each run as one replica, and minikube is one node. In production I'd use managed or replicated versions (MongoDB Atlas or a replica set, Redis Sentinel or a managed service, AWS S3) and a multi-node cluster across zones.

**Q96. How would you add HTTPS?**
> cert-manager with Let's Encrypt on the Ingress, which issues and renews certificates automatically. Then cookies use the `Secure` flag, and HSTS is already set by helmet.

**Q97. If the AI provider changes its pricing or goes down permanently?**
> All AI calls go through one module (`groqClient`) that uses an OpenAI-compatible API, so switching to another provider is mostly a config change. With a fallback provider, the circuit breaker could route to the secondary when the primary is open.

**Q98. How would you support "log out only this device"?**
> Give each refresh token an ID (jti) and store active IDs per user in Redis or the DB. Logout deletes that one ID. Refresh checks that the ID exists and replaces it on rotation. Reuse of an old ID signals theft, so all of that user's sessions are revoked.

---

## 17. Behavioural / challenges

**Q99. What was the biggest technical challenge, and how did you solve it?**
> Making AI calls reliable under rate limits and failures. Groq allows about 30 requests a minute, and with several pods each limiting itself, the total still exceeded that. I moved AI calls to a BullMQ queue with a global limiter in Redis, added retries with backoff and jitter in exactly one layer, a circuit breaker for real outages, and caching for repeated explanations. Then I added metrics, so I can see queue depth, job duration and breaker state on a dashboard.

**Q100. Tell me about a bug you found and fixed.**
> Pick one:
> - **Probe cascading failure**: the liveness timeout was too short, so busy pods were restarted mid-load-test. Fixed by giving liveness a generous timeout (see Q75).
> - **Duplicate YAML key**: my Ingress manifest had `annotations:` twice. YAML silently keeps only the last one, so the ArgoCD sync-wave annotation was being dropped. Nothing errored; I found it while reviewing the manifests and merged the two blocks. Lesson: validate manifests and read what the cluster actually applied.
> - **Invisible landing section**: features animated with `whileInView` never appeared in some viewports. I found it through automated screenshots and made the content always visible, with animation only as an enhancement.
> - **Bad metric labels**: requests rejected before reaching a route were labelled inconsistently. I fixed the route-label logic so dashboards stayed accurate.

**Q101. What would you do differently if you started again?**
> I'd write tests and add validation from day one instead of retrofitting them, design the AI flow as async jobs from the beginning, and use TypeScript for safer refactoring.

**Q102. What did you learn?**
> That production work is mostly about failure handling: timeouts, retries, limits, graceful shutdown and observability. Also that every choice is a trade-off, for example fail-open vs fail-closed, or embedding vs referencing, and that I should be able to explain why I chose each one.

**Q103. How did you make sure you weren't just copying code?**
> I worked in phases and wrote short notes after each one on what I built, why, and which alternatives I rejected. Those notes are in `docs/production/`. I can explain every component in this document, including its trade-offs.

**Q104. How long did it take / how did you plan it?**
> In phases: first the core features, then security and validation, then Redis caching and limits, queues and resilience, testing, Docker, CI, Kubernetes, GitOps and finally observability. Each phase built on the previous one and was tested before moving on.

---

## 18. Rapid-fire one-liners

| Question | Answer |
|---|---|
| Access token lifetime? | 15 minutes |
| Refresh token lifetime / where? | 7 days, httpOnly cookie, path `/api/v1/auth` |
| bcrypt rounds? | 12 (~250 ms) |
| AI limits? | 10/min per user, 50/day per user, 30 jobs/min global |
| Login limiter? | 10 failed attempts / 15 min per IP |
| Global API limit? | 300 requests / 15 min per IP |
| Explanation cache TTL? | 7 days (content-hash key) |
| List cache TTL? | 60 s (versioned keys) |
| Groq timeout / retries? | 30 s per attempt, 2 retries with backoff + jitter |
| Circuit breaker? | opens at ≥50% failures of ≥5 calls, 30 s, then half-open |
| Queue wait timeout? | 110 s (Ingress 130 s) |
| HPA? | 2–6 API pods at 60% CPU |
| Prometheus scrape? | every 15 s |
| LLM model? | Llama 3.3 70B on Groq |
| Speech-to-text? | Sarvam; text-to-speech = browser speechSynthesis |
| Tests? | 124 server + 22 client |
| Why Mongo? | flexible nested AI output, schemas via Mongoose |
| Why Redis? | shared state across pods: cache, limits, quota, queue |
| Why queue? | global rate control + load levelling + independent scaling |
| Why GitOps? | pull-based, auditable, self-healing, easy rollback |
| ESR rule? | index fields: Equality, then Sort, then Range |
| RED method? | Rate, Errors, Duration |
| Liveness vs readiness? | restart if stuck vs remove from traffic if not ready |
| Fail open means? | if Redis fails, allow requests (availability over strictness) |
