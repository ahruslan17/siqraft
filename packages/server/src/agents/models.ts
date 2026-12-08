import type * as acp from '@agentclientprotocol/sdk';

/** One model shown in the chat header (H03/H04). */
export interface ModelEntry {
  readonly id: string;
  readonly name: string;
}

/** Models grouped by provider id. */
export interface ModelGroup {
  readonly id: string;
  readonly name: string;
  readonly models: readonly ModelEntry[];
}

export interface ModelSelection {
  readonly groups: readonly ModelGroup[];
  readonly selected?: string;
}

const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  'opencode-go': 'OpenCode Go',
  opencode: 'OpenCode',
  siqraft: 'Свой API',
};

function providerName(id: string): string {
  return PROVIDER_NAMES[id] ?? id;
}

function providerOf(value: string): string {
  const slash = value.indexOf('/');
  return slash === -1 ? 'other' : value.slice(0, slash);
}

function isGroup(
  item: acp.SessionConfigSelectOption | acp.SessionConfigSelectGroup,
): item is acp.SessionConfigSelectGroup {
  return 'group' in item && Array.isArray(item.options);
}

/**
 * Turns the ACP `model` config option into provider groups. OpenCode already
 * groups hosted models; a flat list is grouped by the `provider/` prefix.
 */
export function modelSelection(
  configOptions: readonly acp.SessionConfigOption[] | null | undefined,
): ModelSelection {
  const option = configOptions?.find(
    (candidate) => candidate.category === 'model' || candidate.id === 'model',
  );
  if (option === undefined || option.type !== 'select') {
    return { groups: [] };
  }

  const values = option.options;
  const groups: ModelGroup[] = [];
  const flat = new Map<string, ModelEntry[]>();

  for (const item of values) {
    if (isGroup(item)) {
      groups.push({
        id: item.group,
        name: item.name,
        models: item.options.map((model) => ({ id: model.value, name: model.name })),
      });
      continue;
    }
    const provider = providerOf(item.value);
    const entries = flat.get(provider) ?? [];
    entries.push({ id: item.value, name: item.name });
    flat.set(provider, entries);
  }

  for (const [id, models] of flat) {
    groups.push({ id, name: providerName(id), models });
  }

  return groups.length === 0 ? { groups: [] } : { groups, selected: option.currentValue };
}
