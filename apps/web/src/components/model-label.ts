import { modelDisplayName } from '../lib/model-name.js';

/** One selectable model as it arrives in `agent.models`. */
export interface ModelLabelSource {
  readonly id: string;
  readonly name: string;
}

const PROVIDER_SEPARATOR = ' / ';

function modelIdName(id: string): string {
  const slash = id.lastIndexOf('/');
  return slash === -1 ? id : id.slice(slash + 1);
}

/**
 * X15: OpenCode names a flat model option "<provider> / <model>". The chat
 * header shows only the model part. A raw model id is formatted the same way
 * as the pre-session fallback, so the label does not change when a session
 * starts.
 */
export function modelLabel(model: ModelLabelSource, provider: string): string {
  const prefix = `${provider}${PROVIDER_SEPARATOR}`;
  const name = (
    model.name.startsWith(prefix) ? model.name.slice(prefix.length) : model.name
  ).trim();
  if (name === '' || name === modelIdName(model.id)) {
    return modelDisplayName(model.id);
  }
  return name;
}
