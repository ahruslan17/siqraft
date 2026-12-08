NPM ?= npm
DOTNET ?= $(if $(wildcard $(HOME)/.dotnet/dotnet),$(HOME)/.dotnet/dotnet,dotnet)
SI_REPO ?= $(HOME)/.cache/siqraft/SI-r2
# Pinned SIPackages source (docs/format/container.md §10 item 11), single
# source for Makefile targets, CI cache keys and scripts/fixtures.sh.
SI_SHA ?= 5bf9de66301c08d9a8bb35726d741bf15f2b4cbc
ARTIFACTS_DIR ?= $(HOME)/personal/siqraft/Artifacts/T02
PLAY_ARTIFACTS_DIR ?= $(HOME)/personal/siqraft/Artifacts/T02b

.PHONY: install check lint typecheck depcruise test fmt fmt-check oracle oracle-smoke oracle-play-smoke oracle-artifacts dist-linux

install:
	$(NPM) ci

check: lint typecheck depcruise test

lint:
	$(NPM) run lint

typecheck:
	$(NPM) run typecheck

depcruise:
	$(NPM) run depcruise

test:
	SIQRAFT_ORACLE=0 $(NPM) run test

fmt:
	$(NPM) run fmt

fmt-check:
	$(NPM) run fmt:check

dist-linux:
	$(NPM) run dist:linux

oracle:
	$(DOTNET) build -c Release tools/oracle -p:SiRepoPath=$(SI_REPO)

oracle-smoke: oracle
	DOTNET="$(DOTNET)" SI_REPO="$(SI_REPO)" bash tools/oracle/smoke.sh

oracle-play-smoke: oracle
	DOTNET="$(DOTNET)" SI_REPO="$(SI_REPO)" ARTIFACTS_DIR="$(PLAY_ARTIFACTS_DIR)" bash tools/oracle/play-smoke.sh

oracle-artifacts: oracle
	DOTNET="$(DOTNET)" SI_REPO="$(SI_REPO)" ARTIFACTS_DIR="$(ARTIFACTS_DIR)" bash tools/oracle/artifacts.sh

T03_ARTIFACTS_DIR ?= $(HOME)/personal/siqraft/Artifacts/T03

fixtures-external:
	SI_SHA="$(SI_SHA)" bash scripts/fixtures.sh external

fixtures-built:
	bash scripts/fixtures.sh build-xml

fixtures-check: oracle
	DOTNET="$(DOTNET)" SI_REPO="$(SI_REPO)" SI_SHA="$(SI_SHA)" ARTIFACTS_DIR="$(T03_ARTIFACTS_DIR)" bash scripts/fixtures.sh check

oracle-test: fixtures-external fixtures-built oracle
	SIQRAFT_ORACLE=1 $(NPM) run test -- oracle.test.ts

.PHONY: fixtures-external fixtures-built fixtures-check oracle-test
