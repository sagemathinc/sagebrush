# Build and test Sagebrush on a fresh machine: `make test`. Nothing to install first but git, make and a C compiler
# (Rust's linker needs one anyway); `make bootstrap` installs every other toolchain, pinned, as you, under
# ~/.cache/sagebrush/tools ($SAGEBRUSH_TOOLS). CI runs this same `make test`.
#
#   make bootstrap    the toolchains only (again: only what's missing)
#   make test         the fast tier: every Linux CI job but ci/test-tiers.json's full_only, in parallel lanes
#   make test-full    every Linux CI job, as ci-local --long plans them (the long tier's own jobs and matrix values)
#   make test ARGS="--only checks,engine-rust"    any of scripts/test.mjs's arguments
# make exits 0 when every job passed, else 2 (make's own status); the last lines and the report say why.
SHELL := /bin/bash
ENV = . "$$(scripts/bootstrap.sh --env)"

.PHONY: bootstrap test test-full
bootstrap:
	@scripts/bootstrap.sh

test: bootstrap
	@$(ENV) && node scripts/test.mjs --tier fast $(ARGS)

test-full: bootstrap
	@$(ENV) && node scripts/test.mjs --tier full $(ARGS)
