# Phase 6 & 7: CI with GitHub Actions, and Kubernetes without Helm (short notes for interviews)

---

# PHASE 6: CI (GitHub Actions)

**Files:**
- [.github/workflows/ci.yml](../../.github/workflows/ci.yml)
- [.github/dependabot.yml](../../.github/dependabot.yml)

**Verified locally:**
- actionlint reports no problems.
- The server tests pass against a real Mongo service, the same way CI runs them: 121 of 121.
- Both `npm audit` gates pass.
- Both Trivy image scans pass (after the fixes listed below).
- It runs on GitHub the first time you push.

## 1. The pipeline

```
push / PR ──► server: lint → audit → tests (real Mongo + Redis service containers) ─┐
          └─► client: tests → audit → build ────────────────────────────────────────┴─► docker (api, web):
                                                                                        build → Trivy scan → push to ghcr.io (main only)
```

**Why CI exists:** every change is checked the same way, on a clean machine, before it can be merged. "It works on my laptop" stops being an argument.

## 2. Jobs, needs and matrix

- **The `server` and `client` jobs run in parallel.** That's faster feedback.
- **`docker` has `needs: [server, client]`.** Images are never built from code that fails its tests.
- **`strategy.matrix`:** the same steps run once per image (`api` and `web`), in parallel. There's no copy-pasted job.
- **`fail-fast: false`:** if one image fails, the other still finishes, so you see every problem in one run.

## 3. Service containers

**What:** `services: mongo, redis` start real databases next to the job, like docker-compose.

**Why:** the integration tests run against the same MongoDB and Redis as production, not mocks. `MONGO_URI_TEST` makes the test setup skip downloading mongod. `TEST_REDIS_URL` turns on the Redis, queue and quota tests, so CI runs **all** 121 tests.

## 4. Supply-chain security: pin actions to commit SHAs

```yaml
- uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
```

**Why:** a tag like `@v7` can be **moved** to different code. On 19 March 2026, attackers used a stolen credential to force-push **76 of the 77 tags** of `aquasecurity/trivy-action` to credential-stealing malware (CVE-2026-33634). Every pipeline using `@v0.x` ran it. A commit SHA can't be changed.

**Dependabot** opens pull requests to update the SHAs, so pinning doesn't mean falling behind.

**Interview line:** "I pin third-party actions by SHA because of the 2026 trivy-action tag hijack."

## 5. Least privilege for the CI token

- **`permissions: contents: read` at the top.** The automatic `GITHUB_TOKEN` can only read the repo.
- **Only the docker job gets `packages: write`,** to push images.
- **Pull requests never log in to the registry** (`if: push && main`). A PR from a fork can't steal credentials or publish images.
- **`secrets.GITHUB_TOKEN`** is built in, short-lived and scoped to this repo, so there's no long-lived password to store.

## 6. Speed: caching and concurrency

- **`setup-node` with `cache: npm`** reuses the npm download cache, keyed on the lockfile.
- **`cache-from/to: type=gha`** reuses Docker layers between runs. If `package.json` didn't change, `npm ci` inside the Dockerfile is skipped.
- **`concurrency` + `cancel-in-progress`** cancels the run for an old commit when you push a new one.
- **`timeout-minutes`:** a hung job fails after 10–20 minutes instead of burning 6 hours.

## 7. Quality gates (each one fails the build)

| Gate | Catches |
|---|---|
| `npm run lint` | Bugs like unused or undefined variables |
| `npm audit --omit=dev --audit-level=high` | Known-vulnerable **production** dependencies |
| Tests + **coverage threshold** | Broken behaviour, coverage dropping |
| `vite build` | Client code that doesn't compile |
| **Trivy** image scan (HIGH/CRITICAL that have a fix) | Vulnerable OS packages and libraries **inside the image** |

**`ignore-unfixed: true`:** a vulnerability with no fixed version yet can't be acted on. Failing on it would block every build for nothing, so only fixable issues fail the build.

## 8. What the gates found (before the first push)

1. **The client audit failed** with a high-severity `tar` advisory. It came in through `@tailwindcss/vite`, which is listed under `dependencies`. Fixed by upgrading Tailwind 4.1 → 4.3, a minor version; the new version doesn't use `tar` at all.
2. **Trivy failed both images.** The cause was OS packages (OpenSSL, BusyBox, zlib) with published fixes that weren't in the base images yet. Fixed with `apk upgrade --no-cache` in the runtime stage, plus `--pull` for fresh base images.
3. **Trivy still failed the web image:** 4 CRITICAL nginx CVEs. They're fixed in nginx **1.30.7**, but the `stable-alpine` image was still on 1.30.6. Switched to **mainline `1.31-alpine`**, since mainline gets security fixes first and is what nginx.org recommends.

**The lesson to tell in an interview:** an image that was clean last month isn't clean today. That's why the scan runs on **every** build, and why base images get rebuilt regularly (Dependabot's `docker` ecosystem).

## 9. Image tags: why `sha-abc1234`, not `latest`

- **`type=sha` tags are immutable.** The tag always points to the same code. You know exactly which commit is running, and a rollback means changing one tag.
- **`latest` moves**, so two servers both running "latest" may run different code. It's only pushed on main, for convenience.
- **ArgoCD (Phase 8)** will deploy these SHA tags from ghcr.io.

## 10. Not in CI yet (on purpose)

- **`format:check`:** 38 older files were never formatted. Run Prettier once in a dedicated commit, then enable it.
- **Client `npm run lint`:** the existing client lint errors need fixing first.
- **Possible additions:** E2E tests (Playwright) against the compose stack, and SARIF upload of the Trivy results to the GitHub Security tab.

## Rapid-fire Q&A (CI)

1. **CI vs CD?** CI builds and tests every change automatically. CD deploys passing builds automatically: delivery means one click to release, deployment means fully automatic.
2. **Why pin actions by SHA?** Tags can be force-pushed to malicious code (the trivy-action incident in 2026). SHAs are immutable.
3. **How do you keep secrets safe in CI?** Least-privilege `permissions`, the built-in short-lived `GITHUB_TOKEN`, and no secrets on fork PRs. Never echo secrets in logs.
4. **How do you make CI fast?** Run jobs in parallel, cache dependencies, cache Docker layers (GHA cache), and cancel outdated runs.
5. **What does Trivy scan?** OS packages and language dependencies inside the image, compared against vulnerability databases.
6. **Why `ignore-unfixed`?** Unfixable findings can't be acted on, and blocking on them trains people to ignore the gate.
7. **Why tag images with the commit SHA?** It's immutable and traceable, and rollback is easy. `latest` is ambiguous.
8. **What is a matrix build?** The same job runs with different parameters (images, Node versions, operating systems), in parallel.

---

# PHASE 7: KUBERNETES (plain manifests, no Helm)

**Files:** [k8s/](../../k8s/). There's one numbered YAML file per component, so `kubectl apply -f k8s/` applies them in order.

| File | Kubernetes objects |
|---|---|
| `00-namespace.yaml` | Namespace `proprep` |
| `01-configmap.yaml` | ConfigMap `app-config` (non-secret settings) |
| `create-secrets.sh` | Secret `app-secrets`, created from `server/.env` (prints no values) |
| `10-mongo.yaml`, `11-redis.yaml`, `12-object-storage.yaml` | PVC + Deployment + Service each |
| `20-api.yaml` | Deployment (probes, security, resources) + Service |
| `21-worker.yaml` | Deployment (no Service: it pulls jobs from Redis) |
| `22-web.yaml` | Deployment + Service |
| `30-hpa.yaml` | HorizontalPodAutoscaler for the API |
| `40-ingress.yaml` | Ingress: `/api` and `/uploads` go to the API, `/` goes to web |

**Verified:**
- **12 pods healthy, 0 restarts.** The 3 volumes are Bound.
- **Smoke test through the Ingress passed:** sign-up, refresh cookie, upload to RustFS, cache HIT, duplicate email rejected.
- **Zero-downtime rolling update:** 0 failed requests out of 383.
- **Data survives a pod being deleted.**
- **The HPA scaled 2 → 6 under load and back to 2.**

## Commands (the whole workflow)

```bash
# 1. CLUSTER: one node, inside Docker, with metrics-server (for HPA) and an ingress controller
minikube start -p proprep --driver=docker --cpus=4 --memory=4096 --addons=metrics-server,ingress

# 2. IMAGES: the node has its OWN container runtime and can't see your local Docker images
docker compose --profile app build                 # or: docker build -t proprep-api:1.0.1 ./server
docker tag proprep-api:local proprep-api:1.0.1
docker tag proprep-web:local proprep-web:1.0.0
minikube -p proprep image load proprep-api:1.0.1 proprep-web:1.0.0

# 3. APPLY
kubectl apply -f k8s/00-namespace.yaml
bash k8s/create-secrets.sh                          # Secret from server/.env
kubectl apply -f k8s/                               # everything else
kubectl -n proprep get pods,pvc,svc,hpa,ingress     # watch it come up

# 4. ONE-TIME: create indexes (autoIndex is off in production)
kubectl -n proprep exec deploy/api -- node scripts/syncIndexes.js

# 5. OPEN IT (Windows + Docker driver: the node IP isn't reachable from the host)
kubectl -n ingress-nginx port-forward svc/ingress-nginx-controller 8081:80
#   then browse http://proprep.localhost:8081
#   (alternative: `minikube -p proprep tunnel` in an admin terminal -> http://proprep.localhost)

# Everyday commands
kubectl -n proprep logs -f deploy/api                         # logs (one pod of the deployment)
kubectl -n proprep describe pod <name>                        # events: why is it Pending/CrashLooping?
kubectl -n proprep rollout status deploy/api                  # watch a rollout
kubectl -n proprep rollout undo deploy/api                    # roll back to the previous version
kubectl -n proprep scale deploy/worker --replicas=3           # scale manually
kubectl -n proprep rollout restart deploy/api deploy/worker   # pick up ConfigMap/Secret changes
kubectl top pods -n proprep                                   # CPU/memory (metrics-server)

# Stop / delete
minikube stop -p proprep             # pause the cluster (data kept)
minikube delete -p proprep           # delete the cluster and ALL its data
```

## 11. Cluster and images

- **minikube** runs a one-node cluster inside a Docker container. k3d and kind do the same; real clusters use kubeadm, k3s or a managed service.
- **The node's container runtime (containerd) is separate from your Docker.** That's why `minikube image load` exists. In the GitOps setup (Phase 8), the cluster pulls `ghcr.io/<you>/proprep-api:sha-xxxx` from the registry that CI pushes to.
- **Fixed tags (`1.0.1`), never `:latest`.**
  - You always know what's running.
  - A new tag *is* the trigger for a rollout. Applying the same `:latest` changes nothing, because the pod spec didn't change.
  - `imagePullPolicy: IfNotPresent` means "use the local copy".

## 12. Deployment

**What:** "keep N identical pods running." It replaces crashed pods and rolls out new versions. Under the hood a Deployment manages **ReplicaSets**, one per version, which is what `rollout undo` switches back to.

- **`selector.matchLabels` must match `template.metadata.labels`.** Labels are how a Deployment, and also a Service or HPA, finds its pods.
- **`strategy: RollingUpdate, maxSurge: 1, maxUnavailable: 0`:** start a new pod, wait until it's **ready**, then remove an old one. Capacity never drops.
- **`strategy: Recreate` for the databases:** a ReadWriteOnce volume can't be safely used by two database processes at once.
- **No `replicas:` on the API, on purpose.** The HPA owns that number. If the YAML said `replicas: 2`, every `kubectl apply` would reset an autoscaled 6 back to 2 in the middle of a spike.

**Verified:** 383 requests during the 1.0.0 → 1.0.1 rollout, **0 failed**.

## 13. Probes (and the bug the load test found)

| Probe | Question | On failure |
|---|---|---|
| startup | "Has it finished starting?" | Liveness and readiness wait; after 60s the container is restarted |
| liveness (`/healthz`) | "Is it stuck?" | Container is **restarted** |
| readiness (`/readyz`) | "Can it take traffic?" | Pod is **removed from the Service** (not restarted) |

- **Liveness checks no dependencies.** If Mongo is down, restarting every API pod doesn't help.
- **Readiness checks Mongo and returns 503 during shutdown,** so traffic drains before the pod exits.

**Bug found under load:** with the default `timeoutSeconds: 1`, pods busy with bcrypt answered `/healthz` too slowly. Liveness failed, and the kubelet **restarted busy but healthy pods in the middle of the spike**. That killed in-flight requests (24 errors) and pushed load onto the remaining pods, the start of a **cascading failure**.

**Fix:** liveness timeout 5s with 3 failures (about 30s stuck before a restart); readiness timeout 3s.

**Result:** 0 errors, 0 restarts, and 44% more successful logins in the same test.

**Interview line:** "Liveness should mean *stuck*, not *busy*. An aggressive liveness probe turns overload into an outage."

## 14. Graceful termination in Kubernetes

When a pod is deleted, two things happen **at the same time**: it's removed from the Service endpoints, and it receives SIGTERM. The ingress can still send it requests for a moment.

- **`preStop: sleep: {seconds: 5}`** keeps the pod serving while the endpoint removal propagates. Then the app's own graceful shutdown runs (from Phase 1).
- **`terminationGracePeriodSeconds`** is the deadline before SIGKILL: 35s for the API (5 + 25 + margin) and 70s for the worker, which waits for AI jobs.

## 15. Service

**What:** a stable DNS name and virtual IP in front of a changing set of pods. It load-balances only across **ready** pods that match its label selector.

- **ClusterIP** (the default) is internal only. Mongo, Redis and RustFS are never exposed.
- **DNS:** `mongo` resolves to `mongo.proprep.svc.cluster.local`. That's why `MONGO_URI` is `mongodb://mongo:27017`.
- **The API Service is named `api`** because the web image's nginx proxies to `http://api:8000`. The same image works in compose and in Kubernetes.
- **Other types:** NodePort (a port on every node) and LoadBalancer (an external IP from the cloud or MetalLB). Ingress is the usual way in for HTTP.

## 16. ConfigMap and Secret

- **`envFrom`** turns every key into an environment variable. The same image runs with different config in each environment (the 12-factor rule).
- **`secretKeyRef`** reads a **single** key. RustFS reads the same `S3_ACCESS_KEY`/`S3_SECRET_KEY` as the API, under its own variable names, so the credentials can't drift apart.
- **Secrets are base64-encoded, not encrypted.** Anyone allowed to `kubectl get secret` can read them. Protect them with RBAC and keep them out of git. For GitOps, use Sealed Secrets or External Secrets (Phase 8).
- **`create-secrets.sh`** is idempotent: `create --dry-run=client -o yaml | kubectl apply -f -`. It never prints a value, writes to a private temp file that's deleted on exit, and generates the RustFS password on the first run.
- **Changing a ConfigMap or Secret doesn't restart pods.** Run `kubectl rollout restart` afterwards.

## 17. Volumes

- **PVC (PersistentVolumeClaim):** "I need 2Gi of ReadWriteOnce storage." The **StorageClass** (minikube's `standard`) provisions a **PV** automatically (dynamic provisioning).
- **Verified:** I deleted the Mongo pod, Kubernetes created a new one, and the user was still there.
- **emptyDir:** scratch space that lives as long as the **pod**. It's the only writable path with `readOnlyRootFilesystem: true`, so it's mounted at `/tmp`.
- **The API is stateless.** Uploads go to RustFS, which has its own volume. That's why the API can scale to 6 replicas and back freely.
- **Production note:** databases usually run as a **StatefulSet** (stable identity, one PVC per replica) or outside the cluster. One replica with `Recreate` is the simplest correct setup with the concepts used here.

## 18. HPA (HorizontalPodAutoscaler)

```
desired replicas = ceil( current replicas x current CPU% / target CPU% )
```

- **The CPU % is relative to `resources.requests.cpu`** (100m). There's no HPA without requests, and no HPA without metrics-server.
- **Why CPU for the API:** bcrypt (login and register) is CPU-bound. AI calls mostly *wait* on Groq, and the BullMQ limiter caps them anyway.
- **`minReplicas: 2`** survives one pod dying. **`maxReplicas: 6`** is a cost and safety ceiling.
- **`behavior`:** scale up immediately; scale down only after a 120s stabilization window, so the replica count doesn't flap.

**Verified:**
- 3 load pods ran logins for 150s.
- CPU hit 316% of the target, and the HPA went **2 → 6**. It then peaked at 949% with all 6 pods, so maxReplicas was the limit.
- About 2 minutes after the load stopped, it went **6 → 2** ("All metrics below target").

## 19. Ingress

- **The Ingress object is only routing rules.** The **ingress controller** (ingress-nginx, a minikube add-on) is the reverse proxy that applies them.
- **Host-based routing:** `proprep.localhost`. Any `*.localhost` name resolves to 127.0.0.1, so no hosts-file edit is needed. **Path-based routing:** `/api` and `/uploads` go to the API; `/` goes to web.
- **Annotations** configure the controller: 130s timeouts for AI requests, and a 12m body limit for audio.
- **One origin** means no CORS preflights and SameSite=Strict cookies, the same idea as nginx in compose.
- **`trust proxy 1`** still works: the controller is the single hop in front of the API.
- **ingress-nginx was retired in 2026.** Its successor is the **Gateway API** (`Gateway` + `HTTPRoute`). The routing concepts are the same.

## 20. Pod security (same hardening as compose, in Kubernetes terms)

| Setting | Effect |
|---|---|
| `runAsNonRoot` + `runAsUser` | Refuses to start as root |
| `readOnlyRootFilesystem` + emptyDir `/tmp` | Can't write anywhere else (verified) |
| `allowPrivilegeEscalation: false`, `capabilities.drop: [ALL]` | No privilege escalation |
| `seccompProfile: RuntimeDefault` | Blocks dangerous system calls |
| `automountServiceAccountToken: false` | No Kubernetes API token inside the pod (verified: the token directory doesn't exist) |
| requests/limits on every container | Fair scheduling; a leak gets OOM-killed instead of starving the node |

## Problems we hit (good interview stories)

1. **The disk filled up during cluster creation**, and Docker Desktop crashed. After restarting, the ingress controller crash-looped with `exec format error`: its image was **corrupted** by the interrupted write.
   - The fix was to remove the image **by ID** (it was pinned by digest, so removing by tag did nothing) and let the kubelet pull it again.
   - The lesson: monitor disk space on nodes. Kubernetes evicts pods under DiskPressure for exactly this reason.
2. **The API crash-looped at startup** with `ECONNREFUSED object-storage:9000`. Kubernetes has no `depends_on`, and the API started before RustFS. `initStorage` now retries (10 × 2s), so the API tolerates dependencies that aren't ready yet, as it already did for Mongo and Redis.
3. **The liveness probe restarted busy pods under load** (section 13).
4. **The rate limiter proved it's shared:** during the rollout test, 2 API pods together allowed about 300 requests, not 300 each, because the counter lives in Redis.

## Same fix for docker-compose

The compose stack also runs with `NODE_ENV=production` (autoIndex off). After the first `up`, run:

```bash
docker compose exec api node scripts/syncIndexes.js
```

## Rapid-fire Q&A (Kubernetes)

1. **Pod vs Deployment?** A pod is one or more containers that are scheduled together. A Deployment keeps N pods running and rolls out new versions through ReplicaSets.
2. **How does a Service find its pods?** By label selector. It only routes to pods that are **ready**.
3. **Liveness vs readiness vs startup?** Liveness failing means restart. Readiness failing means no traffic. Startup protects slow boots. Liveness must not depend on external services or be too strict.
4. **How do you deploy with zero downtime?** RollingUpdate with `maxUnavailable: 0`, readiness probes, a preStop sleep, and graceful SIGTERM handling.
5. **ConfigMap vs Secret?** Same mechanism, but Secrets are meant for sensitive data. They're only base64-encoded, so RBAC is needed, and encryption at rest and Sealed or External Secrets for git.
6. **Why doesn't my pod see the new ConfigMap value?** Environment variables are read at container start. Run `kubectl rollout restart`.
7. **PV vs PVC vs StorageClass?** A PVC is a request for storage, a PV is the actual storage, and a StorageClass provisions PVs on demand.
8. **Why is the API a Deployment but Mongo should be a StatefulSet?** Stateless pods are interchangeable. Databases need stable identity and one volume per replica.
9. **How does the HPA decide?** `ceil(replicas × current/target)` on a metric relative to the **requests**. It needs metrics-server. A stabilization window prevents flapping.
10. **Why not set `replicas` when you use an HPA?** `kubectl apply` would reset the autoscaled count.
11. **Ingress vs Service?** A Service gives internal L4 load balancing. An Ingress gives L7 HTTP routing (host and path) from outside, and needs a controller. The Gateway API is the successor.
12. **What is CrashLoopBackOff?** The container keeps exiting, and the kubelet restarts it with growing delays (10s, 20s, 40s… up to 5 minutes). Check `kubectl logs --previous` and `describe pod`.
13. **Requests vs limits?** Requests are what the scheduler reserves and the basis for HPA. Going over the memory limit means OOMKilled; going over the CPU limit means throttling.
14. **Why `automountServiceAccountToken: false`?** If the app is compromised, there's no token to talk to the Kubernetes API with.
