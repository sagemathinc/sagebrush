# Build and test Sagebrush on a fresh machine. Nothing to install first but git, make and a C compiler (Rust's
# linker needs one anyway): every other toolchain is installed, pinned, as you, under ~/.cache/sagebrush/tools
# ($SAGEBRUSH_TOOLS). CI runs this same `make test`.
#
#   make              build the CLI and its launcher, build/bin/sagebrush (native engine; WebAssembly where none)
#   make all          build everything (scripts/build-all.sh: the app, the Python wheel, the notebook page) and the launcher
#   make test         the fast tier: every Linux CI job but ci/test-tiers.json's full_only, in parallel lanes
#   make test-full    every Linux CI job, as ci-local --long plans them (the long tier's own jobs and matrix values)
#   make test ARGS="--only checks,engine-rust"    any of scripts/test.mjs's arguments
#   make bootstrap    the toolchains only (again: only what's missing)
#   make help         this list
# make test exits 0 when every job passed, else 2 (make's own status); the last lines and the report say why.
SHELL := /bin/bash
ENV = . "$$(scripts/bootstrap.sh --env)"
.DEFAULT_GOAL := build

.PHONY: build all bootstrap bootstrap-build test test-full help
build: bootstrap-build
	@$(ENV) && scripts/build.sh

all: bootstrap
	@$(ENV) && scripts/build-all.sh && scripts/build.sh

bootstrap:
	@scripts/bootstrap.sh

bootstrap-build:
	@scripts/bootstrap.sh --build

test: bootstrap
	@$(ENV) && node scripts/test.mjs --tier fast $(ARGS)

test-full: bootstrap
	@$(ENV) && node scripts/test.mjs --tier full $(ARGS)

help:
	@sed -n '/^#   make/s/^#   //p' Makefile
