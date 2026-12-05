# Phase 8 & 9: GitOps with ArgoCD, and observability with Prometheus + Grafana + Loki (short notes for interviews)

---

# PHASE 8: GitOps (ArgoCD)

**Files:**
- [gitops/gitea.yaml](../../gitops/gitea.yaml) and [gitops/setup-gitea.sh](../../gitops/setup-gitea.sh): an in-cluster Git server.
- [gitops/project.yaml](../../gitops/project.yaml): the AppProject.
- [gitops/application-local.yaml](../../gitops/application-local.yaml): the Application (Gitea). [gitops/application-github.yaml](../../gitops/application-github.yaml) is the same with GitHub as the source.
- The `deploy` job in [.github/workflows/ci.yml](../../.github/workflows/ci.yml).
- The deploy repo: `../proprep-deploy` (k8s/ + push.sh).

**Verified:**
- ArgoCD adopted the already-running app in about 10s, with no restarts.
- `kubectl scale` by hand was reverted by self-heal within seconds.
- With the webhook, a new file was created in about 5s and a deleted file was pruned in about 14s.
- `git revert` rolled the cluster back.
- Phase 9 shipped API v1.1.0 → v1.1.1 → v1.1.2 by git commits only.

## 1. What GitOps is

**Git is the single source of truth for what runs in the cluster.** To change production you make a commit. You never run `kubectl apply` by hand.

An agent inside the cluster (ArgoCD) keeps comparing two things:
- the **desired state**: the YAML in git;
- the **live state**: what is actually running.

When they differ, it makes the cluster match git.

**Why:**
- **Audit trail:** every change has an author, a message, a review and a timestamp, so you can answer "who changed what, when".
- **Rollback is `git revert`.**
- **Disaster recovery:** point ArgoCD at the repo and an empty cluster rebuilds itself.
- **Nobody needs cluster credentials** to deploy.

## 2. Pull model vs push model

| | Push (CI runs `kubectl apply`) | Pull (GitOps) |
|---|---|---|
| Who touches the cluster | CI, from outside | ArgoCD, from inside |
| Cluster credentials | stored in CI secrets (a big target) | never leave the cluster |
| Drift (someone runs kubectl by hand) | goes unnoticed | detected, and reverted by selfHeal |
| Cluster behind a firewall or NAT (like this laptop) | CI can't reach it | works, because ArgoCD only makes outgoing calls |

**Our CI never talks to the cluster.** The `deploy` job only edits the image tags in `k8s/*.yaml` (`sha-<commit>`) and commits. ArgoCD sees the commit and rolls the change out.

## 3. The ArgoCD objects

- **AppProject `proprep`:** a guard-rail. It defines which repos may be used (`sourceRepos`), which namespace may be deployed to (only `proprep`), and which cluster-wide kinds are allowed (only `Namespace`). If someone added a ClusterRole to the repo, it would be **refused**.
- **Application `proprep`:** maps the repo, the branch (`main`) and the path (`k8s/`) to the cluster and namespace. It excludes `create-secrets.sh` and `examples/`.
- **Repository credential:** a Secret labelled `argocd.argoproj.io/secret-type=repository`, holding a **read-only** Gitea token. ArgoCD can read the repo but never write to it.

## 4. Sync policy

```yaml
syncPolicy:
  automated: { prune: true, selfHeal: true }
  syncOptions: [PruneLast=true]
  retry: { limit: 5, backoff: ... }
```

- **automated:** a new commit is applied automatically. Without it, someone has to click "Sync".
- **prune:** a file deleted from git means the object is deleted from the cluster. Without prune, deleted things linger forever.
- **selfHeal:** a manual change in the cluster is reverted to match git.
- **PruneLast:** deletions happen after the new objects are healthy.
- **retry:** absorbs temporary failures, such as a webhook arriving before the image is loaded.

## 5. Sync waves and protecting data

- **`argocd.argoproj.io/sync-wave`** sets the order objects are applied in:
  - `-1`: the namespace;
  - `0`: config, Mongo, Redis and storage;
  - `1`: api, worker and web;
  - `2`: HPA and Ingress.

  Each wave must be healthy before the next one starts.
- **PVCs carry `Prune=false,Delete=false`.** Even if a PVC file is deleted from git, or the whole Application is deleted, **the database volume stays**. An accidental `git rm` must never delete user data.

## 6. Webhooks (and two lessons)

- **Polling vs webhook:** by default ArgoCD polls git every 3 minutes. With a webhook, Gitea notifies ArgoCD on every push, and the sync starts within seconds.
- The webhook is **authenticated with a shared secret** (`webhook.gogs.secret` in `argocd-secret`), so random callers can't trigger refreshes.
- **Lesson 1: SSRF protection.** Gitea refuses to send webhooks to private IPs by default, so the delivery failed. The fix was to allow exactly the ArgoCD host **and** the Service CIDR (`10.96.0.0/12`) in `[security].ALLOWED_HOST_LIST`.
- **Lesson 2: the URLs must match.** Webhooks were delivered and "accepted", yet nothing synced. ArgoCD only refreshes Applications whose `repoURL` **matches the URL in the payload**, and Gitea's ROOT_URL said `localhost`. Setting ROOT_URL to the in-cluster URL fixed it.

  Lesson: check the **effect** ("did the app refresh?"), not just the HTTP 200.

## 7. Secrets in GitOps

Secrets are **not** in git, not even base64-encoded (base64 is encoding, not encryption). `create-secrets.sh` creates them from `server/.env` directly in the cluster. The repo holds only `examples/secret.example.yaml`.

**At scale** you would use **Sealed Secrets** (encrypted in git, decrypted only by the cluster) or **External Secrets** (fetched from Vault or a cloud secret store). Both keep "git is the truth" without leaking values.

## 8. Rollback

- **GitOps way:** `git revert <commit>` → push → ArgoCD syncs. The rollback is itself reviewed and recorded.
- **Not** `kubectl rollout undo`: selfHeal would put the "bad" version straight back, because git still says so. With GitOps, **git wins**.

## 9. Images from CI (when the project moves to GitHub)

- CI pushes `ghcr.io/<owner>/proprep-api:sha-abc1234`. That's an **immutable** tag: you always know exactly which commit is running.
- ghcr packages are private by default. Either make them public, or give the cluster an `imagePullSecret` (a `docker-registry` Secret with a `read:packages` token).
- Locally we skip the registry: `minikube image load` + `imagePullPolicy: IfNotPresent`.

## Rapid-fire Q&A (GitOps)

- **"ArgoCD vs Flux?"**
  - Both are CNCF GitOps controllers.
  - ArgoCD has a strong UI, Applications and Projects, and multi-cluster from one place.
  - Flux is lighter and CLI- and CRD-first.
- **"What if the cluster is deleted?"** Install ArgoCD, apply the Application, recreate the secrets, and everything else comes back from git (PVC data excepted: back those up separately).
- **"What's drift?"** The live state differs from git (a manual edit). ArgoCD shows it as OutOfSync, and selfHeal fixes it.
- **"Why a separate deploy repo?"** App code and deploy config change at different rates. CI commits to the deploy repo without triggering app CI in a loop, and access can be controlled separately.

---

# PHASE 9: Observability (Prometheus + Grafana + Loki)

**Files:**
- **App:**
  - [server/services/metrics.js](../../server/services/metrics.js)
  - [server/middlewares/metrics.js](../../server/middlewares/metrics.js)
  - [server/tests/integration/metrics.test.js](../../server/tests/integration/metrics.test.js)
- **Cluster:** [monitoring/](../../monitoring/)
  - 10 Prometheus
  - 20 Loki
  - 21 Alloy
  - 30 Grafana
  - 31 the generated dashboard (generator: `monitoring/dashboards/generate.py`)

**Verified:**
- 124 tests pass, coverage is above the thresholds, and lint is clean.
- Prometheus scrapes both API pods, discovered through the Kubernetes API.
- All 5 alert rules evaluate with health `ok`.
- Route labels are patterns (`/api/v1/sessions/:id`), never raw ids.
- The list cache showed 29 hits and 1 miss.
- Rate-limit rejections are counted.
- Loki receives the logs of every proprep container.
- One request can be found by its `X-Request-Id`.
- Grafana: both datasources are healthy, the 25-panel dashboard is provisioned, and anonymous access gets a 401.
- The whole stack uses about 550 MiB of RAM.

## 1. The three pillars (we did two)

| Pillar | Question it answers | Tool here |
|---|---|---|
| **Metrics** | "Is something wrong? How much, since when?" (numbers over time, cheap) | Prometheus |
| **Logs** | "What exactly happened in this request?" (events, detailed) | Loki |
| **Traces** | "Where did the time go across services?" | not covered (OpenTelemetry + Tempo would be next) |

**Monitoring vs observability:** monitoring checks what you already know can break (dashboards, alerts). Observability lets you investigate **unknown** problems from the data you collect.

**Workflow:** an alert or a metric spike tells you **that** something is wrong. Grafana gives you the time range and the pod. The logs for that pod and time tell you **why**.

## 2. Instrumenting the app (prom-client)

The app exposes `GET /metrics` in the Prometheus text format:

```
http_request_duration_seconds_bucket{method="GET",route="/api/v1/sessions/:id",status_code="404",le="0.05"} 11
```

| Type | Behaviour | Ours |
|---|---|---|
| **Counter** | only goes up; graph it with `rate()` | `cache_requests_total`, `requests_rejected_total` |
| **Gauge** | goes up and down | `ai_queue_jobs`, `ai_circuit_breaker_state`, heap |
| **Histogram** | counts values into buckets → percentiles | `http_request_duration_seconds`, `ai_job_duration_seconds` |

- **Default metrics** (`collectDefaultMetrics`): CPU, heap, **event-loop lag** (the Node-specific one: high lag means something is blocking the single JS thread), GC.
- **Gauges computed at scrape time** (`collect()`): the queue depth is read from Redis only when Prometheus asks, so there are no timers.
- **`/metrics` is internal only.** The Ingress and nginx don't route it (it returns the SPA's index.html from outside). Prometheus scrapes the pod IP directly.

## 3. RED and USE

- **RED, for services:** **R**ate, **E**rrors, **D**uration. All three come from ONE histogram:
  - `_count` → requests per second;
  - `status_code=~"5.."` → error rate;
  - the buckets → p95 latency.
- **USE, for resources:** **U**tilization, **S**aturation, **E**rrors. In our case: CPU and heap per pod, queue depth (saturation) and event-loop lag.

## 4. Cardinality: the #1 Prometheus mistake

Every distinct combination of label values is a **separate time series** in memory.
- `route="/api/v1/sessions/:id"` is **one** series.
- `url="/api/v1/sessions/6643..."` is **one series per session**. That's unbounded, and Prometheus eventually runs out of memory.

**Rules we followed:**
- Labels come only from small, fixed sets (method, route pattern, status, mode, outcome).
- User ids, emails and request ids **never** become labels. They belong in logs.
- URLs that matched no route are labelled `unmatched` (a scanner probing 10,000 URLs = 1 series).

**Two bugs the tests caught** (the label must be the route pattern):
1. **The label came out as `/:id`.** When the response finishes, Express has already reset `req.baseUrl` to `""`. Fix: capture the pattern at the moment Express **matches** the route.
2. **401s on real endpoints were labelled `unmatched`.** `router.use(protect)` rejects the request before any route matches. Fix: fall back to the deepest router mount it reached, `/api/v1/sessions/*`. Mount paths are fixed strings in our code, so cardinality stays bounded.

## 5. Prometheus: pull + service discovery

- **Pull:** Prometheus scrapes every target every 15s.
  - The app doesn't know Prometheus exists.
  - A dead pod is detected because the scrape fails (`up == 0`). With push, silence would look the same as "no traffic".
  - Prometheus controls the load.
- **`kubernetes_sd_configs` (role: pod):** pods come and go (rollouts, HPA 2 to 6), so Prometheus asks the **Kubernetes API** for the current pod list.
- **RBAC, least privilege:** a namespaced **Role** gives get/list/watch on pods in `proprep` only, bound to Prometheus's ServiceAccount, which lives in another namespace. It is not a ClusterRole.
  - Prometheus is the only monitoring pod that keeps its ServiceAccount token.
  - Loki, Alloy and Grafana run with `automountServiceAccountToken: false`.
- **Opt-in by annotation:** `prometheus.io/scrape: "true"`, plus the port and path, on the API pod template.
  - This is a **convention** that our relabel rules implement; Kubernetes itself doesn't act on it.
  - The worker and web pods don't opt in.
- **Relabeling** runs before each scrape:
  - keep only opted-in, Running pods;
  - build `__address__` from the pod IP and port;
  - copy `namespace`, `pod` and `app` into normal labels (`__meta_*` labels are dropped).
- **Retention:** 7 days **or** 1.5 GB, whichever comes first, on a 2 Gi PVC, so a full disk can't crash Prometheus.

## 6. Alert rules (without Alertmanager)

| Alert | Condition | `for` |
|---|---|---|
| ApiTargetDown | `up == 0` | 1m |
| ApiHighErrorRate | 5xx share > 5% | 5m |
| ApiSlowRequests | p95 of non-AI routes > 1s | 10m |
| AiCircuitBreakerOpen | breaker = open | 1m |
| AiQueueBacklog | > 20 jobs waiting | 5m |

- **`for:`** means the condition must hold that long first. It filters out blips, so an alert means a real problem.
- **Alert on symptoms users feel** (errors, latency), not on causes like "CPU 80%": a busy CPU is fine if users are happy.
- **AI routes are excluded from the latency alert.** They take seconds by design and would make the alert useless.
- **`max(ai_queue_jobs)`, not `sum`:** every API pod reports the same shared queue.
- **No Alertmanager:** rules are evaluated and visible on Prometheus's `/alerts` page and in Grafana, but nobody gets paged. Alertmanager would add routing, grouping, silencing and Slack or email delivery.

## 7. Loki: logs with labels

- **Indexes only labels, not the text.** Labels narrow the logs down to a few streams, then the text is searched by brute force. That's much cheaper than Elasticsearch, which indexes every word.
- **Same label model as Prometheus**, so `{namespace="proprep", pod="api-..."}` means the same thing in both. That makes it easy to jump from a metric spike to the logs.
- **Labels:** `namespace`, `pod`, `container`, `level` and `stream`. All low cardinality.
- **Structured metadata (Loki 3) for the request id.** It's stored next to the line and filterable, but **not indexed**, so it doesn't create a new stream per request:
  ```logql
  {container="api"} | req_id="4c87889755d2804c01768696b63800a9"
  ```
  The id is the one in the `X-Request-Id` response header. A user reports an error, you take the id, and you see every log line of that request.
- **LogQL metric queries:** `sum by (level) (count_over_time({container="api"}[5m]))` turns logs into a graph.
- **Single binary + filesystem + 7-day retention** (the compactor deletes old chunks). At scale the same binary is split into read, write and backend roles, with S3-compatible storage.

## 8. Alloy: shipping the logs

- **The app just writes JSON to stdout.** containerd saves each container's stdout to `/var/log/pods/<ns>_<pod>_<uid>/<container>/0.log` on the **node**. `kubectl logs` reads the same files.
- **DaemonSet:** one Alloy pod per node, because the logs are files on each node's disk.
- **The pipeline:**
  1. find the files;
  2. derive namespace, pod and container from the path;
  3. tail them;
  4. unwrap the CRI format;
  5. parse the JSON level and req_id;
  6. map pino's numeric levels (30 → info);
  7. push to Loki.
- **No Kubernetes API access needed:** the metadata comes from the file path, so Alloy has no token at all.
- **Positions are saved on a hostPath,** so a restart resumes instead of re-shipping old logs.
- **Promtail reached end-of-life in 2026,** and Alloy replaced it. It's one agent that can also collect metrics and traces.

## 9. Grafana: everything as code

- **Provisioning:** datasources and the dashboard are files in ConfigMaps, loaded at startup.
  - Grafana is **stateless** (emptyDir, no PVC): delete the pod and an identical one comes back.
  - `allowUiUpdates: false`: changes go through git, not clicks.
- **Fixed datasource uids** (`prometheus`, `loki`) so the dashboard JSON can refer to them.
- **`access: proxy`:** the Grafana **server** queries Prometheus and Loki. The browser never reaches them.
- **Only Grafana gets an Ingress** (`grafana.localhost`), because it's the only one with a login. Prometheus and Loki have no authentication, so they stay internal.
- **Admin password:** random, created by `monitoring/create-secrets.sh`, never printed, and never in git.
- **The dashboard:**
  - the RED overview;
  - latency percentiles and top routes;
  - the AI pipeline: duration by mode, outcomes, queue depth;
  - cache hit ratio and rejections;
  - Node runtime: event-loop lag, heap, CPU per pod;
  - log volume by level, and a filterable logs panel.

## Problems we hit (good interview stories)

1. **The route label was `/:id`:** `req.baseUrl` is reset by the time `finish` fires. Fixed by capturing the pattern at route-match time; a test caught it.
2. **401s were labelled `unmatched`:** router-level auth rejects requests before any route matches. Fixed with the mount-path fallback, `/api/v1/sessions/*`.
3. **Every scrape wrote a log line:** 2 pods × every 15s of noise in Loki. Added `/metrics` to the logger's silent paths, like the probes (v1.1.1).
4. **Alloy crash-looped with `mkdir: permission denied` while running as root:**
   - It had to run as root, because `/var/log/pods` is `root 0750`.
   - With **all capabilities dropped**, root loses its permission override (`CAP_DAC_OVERRIDE`), so it couldn't enter the image's `/var/lib/alloy` (owned by uid 473).
   - Fixed by moving the state directory to `/alloy-state`. Root without capabilities is much weaker than real root, which is the point.
5. **The bogus label `level="<no value>"`:** non-JSON lines (nginx, rustfs) have no level, and Go templates print `<no value>`. Fixed with a `{{ with .Value }}` guard, so those lines get no level label.
6. **The rate limiter blocked my test registrations:** the failed-login test used up the shared auth budget, and register shares it. It was working as designed; I cleared only the test's Redis key.

## Everyday commands

```bash
# Grafana (needs the ingress port-forward on 8081)
#   http://grafana.localhost:8081   user: admin
kubectl -n monitoring get secret grafana-admin -o jsonpath='{.data.admin-password}' | base64 -d; echo

# Prometheus UI (targets, alerts, ad-hoc PromQL): internal only, so port-forward
kubectl -n monitoring port-forward svc/prometheus 9090    # http://localhost:9090/targets
# Alloy pipeline graph
kubectl -n monitoring port-forward ds/alloy 12345          # http://localhost:12345

# after editing the dashboard
python monitoring/dashboards/generate.py && kubectl apply -f monitoring/31-grafana-dashboard.yaml
kubectl -n monitoring rollout restart deploy/grafana
# after editing prometheus.yml or the alerts (lifecycle API)
kubectl apply -f monitoring/10-prometheus.yaml   # wait ~1 min for the ConfigMap to update, then:
kubectl -n monitoring exec deploy/prometheus -- wget -qO- --post-data='' http://localhost:9090/-/reload
```

## Useful queries

```promql
sum(rate(http_request_duration_seconds_count{job="proprep-api"}[5m]))                       # RPS
histogram_quantile(0.95, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))     # p95
sum(rate(cache_requests_total{result="hit"}[5m])) / sum(rate(cache_requests_total[5m]))    # hit ratio
```
```logql
{namespace="proprep", container="api", level="error"}                  # all API errors
{container="api"} | req_id="<X-Request-Id>"                            # one request
{container="api"} | json | res_statusCode >= 500                       # parse JSON at query time
```

## Rapid-fire Q&A (observability)

- **"Why are percentiles from histograms estimates?"** Prometheus only knows how many values fell into each bucket, and interpolates inside the bucket. Choose bucket edges around the values you care about (we go from 5ms for CRUD up to 120s for AI).
- **"Why `rate()` on a counter?"** The raw counter only grows, and resets on a pod restart. `rate()` gives per-second speed and handles resets.
- **"Why not average latency?"** An average hides the tail. A 50ms average can contain 5% of requests at 3s. Users feel p95 and p99.
- **"Pull vs push for metrics?"** Pull is the Prometheus default. Push (Pushgateway) is only for short-lived batch jobs that end before a scrape.
- **"Logs vs metrics: what goes where?"** Anything with unbounded values (ids, messages, stack traces) goes in logs. Things you count or measure over time go in metrics.
- **"How would you scale this?"**
  - Prometheus: long-term storage with Thanos or Mimir, plus federation.
  - Loki: microservices mode with S3 storage.
  - Grafana: HA with a shared database.
  - Add Alertmanager plus kube-state-metrics and node-exporter for cluster-level metrics.
- **"Why a separate namespace for monitoring?"** Separate permissions and lifecycle. It can be reinstalled without touching the app, and its RBAC can only read the app.
