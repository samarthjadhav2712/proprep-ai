# Phase 4 & 5: Testing and Docker (short notes for interviews)

Everything still runs on **your own machine/server**. No cloud services are used.

**Verified:**

- **Server: 121 tests in ~20s.** 50 unit tests and 71 integration tests. Coverage is 87% of lines with Redis and 82% without it.
- **Client: 16 tests** with Vitest and React Testing Library.
- **Tests found 2 real IDOR bugs.** The AI feedback and study-material handlers returned 401 for other users' records instead of 404. Both are fixed.
- **The full stack runs in Docker.** All 6 containers are healthy. The smoke test went through nginx: register, refresh cookie, upload to RustFS, cache HIT, CORS rejection, and SPA routing.
- **Graceful shutdown works.** `docker stop` exits with code 0 for both the API and the worker.

---

## Quick start

```bash
# ---- tests ----
cd server
npm test                      # all server tests (Redis tests are skipped)
npm run test:unit             # fast, no database
npm run test:coverage         # + coverage report (coverage/lcov-report/index.html)
TEST_REDIS_URL=redis://localhost:6379/15 npm test   # also the Redis/queue/quota tests

cd ../Client
npm test                      # Vitest

# ---- the whole app in containers ----
docker compose --profile app up -d --build    # open http://localhost:8080
docker compose ps                             # health of every service
docker compose logs -f api worker
docker compose --profile app down
```

`docker compose up -d` without `--profile app` still starts only Mongo, Redis and RustFS, for `npm run dev`.

---

# PHASE 4: TESTING

## 1. The test pyramid

**What:** There are three layers of tests.
- **Unit tests** are many and fast (milliseconds). They test one function with no I/O.
- **Integration tests** test real HTTP calls against a real database.
- **E2E tests** are few and slow. They drive a real browser. We don't have any yet.

**Why:** Unit tests are cheap and point at the exact broken line. Integration tests catch bugs that only show up when the parts are joined: middleware order, a validation library change, a broken database query. You need both.

**Where:** [server/tests/unit/](../../server/tests/unit/) and [server/tests/integration/](../../server/tests/integration/).

## 2. Jest + Supertest, and why app.js is separate from server.js

**What:** Supertest sends HTTP requests to the Express app **in memory**. It needs no port and no network.

**Why it works:** Phase 1 split `app.js` (builds the app) from `server.js` (listens on the port, connects to the DB, handles signals). Tests import `app.js` only. This is the payoff of that split.

## 3. A real MongoDB in tests (mongodb-memory-server)

**What:** `globalSetup` starts one real `mongod` with in-memory storage. Each test **file** gets its own uniquely named database ([tests/helpers/db.js](../../server/tests/helpers/db.js)) and drops it at the end.

**Why not mock Mongoose?** A mock only tests your assumptions about MongoDB. Here the real unique index, collation, aggregation pipeline and `$size` all run. For example, the duplicate-email test (`JOHN@x.com` vs `john@x.com`) only proves something against a real index.

**Why one database per file?** Jest runs files in parallel, so separate databases keep them from seeing each other's data.

**In CI:** set `MONGO_URI_TEST` to a Mongo service container and the download is skipped.

## 4. Faking external APIs at the HTTP level (nock)

**What:** nock intercepts outgoing HTTP requests to `api.groq.com` and `api.sarvam.ai` and returns scripted responses. `nock.disableNetConnect()` makes any request we didn't mock fail the test.

**Why not `jest.mock()` the Groq module?** That would skip the code we most want to test: axios, the retry logic, the circuit breaker and the JSON repair. With nock, all of that runs exactly as in production.

**What we can test this way:** outages you could never trigger on demand.
- A 503 and then a success: the retry recovers.
- A 400: Groq is called only once, because a 4xx is never retried.
- Garbage output: the API returns 502 after the repair attempt.

It also costs **no API credits**.

**Gotcha:** nock 15 is ESM-only. Jest on Node 22 can't `require()` ESM packages (it can from Node 24.9), so we pinned **nock 14**.

## 5. Hermetic tests

**What:** "Hermetic" means a test gives the same result on every machine.
- `config/env.js` **skips `.env` when `NODE_ENV=test`**, and [tests/setup/env.js](../../server/tests/setup/env.js) sets every variable the tests need.
- Uploads go to a temporary folder.
- Redis is off unless `TEST_REDIS_URL` is set.

**Why:** If tests read your personal `.env`, they pass on your laptop and fail in CI, or worse, call the real Groq with your key.

## 6. What the tests actually protect (security regression tests)

| Test | What it proves |
|---|---|
| IDOR (Bob vs Alice) | Users get 404 on each other's sessions, questions, mock tests and interviews |
| `{password: {$ne: null}}` | The NoSQL-injection login bypass is blocked |
| Same message for wrong password and unknown email | Attackers can't find out which emails have accounts |
| Refresh token used as an access token | Rejected, because the two token types use different secrets |
| Logout then old cookie | Old refresh cookies stop working (tokenVersion revocation) |
| PHP file labelled image/png | Rejected by the magic-byte check |
| `/uploads/..%2F..%2Fpackage.json` | Path traversal is blocked |
| 11th failed login | 429 with `Retry-After` and `RateLimit` headers |
| One user over the AI limit | Other users aren't affected (the limit is per user, not per IP) |
| `javascript:` URL from the LLM | Replaced with a safe https link |

**Interview line:** "My tests caught two real IDOR bugs that manual testing had missed."

## 7. Coverage threshold as a ratchet

**What:** `coverageThreshold` in [jest.config.js](../../server/jest.config.js) makes the run **fail** if coverage drops below 78% of statements and lines, 60% of branches, or 72% of functions. Those floors sit just under the coverage you get without Redis, so every run clears them.

**Why:** Coverage only ever goes up. Raise the numbers as tests are added; never lower them to get a build to pass.

**Caveat (good to say in an interview):** 100% coverage doesn't mean bug-free. Coverage shows which code **ran**, not which behaviour was **checked**. That's why the tests assert outcomes, such as "Bob gets 404", and don't just call endpoints.

## 8. Client tests (Vitest + React Testing Library)

- **Vitest** reuses `vite.config.js`, so tests use the same JSX and plugin setup as the build.
- **React Testing Library** tests what the **user sees** (`getByText`, `getByRole`), not component internals. Tests survive refactors.
- **axiosInstance tests** replace the HTTP layer with a fake `adapter`, so no server is needed. They prove:
  - a 401 triggers a refresh and then a retry
  - 5 simultaneous 401s share **one** refresh call
  - when refresh fails, the token is cleared and nothing loops
  - a 401 from the login endpoint itself doesn't trigger a refresh
- **Windows quirk:** a Vitest 5 bug loads two copies of Vitest when the terminal's drive letter is lowercase (`c:\`). [Client/scripts/run-vitest.mjs](../../Client/scripts/run-vitest.mjs) works around it; delete it once the upstream fix ships.

---

# PHASE 5: DOCKER

## 9. Multi-stage builds

**What:** One Dockerfile has several `FROM` stages. The **build/deps** stage installs packages; the **runtime** stage copies in only what's needed to run.

**Results:**
- **Web image: 92 MB.** It's nginx plus static files, with no Node and no source code; the build stage alone is over 1 GB.
- **API image: 337 MB.** 126 MB of that is the Node binary, and the app with its dependencies is 78 MB.

**Why:** Smaller images pull faster, which means faster deploys and faster Kubernetes autoscaling. They also give an attacker fewer tools to use.

## 10. Layer caching (instruction order matters)

```dockerfile
COPY package.json package-lock.json ./   # 1. dependencies manifest only
RUN npm ci --omit=dev                    # 2. cached until package*.json change
COPY . .                                 # 3. source code changes often
```

**Why:** Docker reuses a layer if nothing it depends on changed. If the code were copied first, every code edit would reinstall all packages. In this order, a code change rebuilds in seconds.

- **`npm ci` vs `npm install`:** `npm ci` installs the exact versions from the lockfile and fails if they drift. Builds are reproducible.
- **`--mount=type=cache`:** the npm download cache persists between builds but never ends up in the image.

## 11. `.dockerignore`

It keeps `node_modules`, `.env`, `tests` and `coverage` out of the build context.
- **Faster builds:** the context is sent to the Docker daemon on every build.
- **Security:** `COPY . .` can't bake `.env` into a layer. Verified: there's no `.env` in the image.

## 12. Container security hardening

| Setting | Why |
|---|---|
| `USER node` (non-root) | If someone escapes the container as root, they're root on the host |
| Code owned by root, not writable by the app | A compromised app can't rewrite its own code |
| `read_only: true` + `tmpfs: /tmp` | An attacker can't drop files or binaries anywhere (verified: `touch /app/x` fails) |
| `cap_drop: [ALL]` | A web app needs no Linux capabilities |
| `no-new-privileges` | Blocks privilege escalation through setuid binaries |
| CPU/memory limits | One leaking container can't starve the whole server |
| npm removed from the runtime image | Fewer scanner findings (CVEs) and fewer tools for an attacker |
| `nginx-unprivileged` on port 8080 | nginx doesn't run as root (ports below 1024 need root) |
| API has no published port | It's reachable only through nginx |
| Infra ports bound to 127.0.0.1 | Mongo and Redis are never exposed to the network |

**Layer gotcha (we observed this):** deleting npm in a later layer did **not** shrink the image (still 337 MB). The files still exist in the base image's layer. Deleting only reduces what's available at runtime. Actually shrinking it would need a distroless base, such as `gcr.io/distroless/nodejs24`.

## 13. PID 1, signals and graceful shutdown

**The problem:** `docker stop` sends SIGTERM, and after 10s it sends SIGKILL. With `CMD npm start` or a shell string, npm or `sh` is PID 1 and may not forward SIGTERM. The app gets killed mid-request, and the graceful shutdown from Phase 1 never runs.

**The fixes:**
- **Exec form** `CMD ["node", "server.js"]` runs node directly.
- **`init: true`** puts tini in as PID 1. It forwards signals and reaps zombie processes.
- **`stop_grace_period`:** 30s for the API (more than its 25s drain) and 65s for the worker (it waits up to 60s for active jobs).

**Verified:** both containers logged "Shutdown complete" and exited with code 0.

## 14. HEALTHCHECK and depends_on

- The image `HEALTHCHECK` probes `/healthz` using node's built-in `fetch`, so no curl is needed in the image. It checks **liveness** only; a database outage shouldn't make Docker kill the API.
- `depends_on: condition: service_healthy` starts the API only after Mongo, Redis and RustFS are **healthy**, not just started. nginx starts only after the API is healthy, because it resolves `api` at startup.
- The worker has `healthcheck: disable` because it has no HTTP server.

## 15. nginx as a reverse proxy: one origin for everything

```
browser -> nginx :8080 -+- /            React build (SPA)
                        +- /api/*       -> api:8000
                        +- /uploads/*   -> api:8000
```

- **Same origin:** there are no CORS preflights and the refresh cookie can be **SameSite=Strict**, the strongest CSRF defence. That's why `COOKIE_SAMESITE` and `COOKIE_SECURE` are now environment variables.
- **The browser still sends `Origin` on same-origin POSTs**, so the site's own URL must be in `CORS_ORIGINS` (`WEB_ORIGIN` in compose).
- **`X-Forwarded-For` / `X-Forwarded-Proto`** plus Express `trust proxy 1` give `req.ip` the **real** client IP. Rate limits would otherwise count every user as nginx's IP.
- **`X-Request-Id $request_id`:** one ID follows a request from nginx through the API logs. Verified: the same ID appeared in the response and in the API log.
- **SPA fallback:** `try_files $uri /index.html` makes refreshing `/dashboard` load the app instead of an nginx 404.
- **Caching:** hashed `/assets/*` files are cached for a year (`immutable`), and `index.html` is `no-cache`, so a new deploy is picked up immediately.
- **nginx gotcha:** an `add_header` inside a `location` block **drops** every header inherited from `server`. The security headers therefore live in a snippet that's included in every location.
- **`proxy_read_timeout 130s`:** AI requests can wait up to about 110s on the server.
- **Vite variables are inlined at build time.** That's why `VITE_BASE_URL` is a build `ARG`, set to empty for same-origin relative URLs. The client now uses `??` instead of `||`, so an empty string isn't replaced by `localhost:8000`.

## 16. Compose profiles, anchors and service-name networking

- **Profiles:** one file serves both workflows. Plain `up` starts only the infra, for development. `--profile app` adds the API, worker and web containers.
- **YAML anchors** (`&api-common` and `<<: *api-common`): the API and worker share one config, since they're the same image with a different command.
- **Gotcha:** `<<` merges shallowly. That's why the shared environment has its own anchor (`&api-env`).
- **Service-name DNS:** inside the network the API reaches `mongo:27017`, not `localhost`, because `localhost` in a container is the container itself. `environment:` overrides `env_file:`, so the containers use local services even though your `.env` points elsewhere.
- **Scaling workers:** `docker compose --profile app up -d --scale worker=3`. The BullMQ limiter in Redis still caps Groq calls globally.

---

## Bugs and surprises found along the way

1. **IDOR in the AI feedback and study-material handlers.** They loaded records by id, then returned 401 if the owner didn't match. That leaked whether the record existed and used the wrong status code. They now use an owner-scoped `findOne` and return 404. Found by the tests.
2. **`skip: () => env.isTest` in the rate limiter** made rate limiting impossible to test. It was redundant (`limit()` already passes requests through until the limiters are initialised), so it was removed.
3. **8 vulnerable production dependencies:** `npm audit fix` brought the server to 0, using only non-breaking upgrades.
4. **The client used `||` for the base URL**, so an empty `VITE_BASE_URL` silently pointed at `localhost:8000`.

## Still to do

- **Run Prettier over the older files.** 38 files were never formatted. Do it in one dedicated commit before CI enforces `format:check` (Phase 6).
- **Upgrade `react-syntax-highlighter` to v16.** It's a breaking upgrade that fixes a moderate prismjs advisory in the client.
- **The `tar` advisory doesn't need action.** It comes from `mongodb-memory-server`, a dev-only package that never ships in an image.
- **E2E tests with Playwright** (login, create session, generate) against the compose stack.
- **Load tests with k6** and image scanning with Trivy, in Phases 6 and 10.
- **Your data:** the containerised Mongo starts empty. To move your existing data: `mongodump --uri "<old MONGO_URI>"`, then `mongorestore --uri mongodb://localhost:27017/proprep dump/`.

---

## Rapid-fire interview Q&A

1. **Unit vs integration test?** A unit test checks one function with no I/O. An integration test checks the real pieces wired together (HTTP, middleware, database). Unit tests are fast and precise; integration tests catch the bugs that happen where pieces join.
2. **Why not mock the database?** A mock only tests your assumptions about it. An in-memory real MongoDB exercises the real indexes, unique constraints and aggregations.
3. **How do you test code that calls a paid third-party API?** Intercept at the HTTP level (nock), so the retry, circuit-breaker and parsing code still run. It's free, fast and deterministic, and it can simulate outages.
4. **What does 80% coverage tell you?** Which code ran, not whether the behaviour is right. Use the threshold as a floor and assert real outcomes.
5. **What is a hermetic test?** One with no dependence on the machine's state, such as personal `.env` files, a running Redis, or the network. Same result everywhere.
6. **Why multi-stage builds?** Build tools and dev dependencies stay out of the shipped image, so it's smaller, faster to pull and safer.
7. **Why copy `package.json` before the source code?** Layer caching: dependencies are reinstalled only when the manifest changes.
8. **`npm ci` vs `npm install`?** `npm ci` installs exactly what the lockfile says and fails if it drifts. `npm install` may update the lockfile.
9. **Why not run containers as root?** A container escape would mean root on the host. Add a read-only filesystem, dropped capabilities and `no-new-privileges` for defence in depth.
10. **Why `CMD ["node","server.js"]` and not `npm start`?** Signals reach node directly, so graceful shutdown runs instead of a SIGKILL after the timeout. `init: true` adds tini as PID 1.
11. **Liveness vs readiness in Docker?** Docker's HEALTHCHECK should be liveness. Kubernetes uses both: readiness takes a pod out of the load balancer, and liveness restarts it.
12. **Why put nginx in front of Node?** Fast static file serving, gzip and caching, and a single origin (no CORS, SameSite=Strict cookies). It also gives TLS termination later and request IDs at the edge.
13. **Why must Express "trust proxy" behind nginx?** Otherwise `req.ip` is nginx's IP, and every user shares one rate-limit bucket.
14. **Does deleting files in a later Dockerfile layer shrink the image?** No. Lower layers are immutable. Delete in the same `RUN` that created the files, or use a smaller base image.
15. **What's in a `.dockerignore` and why?** `node_modules`, `.env`, tests and logs. It means faster builds and no secrets baked into image layers.
