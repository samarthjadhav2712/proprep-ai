# Phase 0 & 1: Repo hygiene and backend hardening

Learning notes for every change: **what** changed, **why** it was needed, **how** it works, and **how to see it yourself**.
Most new files also start with a comment explaining their purpose. Read the notes and the code side by side.

**Verified:** a 45-check end-to-end test ran against a throwaway in-memory MongoDB, and all checks passed (auth, validation, IDOR, CORS, refresh, logout, size limits). The client still builds.

---

## Contents
- [Phase 0: Repo hygiene](#phase-0-repo-hygiene)
  - [0.1 Untracking `.env` and uploads](#01-untracking-env-and-uploads)
  - [0.2 `.env.example` templates](#02-envexample-templates)
  - [0.3 ESLint, Prettier, Husky, lint-staged](#03-eslint-prettier-husky-lint-staged)
- [Phase 1: Backend hardening](#phase-1-backend-hardening)
  - [1.1 Config validation (fail fast)](#11-config-validation-fail-fast)
  - [1.2 Split `app.js` / `server.js`](#12-split-appjs--serverjs)
  - [1.3 Structured logging + request IDs](#13-structured-logging--request-ids)
  - [1.4 Central error handling](#14-central-error-handling)
  - [1.5 Input validation with zod](#15-input-validation-with-zod)
  - [1.6 NoSQL injection protection](#16-nosql-injection-protection)
  - [1.7 Security bug fixed: IDOR (the most important change)](#17-security-bug-fixed-idor-the-most-important-change)
  - [1.8 Security headers (helmet)](#18-security-headers-helmet)
  - [1.9 CORS allowlist](#19-cors-allowlist)
  - [1.10 Body-size limits](#110-body-size-limits)
  - [1.11 Auth hardening: access + refresh tokens](#111-auth-hardening-access--refresh-tokens)
  - [1.12 Login hardening](#112-login-hardening)
  - [1.13 File upload hardening](#113-file-upload-hardening)
  - [1.14 Health checks](#114-health-checks)
  - [1.15 Graceful shutdown](#115-graceful-shutdown)
  - [1.16 API versioning](#116-api-versioning)
  - [1.17 Client changes](#117-client-changes)
- [What YOU need to do](#what-you-need-to-do)
- [Known limitations (fixed in later phases)](#known-limitations-fixed-in-later-phases)
- [Interview questions you can now answer](#interview-questions-you-can-now-answer)

---

# Phase 0: Repo hygiene

## 0.1 Untracking `.env` and uploads

**What:** `git rm --cached Client/.env server/uploads/*.png`, plus a rewritten root [.gitignore](../../.gitignore).

**Why:**
- `.gitignore` only stops git from picking up **new** files. A file that was already committed stays tracked until you run `git rm --cached` (which removes it from git but keeps it on disk).
- The old ignore rule was `client/.env` (lowercase), but the folder is `Client`. Windows doesn't care about case, but Linux (CI servers, Docker) does, so the rule would silently fail there. The new rule `.env` matches in **every** folder.
- Uploaded images are **user data, not code**. Committing them bloats the repo forever (git keeps every version), and on a real server they'd be overwritten on each deploy.

**Good news:** I checked the full history. `server/.env` was **never** committed, and `Client/.env` only ever contained `VITE_BASE_URL`, which isn't a secret. **No keys were leaked.**

> 🧠 **Concept: anything in git history is public forever.** Deleting a file in a new commit doesn't remove it from older commits. If a secret is ever committed, **change the secret**. Rewriting history (`git filter-repo`) is only a cleanup step on top of that.

> 🧠 **Concept: `VITE_*` variables are public.** Vite copies them into the JavaScript bundle that every visitor downloads. Never put an API key in a `VITE_` variable.

## 0.2 `.env.example` templates

**What:** [server/.env.example](../../server/.env.example) and [Client/.env.example](../../Client/.env.example) contain every variable **name** with a placeholder value. They are committed.

**Why:** a new developer (or your CI pipeline, or Kubernetes) needs to know which variables exist. The template documents that without exposing real values.

## 0.3 ESLint, Prettier, Husky, lint-staged

| Tool | Job | File |
|---|---|---|
| **ESLint** | Finds **bugs**: unused variables, undefined names, `==` vs `===` | [server/eslint.config.js](../../server/eslint.config.js) |
| **Prettier** | **Formatting** only: indentation, quotes, line width | [server/.prettierrc.json](../../server/.prettierrc.json) |
| **Husky** | Runs scripts on git events (here: before each commit) | [.husky/pre-commit](../../.husky/pre-commit) |
| **lint-staged** | Runs ESLint/Prettier only on the files **you're committing** | root [package.json](../../package.json) |

**Why:** code review time shouldn't go into "missing semicolon" comments, and broken code shouldn't reach `main`. A pre-commit hook enforces this automatically.

**It already paid off:** the first ESLint run found an unused import in `app.js` and a needless regex escape plus a `let`-that-should-be-`const` in `aiController.js`.

New server scripts:
```bash
cd server
npm run lint         # find problems
npm run lint:fix     # auto-fix what's fixable
npm run format       # prettier on everything
```

> ⚠️ The hook only covers `server/` for now. The Client has **16 existing ESLint errors** (e.g. a config that flags `motion` as unused even though it's used as `<motion.div>`). Fix those first, then add `"Client/src/**/*.{js,jsx}"` to `lint-staged`.
>
> ⚠️ The first time you commit a server file, Prettier will reformat **the whole file**. That's expected and happens once. Consider committing that separately ("chore: format") so real changes stay easy to review.

---

# Phase 1: Backend hardening

## 1.1 Config validation (fail fast)

**File:** [server/config/env.js](../../server/config/env.js)

**Before:** `process.env.X` was read wherever it was needed. A missing `JWT_SECRET` only failed when someone tried to log in, perhaps days after the deploy.

**After:** all variables are validated **once at startup** with a zod schema. If anything is wrong, the process exits immediately with a readable message:
```
❌ Invalid environment configuration:
   - JWT_REFRESH_SECRET: JWT_REFRESH_SECRET is required
```
It also applies defaults (`PORT=8000`), converts types (`"8000"` → `8000`), and adds production-only rules (secrets at least 32 characters, the two JWT secrets must differ).

> 🧠 **Concept: fail fast.** Crashing at startup is *good*. In Kubernetes, the pod never becomes ready, so the old version keeps serving traffic and you notice right away. Crashing later, on a user's request, is bad.

**Try it:** comment out `MONGO_URI` in `server/.env` and run `npm run dev`.

## 1.2 Split `app.js` / `server.js`

- [server/app.js](../../server/app.js) builds the Express app (middleware + routes) and exports it. It **does not listen**.
- [server/server.js](../../server/server.js) connects to the DB, calls `listen()`, and handles shutdown.

**Why:** in Phase 4, tests will do `request(app).get('/api/v1/...')` with Supertest. They need the app without opening a port or registering process signal handlers.

> 🧠 **Middleware order matters.** A request flows through `app.use(...)` calls top to bottom. The logger comes first (so everything gets a request ID), and the error handler comes **last** (it catches whatever earlier middleware throws). Read `app.js` top to bottom; each step is numbered.

## 1.3 Structured logging + request IDs

**Files:** [server/config/logger.js](../../server/config/logger.js), [server/middlewares/requestLogger.js](../../server/middlewares/requestLogger.js)

**Before:** `console.log('HIT: /api/auth/login route handler')` printed free text, with no context and no levels.

**After:** **pino** writes structured JSON logs:
```json
{"level":"warn","time":...,"reqId":"3f2a...","req":{"method":"GET","url":"/api/v1/sessions/..."},"res":{"statusCode":404},"responseTime":3}
```
In development, `pino-pretty` shows the same thing readably:
```
[19:36:48] WARN: GET /api/v1/sessions/6b12... -> 404 (3ms)
```

**Why JSON?** In production, logs go to a system like Loki (Phase 9), where you query them: `{level="error"} |= "reqId=3f2a"`. Free text can't be filtered reliably.

**Request IDs:** each request gets a UUID. It's in every log line, returned in the `X-Request-Id` header, and included in error responses. A user reporting "it failed, requestId 3f2a..." leads you to the exact log lines.

**Redaction:** `Authorization` headers, cookies, passwords and tokens are replaced with `[REDACTED]`, because logs are read by many people and kept for a long time.

**In your code:** use `req.log.info(...)` / `req.log.error({ err }, "message")` inside handlers. It includes the request ID automatically. The `console.error` calls in `aiController` and `sarvamController` were switched to this.

## 1.4 Central error handling

**Files:** [server/utils/AppError.js](../../server/utils/AppError.js), [server/middlewares/errorHandler.js](../../server/middlewares/errorHandler.js)

**Before:** each controller had its own `try { } catch { res.status(500).json({ message: 'Server error', error: error.message }) }`.
- That was lots of duplication, with inconsistent response shapes.
- `error.message` was **sent to the client**, which can leak internal details (DB errors, file paths).
- An invalid id (`/sessions/abc`) produced a 500 instead of a 400.

**After:**
```js
// controller: just throw
if (!session) throw AppError.notFound("Session not found");
```
→ **Express 5 automatically forwards errors from async handlers** to the error middleware. (Express 4 needed try/catch or `express-async-handler`. Express 5 doesn't, so the boilerplate disappears.)

The error handler:
1. **Normalizes** known errors: Mongoose `CastError` → 400, `ValidationError` → 400, duplicate key `11000` → 409, Multer file too large → 400, JSON too large → 413, malformed JSON → 400.
2. Gives every error the **same response shape**: `{ success: false, message, code, details?, requestId }`.
3. **Hides 5xx messages in production** ("Internal server error") but shows them, with the stack, in development.

> 🧠 **Concept: operational vs programmer errors.** "Email already exists" is *expected*: tell the user (4xx). "Cannot read property of undefined" is a *bug*: log it, don't expose it (5xx). `AppError` marks the first kind.

> 🧠 **`code` vs `message`.** `message` is for humans and may change. `code` (`TOKEN_EXPIRED`, `VALIDATION_ERROR`) is a stable contract the frontend can branch on.

## 1.5 Input validation with zod

**Files:** [server/middlewares/validate.js](../../server/middlewares/validate.js), [server/validators/](../../server/validators/)

**Before:** checks like `if (!role || !experience)`. They didn't check types, lengths or extra fields, and some routes had no checks at all.

**After:** every route declares a schema:
```js
router.post("/create", validate({ body: createSessionSchema }), createSession);
```
The middleware rejects bad input with a 400 and the first error message (the frontend already shows `error.response.data.message`). It then **replaces `req.body` with the parsed result**: trimmed strings, numbers converted from `"10"`, defaults applied, unknown fields **removed**. Controllers can trust their input.

**Why max lengths everywhere?** Those strings go into **AI prompts** (you pay per token) and into the database. Without caps, one request could send a 1 MB "role". The AI routes also cap `numberOfQuestions` at 20 (someone could have asked for 10,000).

**Why validate `:id` params?** `/sessions/abc` now returns a clean `400 Invalid id` instead of a Mongoose crash turning into a 500.

> 🧠 **Express 5 detail:** `req.query` is a read-only getter, so `req.query = x` throws. `validate.js` uses `Object.defineProperty` to work around that.

**Try it:** register with a 3-character password and you'll get `"Password must be at least 8 characters"`.

## 1.6 NoSQL injection protection

**File:** [server/middlewares/sanitize.js](../../server/middlewares/sanitize.js)

**The attack:**
```json
POST /api/auth/login
{ "email": { "$ne": null }, "password": "guess" }
```
`User.findOne({ email: { $ne: null } })` means "find any user whose email isn't null", which returns the first user. Operators like `$gt`, `$regex` and `$where` can be abused the same way.

**Defense in depth (two independent layers):**
1. zod rejects an object where a string is expected (the login above → 400).
2. `sanitize.js` strips any key starting with `$` or containing `.` from the body and query, on every route.

> 🧠 Why not the `express-mongo-sanitize` package? It assigns to `req.query`, which **crashes on Express 5**. The sanitizer here is about 20 lines and you can read all of it.

## 1.7 Security bug fixed: IDOR (the most important change)

**Files:** [sessionController.js](../../server/controllers/sessionController.js), [questionController.js](../../server/controllers/questionController.js), [mockTestController.js](../../server/controllers/mockTestController.js), [mockInterviewController.js](../../server/controllers/mockInterviewController.js)

**IDOR = Insecure Direct Object Reference.** These endpoints loaded a record by id **without checking who owns it**:

| Endpoint | What any logged-in user could do |
|---|---|
| `GET /sessions/:id` | Read **anyone's** session, questions and notes |
| `POST /questions/:id/pin` | Pin/unpin anyone's questions |
| `POST /questions/:id/note` | **Overwrite** anyone's notes |
| `POST /questions/add` | Add questions to anyone's session |

**Fix:** put the owner **into the query**:
```js
// before
Session.findById(req.params.id)
// after
Session.findOne({ _id: req.params.id, user: req.user.id })
```
A single query, and if it isn't yours, it simply isn't found → **404**.

Questions have no `user` field (question → session → user), so `findOwnedQuestion()` checks ownership through the session.

> 🧠 **Why 404 and not 403?** A 403 confirms "this id exists, it just isn't yours", which leaks information. A 404 reveals nothing.

> 🧠 IDOR ("Broken Access Control") is **#1 in the OWASP Top 10**. Being able to explain this bug and its fix is valuable in interviews. **Rule: authentication ("who are you?") ≠ authorization ("may you touch *this*?").** `protect` only handles the first.

The test confirmed it: a second user ("Bob") got 404 on all five operations against Alice's data, while Alice could still use her own.

## 1.8 Security headers (helmet)

`app.use(helmet(...))` adds about 15 response headers:
- `X-Content-Type-Options: nosniff`: the browser won't guess file types (blocks some XSS tricks)
- `Strict-Transport-Security`: the browser always uses HTTPS for this domain
- `X-Frame-Options` / CSP `frame-ancestors`: the site can't be embedded in an iframe (clickjacking)
- Removes `X-Powered-By: Express`, which would tell attackers your stack

`crossOriginResourcePolicy: "cross-origin"` is relaxed so the frontend (on another domain) can still show images from `/uploads`.

**Try it:** `curl -I http://localhost:8000/healthz`

## 1.9 CORS allowlist

**Before:** `origin: "*"` meant **any website** could call your API from a visitor's browser.

**After:** only origins listed in `CORS_ORIGINS` (default `http://localhost:5173`). Others get a 403.

> 🧠 **CORS is enforced by the browser, not the server.** It doesn't stop curl or Postman; it stops *other websites' JavaScript* from using your users' browsers against your API. Authentication still protects the data itself.

> 🧠 **`*` can't be combined with cookies.** Browsers reject `credentials: true` with `origin: *`. The refresh-token cookie (1.11) requires an explicit allowlist.

## 1.10 Body-size limits

`express.json({ limit: "1mb" })`. Without a limit, a client can send a huge body that the server buffers and parses, a cheap way to exhaust memory. Oversized bodies now get `413 Payload Too Large`.

## 1.11 Auth hardening: access + refresh tokens

**Files:** [server/utils/tokens.js](../../server/utils/tokens.js), [authController.js](../../server/controllers/authController.js), [Client/src/utils/axiosInstance.js](../../Client/src/utils/axiosInstance.js)

**Before:** one JWT valid for **7 days**, stored in `localStorage`.
- A JWT **can't be revoked**. If stolen, the attacker has 7 days of access.
- `localStorage` is readable by **any** JavaScript on the page, so one XSS bug means stolen tokens.
- "Logout" only deleted the token in *your* browser. A copied token kept working.

**After:**

| | Access token | Refresh token |
|---|---|---|
| Lifetime | **15 min** | 7 days |
| Where | Response body → `localStorage` → `Authorization` header | **httpOnly cookie** (JS can't read it) |
| Used for | Every API call | Only `POST /auth/refresh` |
| Secret | `JWT_SECRET` | `JWT_REFRESH_SECRET` (different!) |

**The flow:**
```
login ──► { token: <access> }  +  Set-Cookie: refreshToken=...; HttpOnly; Path=/api/v1/auth
   ...15 minutes later...
GET /sessions  ──► 401 TOKEN_EXPIRED
   axios interceptor ──► POST /auth/refresh  (browser attaches cookie automatically)
                    ◄── { token: <new access> }  + new refresh cookie (rotation)
   retry GET /sessions ──► 200     (the user never noticed)
```

**Revocation:** each user has a `tokenVersion`, which is copied into the refresh token. **Logout increments it**, so every refresh token issued before stops working.

**Cookie flags, each one a security control:**
- `httpOnly`: invisible to JavaScript (XSS can't steal it)
- `secure`: HTTPS only (in production)
- `sameSite`: `lax` in dev; `none` in production because the client and API are on different domains
- `path=/api/v1/auth`: sent **only** to auth endpoints, not with every request

**Client-side details worth studying** in `axiosInstance.js`:
- `withCredentials: true` is needed for the browser to send cookies cross-origin.
- **One shared refresh promise:** if 5 requests get a 401 at once, only **one** `/refresh` call goes out. (With rotation, 5 parallel refreshes would cancel each other.)
- An `_retry` flag ensures each request is retried only once, so it can't loop forever.
- Login/register failures (401) don't trigger a refresh.

> 🧠 The access token is still in `localStorage`, which keeps the client change small. The access token is now only good for 15 minutes, which limits the damage. The stricter option is to keep it **in memory only** (a JS variable) and get a fresh one from `/refresh` on page load. That's a good follow-up.

> 🧠 Algorithm pinning: `jwt.verify(token, secret, { algorithms: ["HS256"] })`. Never let the token's own header decide how it's verified (the "alg confusion" attack).

## 1.12 Login hardening

In [authController.js](../../server/controllers/authController.js):
- **Same error for "no such email" and "wrong password"**, so attackers can't use login to discover which emails are registered.
- **Timing attack protection:** bcrypt takes about 250ms. If unknown emails returned in 5ms, response *timing* would still reveal which emails exist. So bcrypt runs against a dummy hash even when the user doesn't exist.
- **bcrypt cost 10 → 12** (about 4x slower to brute-force).
- **Password rules:** 8 to 72 characters on register. (bcrypt ignores everything past 72 bytes, and huge inputs make hashing slow.) Login has no minimum, so old accounts still work.
- **Emails normalized** (trimmed, lowercased). Login uses a **case-insensitive collation**, so users who registered as `John@Mail.com` before this change can still log in.
- **`password` and `tokenVersion` are `select: false`** in the User model, so they're never returned unless explicitly requested. That's safer than remembering `.select('-password')` everywhere.
- Status for bad credentials changed from 400 to **401** (the correct code).

## 1.13 File upload hardening

**File:** [server/middlewares/uploadMiddleware.js](../../server/middlewares/uploadMiddleware.js)

| Problem | Fix |
|---|---|
| No size limit (someone could fill the disk) | 2 MB for images, 10 MB for audio |
| Filename came from the user (`../../x.js`, spaces, collisions) | `timestamp-uuid.ext`, with the extension taken from an allowlisted MIME type |
| `'uploads/'` relative to the current working directory (breaks depending on where you start node) | Absolute path from `__dirname` |
| STT audio upload accepted any file of any size | Audio only, 10 MB |

## 1.14 Health checks

**File:** [server/routes/healthRoutes.js](../../server/routes/healthRoutes.js)

| Endpoint | Question it answers | If it fails, Kubernetes... |
|---|---|---|
| `GET /healthz` (liveness) | "Is the process alive?" | **restarts** the container |
| `GET /readyz` (readiness) | "Can I serve traffic?" (DB connected, not shutting down) | **stops sending traffic** (no restart) |

> 🧠 **Don't check the DB in liveness.** If Mongo goes down and liveness fails, Kubernetes restarts *every* API pod in a loop, which doesn't fix Mongo. Readiness is the right place for dependency checks.

These are used in Phase 5 (Docker `HEALTHCHECK`) and Phase 7 (k8s probes). They're excluded from request logs because they're polled every few seconds.

## 1.15 Graceful shutdown

**File:** [server/server.js](../../server/server.js)

On a redeploy, the old process receives **SIGTERM**. If it just exits, every in-flight request (for example a 20-second AI generation) fails. Now it:
1. sets `isShuttingDown`, so `/readyz` returns 503 and the load balancer stops routing to this instance
2. `server.close()`: stops accepting new connections
3. waits for in-flight requests to finish
4. closes MongoDB cleanly
5. exits, or **force-exits after 25s** (Kubernetes sends SIGKILL at 30s)

Also:
- `unhandledRejection` / `uncaughtException` → log as fatal and exit. The process state is unknown at that point, so let Docker or Kubernetes restart it.
- `keepAliveTimeout = 65s`, longer than a typical load balancer's 60s idle timeout. This avoids random 502s when the LB reuses a socket Node just closed.
- The DB connects **before** `listen()`, so the server never accepts requests it can't serve.

> ⚠️ I couldn't test SIGTERM on Windows (Windows has no real SIGTERM). Ctrl+C (SIGINT) uses the same path. You'll see the full behavior in Docker in Phase 5.

## 1.16 API versioning

All routes are now under **`/api/v1/...`** ([server/routes/index.js](../../server/routes/index.js)). The old `/api/...` paths **still work** but return a `Deprecation: true` header, so an old cached frontend doesn't break. Remove that alias once you've redeployed the client.

> 🧠 Once a mobile app or another team depends on your response shapes, you can't change them freely. Versioning lets you ship `/api/v2` next to `v1` and retire `v1` gradually.

## 1.17 Client changes

| File | Change |
|---|---|
| [apiPath.js](../../Client/src/utils/apiPath.js) | `/api/` → `/api/v1/`; added `REFRESH`, `LOGOUT` |
| [axiosInstance.js](../../Client/src/utils/axiosInstance.js) | `withCredentials`, silent refresh on 401, timeout raised from 30s to 60s for AI calls, logs `requestId` on 5xx |
| [ProfileInfoCard.jsx](../../Client/src/components/Cards/ProfileInfoCard.jsx) | Logout now calls `POST /auth/logout` (only the server can clear an httpOnly cookie) |

---

# What YOU need to do

1. **Local:** `server/.env` already has a generated `JWT_REFRESH_SECRET` appended. Check that `PORT` matches your client (`VITE_BASE_URL`, default 8000).
2. **Run `npm install` in the repo root** on any machine you clone to. It installs Husky and activates the pre-commit hook.
3. **Production (Vercel or wherever the server runs), add these env vars:**
   - `NODE_ENV=production`
   - `JWT_REFRESH_SECRET=<new random 48+ char string>`, generated with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
   - `JWT_SECRET`: make sure it's 32+ characters, or the server will refuse to start (by design)
   - `CORS_ORIGINS=https://your-frontend-domain.vercel.app` (no trailing slash)
4. **GitHub branch protection:** this is a setting, not code. Go to Settings → Branches → Add rule for `main` → require a pull request before merging. Once CI exists (Phase 6), also require status checks to pass.
5. **Commit.** Nothing has been committed. Suggested split:
   - `chore: stop tracking .env and uploads, add env templates`
   - `chore: add eslint, prettier, husky`
   - `feat(server): phase 1 hardening (validation, errors, logging, auth, IDOR fix)`
   - `feat(client): use /api/v1 and refresh tokens`

---

# Known limitations (fixed in later phases)

| Limitation | Fixed in |
|---|---|
| No rate limiting: login can be brute-forced, AI endpoints can be spammed | Phase 3 (Redis + rate limiter) |
| Logout revokes **all** devices (no per-device token list) | Phase 3 (Redis) |
| Uploads on local disk: won't work with several instances or containers | Phase 3 (MinIO) |
| MIME type is client-reported, not verified by file contents ("magic bytes") | Phase 3 |
| No DB indexes or pagination | Phase 2 |
| `aiController.js` still has its own try/catch blocks (left as-is because it had uncommitted work in progress) | Refactor it the same way as the other controllers |
| No automated tests (the 45 checks were a one-off script) | Phase 4 |

---

# Interview questions you can now answer

1. What is IDOR, and how did you find and fix it in your project?
2. Why use access + refresh tokens instead of one long-lived JWT? Where do you store each, and why?
3. What do `httpOnly`, `secure` and `sameSite` protect against?
4. Explain a NoSQL injection with an example payload. How do you defend against it?
5. Why does CORS `*` not work with cookies? Does CORS protect your API from curl?
6. What's the difference between liveness and readiness probes? Why shouldn't liveness check the DB?
7. What happens to in-flight requests during a deploy, and how does graceful shutdown help?
8. Why structured (JSON) logs? What's a request ID for?
9. How does Express 5 error handling differ from Express 4?
10. How can login response *timing* leak information, and how do you prevent it?
11. Why validate config at startup instead of reading `process.env` as needed?
