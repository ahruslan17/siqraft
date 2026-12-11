NPM ?= npm
DOTNET ?= $(if $(wildcard $(HOME)/.dotnet/dotnet),$(HOME)/.dotnet/dotnet,dotnet)
SI_REPO ?= $(HOME)/.cache/siqraft/SI-r2
# Pinned SIPackages source (docs/format/container.md §10 item 11), single
# source for Makefile targets, CI cache keys and scripts/fixtures.sh.
SI_SHA ?= 5bf9de66301c08d9a8bb35726d741bf15f2b4cbc
ARTIFACTS_DIR ?= $(HOME)/personal/siqraft/Artifacts/T02
PLAY_ARTIFACTS_DIR ?= $(HOME)/personal/siqraft/Artifacts/T02b

NODE ?= node
ELECTRON_VERSION ?= $(shell $(NODE) -p "require('./package.json').devDependencies.electron")
ORACLE_DLL ?= tools/oracle/bin/Release/net10.0/oracle.dll
L05_ARTIFACTS_DIR ?= $(HOME)/personal/siqraft/Artifacts/L05
L05_PACKAGE ?= $(L05_ARTIFACTS_DIR)/siqraft-smoke.siq
L05_REPORT ?= $(L05_ARTIFACTS_DIR)/report.md
P04_ARTIFACTS_DIR ?= $(HOME)/personal/siqraft/Artifacts/P04
DESKTOP_INTEGRATION_ARTIFACTS_DIR ?= dist/desktop-integration

.PHONY: install check lint typecheck depcruise test fmt fmt-check licenses oracle oracle-smoke oracle-play-smoke oracle-artifacts smoke-mcp dist-linux e2e-desktop e2e-web dist-smoke desktop-integration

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

# P05/INV-R3: production dependency licenses for the desktop package and the
# static web build. Fails on unknown or copyleft licenses.
licenses:
	$(NODE) scripts/licenses.mjs

dist-linux:
	$(NPM) run dist:linux

# A09/D10: all web e2e specs. README/itch screenshot capture lives in the
# separate `screenshots` Playwright project and is not part of this run.
e2e-web:
	$(NPM) run build -w @siqraft/cli
	$(NPM) run build -w @siqraft/web
	cd apps/web && ../../node_modules/.bin/playwright test --project=e2e

# P03: packaged Electron e2e. P04 adds dist-smoke as a separate target.
e2e-desktop:
	$(NPM) run build -w @siqraft/desktop
	# The staged app runs the live MCP server from packages/cli; a clean
	# checkout has no dist for it yet (`pack.mjs` requires it).
	$(NPM) run build -w @siqraft/cli
	$(NPM) run icons -w @siqraft/desktop
	# H06: the packaged spec runs the bundled ACP agent, so the pinned binary
	# must be staged (`extraResources`) before electron-builder runs.
	$(NPM) run fetch:opencode -w @siqraft/desktop
	$(NPM) run pack:app -w @siqraft/desktop
	$(NODE) apps/desktop/e2e/guide-smoke.mjs
	cd apps/desktop && ../../node_modules/.bin/electron-builder --dir --linux \
		--config electron-builder.yml --config.electronVersion=$(ELECTRON_VERSION)
	DOTNET="$(DOTNET)" SIQRAFT_ORACLE_DLL="$(CURDIR)/$(ORACLE_DLL)" \
		xvfb-run -a ./node_modules/.bin/playwright test --config apps/desktop/playwright.config.ts

# X13: checks the .desktop entry, WM_CLASS and _NET_WM_ICON inside the already
# built packages. It never builds: `npm run dist:linux` must run first.
desktop-integration:
	ARTIFACTS_DIR="$(DESKTOP_INTEGRATION_ARTIFACTS_DIR)" $(NODE) scripts/desktop-integration.mjs

# P04: install the freshly built packages in clean Ubuntu containers and run
# the packaged app with `--smoke` under Xvfb (`.deb` and AppImage).
dist-smoke: dist-linux
	ARTIFACTS_DIR="$(P04_ARTIFACTS_DIR)" bash scripts/dist-smoke.sh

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
	DOTNET="$(DOTNET)" SI_REPO="$(SI_REPO)" bash tools/oracle/test.sh
	SIQRAFT_ORACLE=1 $(NPM) run test -- oracle.test.ts

.PHONY: fixtures-external fixtures-built fixtures-check oracle-test

# L05: build a package through the MCP server exactly like a headless agent,
# then verify it with the C# oracle and leave the file for manual SIGame checks.
smoke-mcp: typecheck oracle
	mkdir -p "$(L05_ARTIFACTS_DIR)"
	$(NODE) scripts/smoke-mcp.mjs --output "$(L05_PACKAGE)" --report "$(L05_REPORT)"
	$(DOTNET) $(ORACLE_DLL) check "$(L05_PACKAGE)" > "$(L05_ARTIFACTS_DIR)/oracle-check.json"
	$(DOTNET) $(ORACLE_DLL) play "$(L05_PACKAGE)" > "$(L05_ARTIFACTS_DIR)/oracle-play.json"
	@printf '\n`oracle check`: ok\n\n```json\n' >> "$(L05_REPORT)"
	@cat "$(L05_ARTIFACTS_DIR)/oracle-check.json" >> "$(L05_REPORT)"
	@printf '```\n\n`oracle play`: ok\n\n```json\n' >> "$(L05_REPORT)"
	@cat "$(L05_ARTIFACTS_DIR)/oracle-play.json" >> "$(L05_REPORT)"
	@printf '```\n' >> "$(L05_REPORT)"
	@echo "smoke-mcp: OK ($(L05_ARTIFACTS_DIR))"
