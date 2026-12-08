NPM ?= npm
DOTNET ?= $(if $(wildcard $(HOME)/.dotnet/dotnet),$(HOME)/.dotnet/dotnet,dotnet)
SI_REPO ?= $(HOME)/.cache/siqraft/SI-r2
ARTIFACTS_DIR ?= $(HOME)/personal/siqraft/Artifacts/T02
PLAY_ARTIFACTS_DIR ?= $(HOME)/personal/siqraft/Artifacts/T02b

.PHONY: install check lint typecheck depcruise test fmt fmt-check oracle oracle-smoke oracle-play-smoke oracle-artifacts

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
	$(NPM) run test

fmt:
	$(NPM) run fmt

fmt-check:
	$(NPM) run fmt:check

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
	bash scripts/fixtures.sh external

fixtures-built:
	bash scripts/fixtures.sh build-xml

fixtures-check: oracle
	DOTNET="$(DOTNET)" SI_REPO="$(SI_REPO)" ARTIFACTS_DIR="$(T03_ARTIFACTS_DIR)" bash scripts/fixtures.sh check

.PHONY: fixtures-external fixtures-built fixtures-check
