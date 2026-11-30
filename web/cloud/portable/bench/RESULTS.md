# Capacity of one portable server: measured

Measured on November 15, 2026, with the bench and server in this directory. These are observations from the simulated workloads and machine configuration below, not extrapolated production capacity. The multi-process setup approximates owner sharding; bottleneck explanations are interpretations of the measurements.

## Setup

- **Machine:** one GCP `c2d-standard-16` spot VM: 16 vCPU (AMD), 64 GB.
- **Disks:** a 100 GB balanced persistent disk (the boot disk, ext4) and one 375 GB local NVMe SSD (ext4, `noatime`).
- **Runtime:** Bun 1.3.14. Before the run, `bench/selftest.ts` passed on the VM.
- **Simulated users:** each is a real device on the real protocol. It signs in, enables sync, opens its account socket, claims one notebook, and sends document batches and index operations. 30% of users have a second device that pulls on changes. One batch is in flight per notebook (`bench/load.ts`).
- **Profiles:**
  - `typical`: about 0.15 document batches per second per user on average, and about 1 per second while a user is editing. Arrivals are random (Poisson). Users move in and out of editing sessions (60 s mean) and edit 15% of the time.
  - `active`: everyone editing, about 1 batch per second each.
- **One step:** a fresh server and data directory, 15 s of warm-up, then three 20 s intervals.
- **Passing:** the worst interval's p99 acknowledgement latency is at most 250 ms, with no errors and no closed sockets. Each step was run once. For a K-process step, the p99 that decides is the largest of the K servers' worst-interval p99s, not a percentile pooled over the box, which is conservative.
- **One process:** one server, driven by `bench/run.ts`.
- **K processes:** K independent servers on the same disk at the same time, each with its own data directory and a K-th of the users. They share nothing: no common sign-in, router or port. That makes this an approximation of one box sharded by owner, not a measured web/cloud/design.
- **Where the load ran:** on the same VM as the servers. Each server's `run.ts` drives it with 1 to 6 load processes.

## How many users pass

Largest passing step, then the smallest failing step and its worst-interval p99:

| profile | disk | 1 process | 4 processes | 8 processes |
|---|---|---|---|---|
| typical | PD | **1,000** (1,200: 265 ms) | **2,000** (2,400: 1,096 ms) | not run |
| typical | NVMe | **2,400** (2,800: 382 ms) | **4,800** (6,400: 269 ms) | none of 6,400 / 8,000 / 9,600 passed (312 / 327 / 385 ms) |
| active | PD | **200** (250: 251 ms) | **352** (400: 379 ms) | not run |
| active | NVMe | **400** (500: 420 ms) | **1,200** (higher not run) | none of 1,600 / 2,000 / 2,400 passed (317 / 409 / 654 ms) |

These are single runs, and the worst interval decides each step: several failures are one bad 20 s interval, with a much lower median (table below). Treat each bracket's boundary as rough.

## Every step

Offered load is batches that came due: sent, or skipped because one was still unanswered. Achieved load is batches acknowledged. Server columns are the server processes' own figures, measured apart from the load generator. Box CPU and disk are the VM's own figures (`mpstat`, `iostat`) over the step's measured minute, aligned by time, so approximate.

| profile | disk | processes | users | offered/s | achieved/s | skipped | errors + closes | p99 worst (median interval), ms | pass | server CPU % (max, per process) | server RSS MB (max) | event-loop p99 ms (max) | disk util %, flushes/s | box CPU busy % |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| typical | NVMe | 1 | 2400 | 350 | 340 | 620 | 0 | 126 (109) | yes | 83 | 1876 | 36 | 36, 1032 | 12 |
| typical | NVMe | 1 | 2800 | 417 | 365 | 3194 | 0 | 382 (293) | no | 78 | 2177 | 142 | 38, 1106 | 11 |
| typical | NVMe | 1 | 3200 | 493 | 370 | 7383 | 0 | 546 (524) | no | 73 | 2410 | 225 | 38, 1122 | 11 |
| typical | NVMe | 4 | 4800 | 710 | 704 | 370 | 0 | 141 (33) | yes | 64 | 958 | 14 | 63, 1953 | 28 |
| typical | NVMe | 4 | 6400 | 1006 | 974 | 1848 | 0 | 269 (124) | no | 75 | 1247 | 52 | 78, 2487 | 35 |
| typical | NVMe | 8 | 6400 | 965 | 956 | 550 | 0 | 312 (30) | no | 53 | 685 | 21 | 74, 2300 | 46 |
| typical | NVMe | 8 | 8000 | 1225 | 1208 | 1069 | 0 | 327 (97) | no | 64 | 824 | 33 | 82, 2547 | 53 |
| typical | NVMe | 8 | 9600 | 1508 | 1466 | 2536 | 0 | 385 (140) | no | 69 | 971 | 75 | 87, 2706 | 59 |
| typical | PD | 1 | 800 | 118 | 118 | 61 | 0 | 30 (29) | yes | 42 | 710 | 6 | 34, 363 | 6 |
| typical | PD | 1 | 1000 | 130 | 128 | 65 | 0 | 32 (30) | yes | 44 | 839 | 9 | 38, 399 | 7 |
| typical | PD | 1 | 1200 | 179 | 175 | 221 | 0 | 265 (66) | no | 50 | 980 | 28 | 55, 558 | 9 |
| typical | PD | 1 | 1600 | | | | setup failed: a sign-in connection reset | | no | | | | | |
| typical | PD | 1 | 1600 (retry) | | | | setup failed again, the same way | | no | | | | | |
| typical | PD | 4 | 1600 | 257 | 255 | 128 | 0 | 26 (22) | yes | 32 | 554 | 6 | 55, 787 | 17 |
| typical | PD | 4 | 2000 | 294 | 291 | 166 | 0 | 29 (26) | yes | 35 | 480 | 7 | 61, 884 | 20 |
| typical | PD | 4 | 2400 | 368 | 355 | 766 | 0 | 1096 (296) | no | 38 | 554 | 62 | 71, 1045 | 24 |
| active | NVMe | 1 | 400 | 402 | 382 | 1199 | 0 | 171 (136) | yes | 70 | 684 | 56 | 39, 1158 | 9 |
| active | NVMe | 1 | 500 | 500 | 391 | 6574 | 0 | 420 (404) | no | 68 | 560 | 164 | 39, 1174 | 9 |
| active | NVMe | 1 | 600 | 602 | 395 | 12460 | 0 | 754 (668) | no | 66 | 634 | 305 | 39, 1192 | 9 |
| active | NVMe | 4 | 1200 | 1202 | 1147 | 3392 | 0 | 236 (158) | yes | 68 | 384 | 66 | 83, 2813 | 30 |
| active | NVMe | 8 | 1600 | 1600 | 1570 | 1810 | 0 | 317 (93) | no | 60 | 296 | 23 | 88, 2856 | 49 |
| active | NVMe | 8 | 2000 | 2001 | 1879 | 7307 | 0 | 409 (254) | no | 64 | 341 | 94 | 91, 2888 | 53 |
| active | NVMe | 8 | 2400 | 2419 | 2018 | 24150 | 0 | 654 (473) | no | 60 | 384 | 228 | 92, 3006 | 53 |
| active | PD | 1 | 200 | 200 | 196 | 240 | 0 | 93 (63) | yes | 46 | 311 | 24 | 55, 609 | 7 |
| active | PD | 1 | 250 | 252 | 229 | 1433 | 0 | 251 (237) | no | 45 | 334 | 94 | 66, 716 | 8 |
| active | PD | 1 | 300 | 305 | 235 | 4208 | 0 | 482 (481) | no | 42 | 371 | 211 | 67, 736 | 8 |
| active | PD | 4 | 300 | 303 | 301 | 134 | 0 | 25 (24) | yes | 29 | 188 | 6 | 59, 902 | 16 |
| active | PD | 4 | 352 | 352 | 348 | 219 | 0 | 34 (32) | yes | 31 | 194 | 7 | 65, 1037 | 18 |
| active | PD | 4 | 400 | 405 | 390 | 899 | 0 | 379 (258) | no | 32 | 201 | 75 | 76, 1041 | 22 |

The 8-process NVMe steps did no better than 4 processes. 8 servers plus 16 load processes shared 16 vCPUs, and the disk was 74-92% busy.

## Likely bottlenecks

- One process, PD: the server process stays under 50% CPU while achieved load levels off at about 230 batches/s (everyone editing), with event-loop p99 delay at 94-211 ms. This is consistent with acknowledgements waiting on synchronous `fsync` to the persistent disk. This run does not isolate its cause.
- One process, NVMe: the throughput plateau and rising event-loop delay are consistent with a limit in the single JavaScript thread. This run does not isolate its cause. The server ran at 66-83% CPU, achieved load levelled off at about 365-395 batches/s, event-loop p99 delay reached 142-305 ms, and the disk was 36-39% busy.
- Several processes: high disk utilization and flush rates suggest disk pressure; the colocated load processes also compete for CPU. These measurements do not isolate the limiting resource. On PD, the failing steps showed 71-76% disk utilization at about 1,040 flushes/s; on NVMe, 74-92% at about 2,300-3,000 flushes/s.

## Commits per batch

Every completed measured step measured 3.0 writing commits per document batch: the account's hold, the document's patches, and the account's bookkeeping.

The writing-commit counter reads `total_changes()` when each transaction begins and again after it commits. That is two extra synchronous SQLite queries per transaction. It runs only when the bench server asks for metrics, so the figures above include its cost. Its cost hasn't been measured separately.

## The load generator

- **Per load process:** per-load-process peak interval CPU 9.4-17.5% (of one core), peak RSS 59-91 MB.
- **Per `run.ts` parent:** at most 0.4% of one core. Its peak RSS was 53-56 MB, counted over its whole life, setup and the final merge included. Its per-interval samples line up with the load processes' intervals only by time. None were missing (288 of 288).
- **At 8 processes:** 16 load processes and 8 parents ran beside the servers on the same 16 vCPUs.

## Setup failure at 1,600 users on PD (one process)

Both tries failed the same way. While 6 load processes signed in 64 users at a time each, one sign-in request got a connection reset from the server, and the step failed as it should.

The server's `Bun.serve` sets no `idleTimeout`, so Bun's default of 10 s applies. A sign-in waiting longer than that on the persistent disk would explain the reset. This is a hypothesis, not yet checked.

## Restore (the local half)

`bench/restore-time.ts` copies a data directory to a new target and fsyncs every file and directory. It then opens every database read-write and runs `PRAGMA quick_check`. Finally it fsyncs what the checks left, and the directories, again. Fetching from S3 comes before all this and is not included.

| disk | data | files | databases | copy + fsync | checks + fsync again | total | check failures |
|---|---|---|---|---|---|---|---|
| PD | 1.78 GB (the 1,600-user step's directory, set up partly before that step failed) | 9,160 | 3,053 | 14.1 s | 9.0 s | 23.1 s | 0 |
| NVMe | 3.43 GB (the 3,200-user step's directory) | 19,210 | 6,403 | 12.3 s | 10.4 s | 22.7 s | 0 |
