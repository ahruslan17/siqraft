NPM ?= npm

.PHONY: install check lint typecheck depcruise test fmt fmt-check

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
