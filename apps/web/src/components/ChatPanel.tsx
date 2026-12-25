import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
} from 'react';
import type { TreeNode } from '@siqraft/core';
import { commandNameFromToolName, type MethodParams } from '@siqraft/protocol';

import { useT, type I18n, type Lang, type MessageKey } from '../i18n/index.js';
import { plural, type MessageParams } from '../i18n/lang.js';
import { modelDisplayName } from '../lib/model-name.js';
import { modelLabel } from './model-label.js';
import type { SelectedNode } from '../store/nodes.js';
import ui from '../styles/ui.module.css';
import { buildIndex, type TreeRow } from '../tree/model.js';
import { Icon } from './Icon.js';
import { Markdown } from '../chat/markdown.js';
import {
  MAX_ATTACHMENTS,
  browserAttachmentIo,
  formatAttachmentSize,
  prepareAttachment,
  type AttachmentProblem,
  type PreparedAttachment,
} from '../chat/attachments.js';
import {
  useChatState,
  imageSendSupport,
  nodeRefOf,
  toolResultData,
  type ChatStore,
} from '../chat/chat-store.js';
import { PermissionDialog } from '../chat/permission/PermissionDialog.js';
import { useStickyScroll } from '../chat/scroll.js';
import { QUICK_TASKS, quickTaskText } from '../chat/templates.js';
import type {
  ChatItem,
  ChatNodeRef,
  PlanChatItem,
  PlanStatus,
  ToolChatItem,
  ToolStatus,
} from '../chat/types.js';
import styles from './ChatPanel.module.css';

export interface ChatPanelProps {
  readonly open: boolean;
  readonly node: SelectedNode | null;
  readonly onToggle: () => void;
  readonly store: ChatStore;
  readonly docId: string | null;
  readonly tree: TreeNode | null;
  readonly onSelectNode: (id: string) => void;
  readonly onRevertTurn: (group: string) => Promise<boolean>;
  readonly onOpenSettings: () => void;
}

function nodeLabel(index: ReturnType<typeof buildIndex>, row: TreeRow): string {
  const parts = [row.node.title];
  let parentId = row.parentId;
  while (parentId !== null) {
    const parent = index.byId.get(parentId);
    if (parent === undefined) {
      break;
    }
    if (parent.node.kind !== 'package') {
      parts.unshift(parent.node.title);
    }
    parentId = parent.parentId;
  }
  return parts.join(' / ');
}

function findRow(
  index: ReturnType<typeof buildIndex>,
  target: ChatNodeRef | null,
): TreeRow | undefined {
  if (target === null) {
    return undefined;
  }
  if (target.id !== undefined) {
    const byId = index.byId.get(target.id);
    if (byId !== undefined) {
      return byId;
    }
  }
  return target.path === undefined ? undefined : index.byPath.get(target.path);
}

interface MentionView {
  readonly path: string;
  readonly label: string;
}

interface MentionQuery {
  readonly start: number;
  readonly query: string;
}

/**
 * The `@query` the caret sits in, or `null`. The query keeps single spaces so
 * `@Чешская кух` finds a theme; two spaces in a row end it.
 */
function mentionAt(value: string, caret: number): MentionQuery | null {
  const before = value.slice(0, caret);
  const start = before.lastIndexOf('@');
  if (start === -1) {
    return null;
  }
  if (start > 0 && !/\s/u.test(before[start - 1] ?? '')) {
    return null;
  }
  const query = before.slice(start + 1);
  if (query.includes('@') || query.includes('\n') || query.includes('  ')) {
    return null;
  }
  return { start, query };
}

/** Mention chip text mirrors the mockup: breadcrumb plus a question price. */
function mentionLabel(index: ReturnType<typeof buildIndex>, row: TreeRow): string {
  if (row.node.kind !== 'question') {
    return nodeLabel(index, row);
  }
  const parent = row.parentId === null ? undefined : index.byId.get(row.parentId);
  const base = parent === undefined ? row.node.path : nodeLabel(index, parent);
  return row.node.price === undefined ? base : `${base} · ${row.node.price}`;
}

function selectedLabel(node: SelectedNode): string {
  if (node.title === '') {
    return node.path === '' ? node.id : node.path;
  }
  return node.price === undefined ? node.title : `${node.title} · ${node.price}`;
}

/** X39: date and clock of a past session row, in the UI language. */
function sessionTime(iso: string, lang: Lang): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** X24: localized text for a file the composer could not accept. */
function problemMessage(problem: AttachmentProblem): {
  readonly key: MessageKey;
  readonly params: MessageParams;
} {
  const params = { name: problem.name };
  switch (problem.reason) {
    case 'unsupported':
      return { key: 'chatAttachUnsupported', params };
    case 'empty':
    case 'corrupt':
      return { key: 'chatAttachCorrupt', params };
    case 'gifTooLarge':
      return { key: 'chatAttachGifTooLarge', params };
    case 'tooLarge':
      return { key: 'chatAttachTooLarge', params };
  }
}

function planIcon(status: PlanStatus): 'check' | 'x' | 'alertCircle' | null {
  switch (status) {
    case 'completed':
      return 'check';
    case 'cancelled':
      return 'x';
    case 'failed':
      return 'alertCircle';
    case 'in_progress':
    case 'pending':
      return null;
  }
}

function toolStatusClass(status: ToolStatus): string {
  switch (status) {
    case 'completed':
      return styles.toolDone ?? '';
    case 'failed':
      return styles.toolFailed ?? '';
    case 'in_progress':
      return styles.toolActive ?? '';
    case 'pending':
      return styles.toolPending ?? '';
  }
}

/**
 * Human labels for the commands the agent calls most. Everything else keeps
 * the bare command name (X10).
 */
const TOOL_LABEL_KEYS: Readonly<Record<string, MessageKey>> = {
  apply: 'chatToolApply',
  round_add: 'chatToolRoundAdd',
  round_rename: 'chatToolRoundRename',
  round_move: 'chatToolRoundMove',
  round_remove: 'chatToolRoundRemove',
  theme_add: 'chatToolThemeAdd',
  theme_rename: 'chatToolThemeRename',
  theme_move: 'chatToolThemeMove',
  theme_remove: 'chatToolThemeRemove',
  question_add: 'chatToolQuestionAdd',
  question_duplicate: 'chatToolQuestionDuplicate',
  question_move: 'chatToolQuestionMove',
  question_remove: 'chatToolQuestionRemove',
  question_set_price: 'chatToolQuestionSetPrice',
  question_set_type: 'chatToolQuestionSetType',
  question_set_text: 'chatToolQuestionSetText',
  question_set_content: 'chatToolQuestionSetContent',
  question_set_answers: 'chatToolQuestionSetAnswers',
  question_set_info: 'chatToolQuestionSetInfo',
  package_set: 'chatToolPackageSet',
  media_add: 'chatToolMediaAdd',
  media_remove: 'chatToolMediaRemove',
  media_rename: 'chatToolMediaRename',
  tree: 'chatToolTree',
  show: 'chatToolShow',
  search: 'chatToolSearch',
  get_guide: 'chatToolGuide',
  guide: 'chatToolGuide',
  validate: 'chatToolValidate',
  history: 'chatToolHistory',
  undo: 'chatToolUndo',
  redo: 'chatToolRedo',
  revert: 'chatToolRevert',
  save: 'chatToolSave',
  websearch: 'chatToolWebsearch',
  webfetch: 'chatToolWebfetch',
  skill: 'chatToolSkill',
};

/** What the card shows after the arrow: a node link or plain result text. */
interface ToolDetail {
  readonly text: string;
  readonly node: ChatNodeRef | null;
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textValue(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/** What `apply` reported: number of steps and the first node it created. */
interface ApplySummary {
  readonly steps: number;
  readonly node: ChatNodeRef | null;
}

/** Text blocks from ACP `content`, including the nested `{type:"content"}` form. */
function contentTexts(value: unknown, depth = 0): readonly string[] {
  if (depth > 4) {
    return [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item) => contentTexts(item, depth + 1));
  }
  const record = recordOf(value);
  if (record === null) {
    return [];
  }
  const text = textValue(record['text']);
  if (record['type'] === 'text' && text !== null) {
    return [text];
  }
  return record['content'] === undefined ? [] : contentTexts(record['content'], depth + 1);
}

/**
 * Parses the human-readable `apply` result OpenCode sends in `content`:
 * `Steps:` followed by `  1. theme add → r1.t2` lines. Live ACP output carries
 * no structured content, so this text is the only step report the card gets.
 */
function applyTextSummary(value: unknown): ApplySummary | null {
  const text = contentTexts(value).join('\n');
  const stepsAt = text.indexOf('Steps:');
  if (stepsAt === -1) {
    return null;
  }
  let steps = 0;
  let first: string | null = null;
  for (const line of text.slice(stepsAt + 'Steps:'.length).split('\n')) {
    const match = /^\s*\d+\.\s+.*?(?:→|->)\s*(\S+)/u.exec(line);
    if (match === null) {
      continue;
    }
    steps += 1;
    const target = match[1] ?? null;
    if (first === null && target !== null && target !== 'changed' && target !== 'nothing') {
      first = target;
    }
  }
  return steps === 0 ? null : { steps, node: first === null ? null : { path: first } };
}

/**
 * The `apply` report from either MCP `structuredContent` (fake ACP agent, file
 * tools) or the live OpenCode `content` text. The top-level `created` is the
 * last created node, so the card links the first step's node instead (X11).
 */
function applySummary(item: ToolChatItem): ApplySummary | null {
  const steps = toolResultData(item.rawOutput)?.['steps'];
  if (Array.isArray(steps) && steps.length > 0) {
    let node: ChatNodeRef | null = null;
    for (const step of steps) {
      node = nodeRefOf(recordOf(step)?.['created']);
      if (node !== null) {
        break;
      }
    }
    if (node === null) {
      for (const step of steps) {
        const changed = recordOf(step)?.['changed'];
        const refs = Array.isArray(changed) ? changed : [changed];
        for (const ref of refs) {
          node = nodeRefOf(ref);
          if (node !== null) {
            break;
          }
        }
        if (node !== null) {
          break;
        }
      }
    }
    return { steps: steps.length, node };
  }
  return applyTextSummary(item.rawContent);
}

function applyStepCount(item: ToolChatItem): number | null {
  return applySummary(item)?.steps ?? null;
}

/** The label for a recognized command; `null` means the bare name is shown. */
function toolLabel(command: string, item: ToolChatItem, t: I18n['t'], lang: Lang): string | null {
  const key = TOOL_LABEL_KEYS[command];
  if (key === undefined) {
    return null;
  }
  const steps = command === 'apply' ? applyStepCount(item) : null;
  if (steps !== null) {
    return plural(lang, steps, {
      one: t('chatToolApplyOne', { count: steps }),
      few: t('chatToolApplyFew', { count: steps }),
      many: t('chatToolApplyMany', { count: steps }),
    });
  }
  return t(key);
}

/** Counts errors and warnings in a `validate` result. */
function issueCounts(
  output: unknown,
): { readonly errors: number; readonly warnings: number } | null {
  const issues = toolResultData(output)?.['issues'];
  if (!Array.isArray(issues)) {
    return null;
  }
  let errors = 0;
  let warnings = 0;
  for (const issue of issues) {
    const severity = recordOf(issue)?.['severity'];
    if (severity === 'error') {
      errors += 1;
    } else if (severity === 'warning') {
      warnings += 1;
    }
  }
  return { errors, warnings };
}

/** First string the tool received under one of the given names. */
function inputText(input: unknown, ...keys: readonly string[]): string | null {
  const record = recordOf(input);
  if (record === null) {
    return null;
  }
  for (const key of keys) {
    const text = textValue(record[key]);
    if (text !== null) {
      return text;
    }
  }
  return null;
}

function domainOf(url: string | null): string | null {
  if (url === null) {
    return null;
  }
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function resultName(output: unknown): string | null {
  return textValue(recordOf(toolResultData(output)?.['created'])?.['name']);
}

/**
 * The result detail after the arrow (X10): a created/changed node, a media
 * name, a validation summary, a search query, a fetched domain or a skill
 * name. Never raw JSON; `null` leaves the arrow off.
 */
function toolDetail(
  item: ToolChatItem,
  index: ReturnType<typeof buildIndex>,
  t: I18n['t'],
  lang: Lang,
): ToolDetail | null {
  const command = commandNameFromToolName(item.name);
  if (command === 'apply') {
    const node = applySummary(item)?.node ?? null;
    if (node !== null) {
      const row = findRow(index, node);
      const text = row === undefined ? (node.path ?? node.id) : nodeLabel(index, row);
      if (text !== undefined && text !== '') {
        return { text, node };
      }
    }
  }

  if (item.target !== null) {
    const row = findRow(index, item.target);
    const text = row === undefined ? (item.target.path ?? item.target.id) : nodeLabel(index, row);
    if (text !== undefined && text !== '') {
      return { text, node: item.target };
    }
  }

  const name = resultName(item.rawOutput);
  if (name !== null) {
    return { text: name, node: null };
  }

  if (command === 'validate') {
    const counts = issueCounts(item.rawOutput);
    if (counts !== null) {
      const errors = plural(lang, counts.errors, {
        one: t('chatToolErrorOne'),
        few: t('chatToolErrorFew'),
        many: t('chatToolErrorMany'),
      });
      const warnings = plural(lang, counts.warnings, {
        one: t('chatToolWarningOne'),
        few: t('chatToolWarningFew'),
        many: t('chatToolWarningMany'),
      });
      return { text: `${counts.errors} ${errors}, ${counts.warnings} ${warnings}`, node: null };
    }
  }
  if (command === 'websearch') {
    const query = inputText(item.rawInput, 'query', 'q');
    return query === null ? null : { text: query, node: null };
  }
  if (command === 'webfetch') {
    const domain = domainOf(inputText(item.rawInput, 'url'));
    return domain === null ? null : { text: domain, node: null };
  }
  if (command === 'skill') {
    const skill = inputText(item.rawInput, 'name', 'skill');
    return skill === null ? null : { text: skill, node: null };
  }
  return null;
}

/** A tool input value as one quiet detail line, or `null` for nested data. */
function detailValue(value: unknown): string | null {
  if (typeof value === 'string') {
    return value === '' ? null : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    const parts = value
      .map(detailValue)
      .filter((part): part is string => part !== null && part !== '');
    return parts.length === 0 ? null : parts.join(', ');
  }
  const ref = nodeRefOf(value);
  if (ref !== null) {
    return ref.path ?? ref.id ?? null;
  }
  return null;
}

function toolInputLines(input: unknown): string[] {
  const record = recordOf(input);
  if (record === null) {
    return [];
  }
  const lines: string[] = [];
  for (const [key, value] of Object.entries(record)) {
    const text = detailValue(value);
    if (text !== null) {
      lines.push(`${key}: ${text}`);
    }
  }
  return lines;
}

function toolDetailLines(item: ToolChatItem): readonly string[] {
  const output = recordOf(item.rawOutput);
  const error = output === null ? null : textValue(output['error']);
  if (error !== null) {
    return [`error: ${error}`];
  }
  const content = contentTexts(item.rawContent)
    .flatMap((text) => text.split(/\r?\n/u))
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '');
  return content.length === 0 ? toolInputLines(item.rawInput) : content;
}

function PlanCard({ item }: { readonly item: PlanChatItem }) {
  return (
    <ol className={styles.planList}>
      {item.entries.map((entry, index) => {
        const icon = planIcon(entry.status);
        return (
          <li key={index} className={`${styles.planItem} ${styles[`plan_${entry.status}`] ?? ''}`}>
            <span className={styles.planStatus}>
              {entry.status === 'in_progress' ? (
                <span className={styles.spinner} />
              ) : entry.status === 'pending' ? (
                <span className={styles.planDot} />
              ) : icon === null ? null : (
                <Icon name={icon} size={12} />
              )}
            </span>
            <span>{entry.content}</span>
          </li>
        );
      })}
    </ol>
  );
}

interface ToolCardProps {
  readonly item: ToolChatItem;
  readonly index: ReturnType<typeof buildIndex>;
  readonly onSelectNode: (id: string) => void;
}

function ToolCard({ item, index, onSelectNode }: ToolCardProps) {
  const { t, lang } = useT();
  const [expanded, setExpanded] = useState(false);
  const command = commandNameFromToolName(item.name);
  const toolLabelText = toolLabel(command, item, t, lang);
  const detail = toolDetail(item, index, t, lang);
  const detailRow =
    detail === null || detail.node === null ? undefined : findRow(index, detail.node);
  const summary = command === 'apply' ? toolLabelText : null;
  const detailLines = expanded ? toolDetailLines(item) : [];
  const statusLabel = t(
    item.status === 'completed'
      ? 'chatToolDone'
      : item.status === 'failed'
        ? 'chatToolFailed'
        : item.status === 'in_progress'
          ? 'chatToolRunning'
          : 'chatToolPending',
  );

  return (
    <div className={`${styles.tool} ${toolStatusClass(item.status)}`} data-testid="chat-tool-card">
      <button
        type="button"
        className={styles.toolRow}
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className={styles.toolCommand}>{command}</span>
        {detail === null ? null : (
          <>
            <span className={styles.toolSep} aria-hidden="true">
              ·
            </span>
            <span className={styles.toolArg} title={detail.text}>
              {detail.text}
            </span>
          </>
        )}
        <span className={styles.toolStatus} title={statusLabel}>
          {item.status === 'in_progress' ? (
            <span className={styles.spinner} />
          ) : item.status === 'pending' ? (
            <span className={styles.planDot} />
          ) : (
            <Icon name={item.status === 'failed' ? 'alertCircle' : 'check'} size={12} />
          )}
        </span>
      </button>
      {summary === null ? null : <div className={styles.toolSummary}>{summary}</div>}
      {!expanded ? null : (
        <div className={styles.toolDetails} data-testid="chat-tool-details">
          {toolLabelText === null || command === 'apply' ? null : <div>{toolLabelText}</div>}
          {detail === null ? null : detailRow === undefined ? (
            <div>{detail.text}</div>
          ) : (
            <button
              type="button"
              className={styles.toolNode}
              onClick={() => onSelectNode(detailRow.node.id)}
              title={t('chatOpenNode')}
            >
              → {detail.text}
            </button>
          )}
          {detailLines.map((line, lineIndex) => (
            <div key={lineIndex} className={styles.toolDetailText}>
              {line}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MessageItem({
  item,
  index,
  onSelectNode,
  agentName,
  showAgentLabel,
}: {
  readonly item: ChatItem;
  readonly index: ReturnType<typeof buildIndex>;
  readonly onSelectNode: (id: string) => void;
  readonly agentName: string;
  readonly showAgentLabel: boolean;
}) {
  const { t } = useT();

  switch (item.kind) {
    case 'user':
      return (
        <div className={`${styles.msg} ${styles.userMsg}`}>
          <div className={`${styles.bubble} ${styles.userBubble}`}>
            {item.text === '' ? null : <div className={styles.userText}>{item.text}</div>}
            {item.mentions.length === 0 ? null : (
              <div className={styles.userChips} data-testid="chat-message-mentions">
                {item.mentions.map((mention) => (
                  <span
                    key={mention.path}
                    className={styles.messageChip}
                    data-testid="chat-message-mention"
                  >
                    @{mention.label}
                  </span>
                ))}
              </div>
            )}
            {item.attachments.length === 0 ? null : (
              <div className={styles.historyAttachments} data-testid="chat-message-attachments">
                {item.attachments.map((attachment) => (
                  <span
                    key={attachment.id}
                    className={`${styles.messageChip} ${styles.attachmentChip}`}
                    title={`${attachment.name} · ${formatAttachmentSize(attachment.size)}`}
                  >
                    <img
                      className={styles.historyThumb}
                      src={attachment.url}
                      alt={attachment.name}
                      data-testid="chat-message-attachment"
                    />
                    <span className={styles.attachmentName}>{attachment.name}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    case 'agent':
      return (
        <div className={`${styles.msg} ${styles.agentMsg}`}>
          {showAgentLabel ? (
            <div className={styles.who}>
              <Icon name="sparkle" size={12} />
              {agentName}
            </div>
          ) : null}
          <div className={styles.agentText}>
            <Markdown text={item.text} />
          </div>
        </div>
      );
    case 'thought':
      return (
        <details className={styles.thought}>
          <summary>{t('chatThought')}</summary>
          <div className={styles.thoughtText}>{item.text}</div>
        </details>
      );
    case 'plan':
      return <PlanCard item={item} />;
    case 'tool':
      return <ToolCard item={item} index={index} onSelectNode={onSelectNode} />;
    case 'notice':
      return (
        <div
          className={`${styles.notice} ${item.tone === 'error' ? styles.noticeError : ''}`}
          role="status"
        >
          {t(item.text)}
        </div>
      );
  }
}

export function ChatPanel({
  open,
  node,
  onToggle,
  store,
  docId,
  tree,
  onSelectNode,
  onRevertTurn,
  onOpenSettings,
}: ChatPanelProps) {
  const { t, lang } = useT();
  const state = useChatState(store);
  const { attach, showJump, jumpToBottom } = useStickyScroll();
  const [draft, setDraft] = useState('');
  const [mentions, setMentions] = useState<readonly MentionView[]>([]);
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [activeMention, setActiveMention] = useState(0);
  const [reverting, setReverting] = useState<string | null>(null);
  const [reverted, setReverted] = useState<ReadonlySet<string>>(() => new Set());
  const [modelMenu, setModelMenu] = useState(false);
  /** X39: the past-sessions menu of the current package. */
  const [historyMenu, setHistoryMenu] = useState(false);
  const [pending, setPending] = useState<readonly PreparedAttachment[]>([]);
  const [attachmentNotice, setAttachmentNotice] = useState<{
    readonly key: MessageKey;
    readonly params: MessageParams;
  } | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  /** X25: hosted model may not understand images; the turn waits for an answer. */
  const [imageWarning, setImageWarning] = useState(false);
  const confirmedImageModels = useRef<Set<string>>(new Set());
  /** X40: outside clicks close the history menu. */
  const historyPicker = useRef<HTMLDivElement>(null);
  const [attachmentIo] = useState(browserAttachmentIo);
  const dragDepth = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const attachmentSeq = useRef(0);
  const index = useMemo(() => buildIndex(tree), [tree]);
  const canStart = docId !== null && state.hasModel;
  const composerDisabled =
    state.unavailable ||
    !canStart ||
    state.status === 'loading' ||
    state.status === 'starting' ||
    state.status === 'thinking';
  const agentName = t('agentTitle');
  const canSend = draft.trim() !== '' || pending.length > 0;
  /** X25: the send button stays disabled while images cannot go to this model. */
  const imageBlocked = pending.length > 0 && imageSendSupport(state) === 'notSupported';

  /** X24: prepares files one by one; the limit is enforced before any work. */
  const addFiles = useCallback(
    (files: readonly File[]): void => {
      if (files.length === 0 || attaching) {
        return;
      }
      const remaining = MAX_ATTACHMENTS - pending.length;
      if (remaining <= 0) {
        setAttachmentNotice({ key: 'chatAttachLimit', params: { count: MAX_ATTACHMENTS } });
        return;
      }
      const accepted = files.slice(0, remaining);
      setAttachmentNotice(
        files.length > remaining
          ? { key: 'chatAttachLimit', params: { count: MAX_ATTACHMENTS } }
          : null,
      );
      setAttaching(true);
      void (async () => {
        const prepared: PreparedAttachment[] = [];
        let problem: AttachmentProblem | null = null;
        for (const file of accepted) {
          attachmentSeq.current += 1;
          const result = await prepareAttachment(
            file,
            `a${String(attachmentSeq.current)}`,
            attachmentIo,
          );
          if ('reason' in result) {
            problem ??= result;
          } else {
            prepared.push(result);
          }
        }
        setPending((current) => [...current, ...prepared].slice(0, MAX_ATTACHMENTS));
        if (problem !== null) {
          setAttachmentNotice(problemMessage(problem));
        }
        setAttaching(false);
      })();
    },
    [attachmentIo, attaching, pending.length],
  );

  const removePending = (id: string): void => {
    setPending((current) => {
      const target = current.find((attachment) => attachment.id === id);
      // A failed turn keeps the same URL in history; revoking it there would
      // break the thumbnail the user still sees in the feed.
      const inHistory = state.items.some(
        (item) =>
          item.kind === 'user' && item.attachments.some((entry) => entry.url === target?.url),
      );
      if (target !== undefined && !inHistory) {
        URL.revokeObjectURL(target.url);
      }
      return current.filter((attachment) => attachment.id !== id);
    });
    setAttachmentNotice(null);
    setImageWarning(false);
  };

  const dropPending = (): void => {
    // X25: «Убрать» drops every image of the pending turn, same URL rules as
    // a single removal so history thumbnails keep working.
    setPending((current) => {
      for (const attachment of current) {
        const inHistory = state.items.some(
          (item) =>
            item.kind === 'user' && item.attachments.some((entry) => entry.url === attachment.url),
        );
        if (!inHistory) {
          URL.revokeObjectURL(attachment.url);
        }
      }
      return [];
    });
    setAttachmentNotice(null);
    setImageWarning(false);
  };

  const pasteFiles = (event: ClipboardEvent<HTMLTextAreaElement>): void => {
    const files: File[] = [];
    for (const item of event.clipboardData.items) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file !== null) {
          files.push(file);
        }
      }
    }
    if (files.length === 0) {
      files.push(...event.clipboardData.files);
    }
    if (files.length > 0) {
      event.preventDefault();
      addFiles(files);
    }
  };

  const dragHasFiles = (event: DragEvent<HTMLElement>): boolean =>
    Array.from(event.dataTransfer.types).includes('Files');

  const onDragEnter = (event: DragEvent<HTMLElement>): void => {
    if (!dragHasFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepth.current += 1;
    setDragActive(true);
  };

  const onDragOver = (event: DragEvent<HTMLElement>): void => {
    if (!dragHasFiles(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const onDragLeave = (event: DragEvent<HTMLElement>): void => {
    if (!dragHasFiles(event)) {
      return;
    }
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) {
      setDragActive(false);
    }
  };

  const onDrop = (event: DragEvent<HTMLElement>): void => {
    if (!dragHasFiles(event)) {
      return;
    }
    event.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    addFiles(Array.from(event.dataTransfer.files));
  };

  const pickFiles = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    addFiles(files);
  };

  const mentionMatches = useMemo(() => {
    if (mention === null) {
      return [];
    }
    const query = mention.query.trim().toLowerCase();
    return index.rows
      .filter((row) => {
        if (query === '') {
          return true;
        }
        return (
          nodeLabel(index, row).toLowerCase().includes(query) ||
          row.node.path.toLowerCase().includes(query)
        );
      })
      .slice(0, 8);
  }, [mention, index]);
  const selectedRow = node === null ? undefined : index.byPath.get(node.path);
  const selectedChip =
    node === null
      ? null
      : selectedRow === undefined
        ? selectedLabel(node)
        : mentionLabel(index, selectedRow);
  const turnEnds = useMemo(() => {
    const ends = new Map<number, string>();
    state.items.forEach((item, start) => {
      if (item.kind !== 'user' || item.group === null) {
        return;
      }
      let end = state.items.length - 1;
      for (let next = start + 1; next < state.items.length; next += 1) {
        if (state.items[next]?.kind === 'user') {
          end = next - 1;
          break;
        }
      }
      ends.set(end, item.group);
    });
    return ends;
  }, [state.items]);
  const turns = useMemo(() => {
    const result: { items: { item: ChatItem; index: number }[]; group: string | null }[] = [];
    state.items.forEach((item, index) => {
      const current = result[result.length - 1];
      if (current === undefined || item.kind === 'user') {
        result.push({ items: [{ item, index }], group: null });
      } else {
        current.items.push({ item, index });
      }
    });
    for (const turn of result) {
      const last = turn.items[turn.items.length - 1];
      turn.group = last === undefined ? null : (turnEnds.get(last.index) ?? null);
    }
    return result;
  }, [state.items, turnEnds]);

  const revertTurn = async (group: string): Promise<void> => {
    if (reverting !== null || reverted.has(group)) {
      return;
    }
    setReverting(group);
    const ok = await onRevertTurn(group);
    setReverting(null);
    if (ok) {
      setReverted((current) => new Set(current).add(group));
    }
  };
  const permission = state.permissions[0] ?? null;

  useEffect(() => {
    void store.loadSettings();
  }, [store]);

  const chooseMention = (row: TreeRow): void => {
    const current = mention ?? mentionAt(draft, draft.length);
    if (current !== null) {
      const next = `${draft.slice(0, current.start)}${draft.slice(
        current.start + current.query.length + 1,
      )}`;
      setDraft(next.replace(/[ \t]{2,}/gu, ' ').trimStart());
    }
    setMentions((existing) =>
      existing.some((candidate) => candidate.path === row.node.path)
        ? existing
        : [...existing, { path: row.node.path, label: mentionLabel(index, row) }],
    );
    setMention(null);
    setActiveMention(0);
  };

  const removeMention = (path: string): void => {
    setMentions((existing) => existing.filter((candidate) => candidate.path !== path));
  };

  const submit = useCallback(
    (sendAnyway = false): void => {
      if (composerDisabled || attaching) {
        return;
      }
      const text = draft;
      if (text.trim() === '' && pending.length === 0) {
        return;
      }
      // X25: images are checked before the request. A custom-API model without
      // the checkbox cannot send at all; a hosted model only warns once.
      if (pending.length > 0 && !sendAnyway) {
        const support = imageSendSupport(state);
        if (support === 'notSupported') {
          setImageWarning(false);
          setAttachmentNotice({ key: 'chatImageModelOff', params: {} });
          return;
        }
        if (support === 'unknown' && !confirmedImageModels.current.has(state.selectedModel ?? '')) {
          setAttachmentNotice(null);
          setImageWarning(true);
          return;
        }
      }
      setImageWarning(false);
      const sentMentions = mentions;
      const sentAttachments = pending;
      const context: NonNullable<MethodParams<'agent.prompt'>['context']> = {
        ...(node === null ? {} : { selected: { path: node.path } }),
        ...(mentions.length === 0 ? {} : { mentions: mentions.map((m) => ({ path: m.path })) }),
      };
      setDraft('');
      setMention(null);
      setMentions([]);
      setPending([]);
      setAttachmentNotice(null);
      // Sending a message always brings the feed back to its end.
      jumpToBottom('auto');
      void store
        .send(
          text,
          node === null && mentions.length === 0 ? undefined : context,
          docId,
          sentAttachments,
          sentMentions,
        )
        .then((accepted) => {
          // X24: a rejected turn must not lose the images the user picked.
          if (!accepted) {
            setDraft(text);
            setMentions(sentMentions);
            setPending(sentAttachments);
          }
        });
    },
    [
      attaching,
      composerDisabled,
      draft,
      mentions,
      node,
      store,
      docId,
      jumpToBottom,
      pending,
      state,
    ],
  );

  const sendAnyway = (): void => {
    if (state.selectedModel !== null) {
      confirmedImageModels.current.add(state.selectedModel);
    }
    setImageWarning(false);
    submit(true);
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') {
        return;
      }
      const current = store.getState();
      if (current.permissions.length > 0) {
        // Closing the permission dialog refuses the request (INV-A7).
        event.preventDefault();
        void store.denyPermission();
        return;
      }
      // X40: the history menu is dismissed before anything else reacts.
      if (historyMenu) {
        event.preventDefault();
        setHistoryMenu(false);
        return;
      }
      if (current.status === 'thinking') {
        event.preventDefault();
        void store.cancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, store, historyMenu]);

  // X40: a click outside the history picker closes its menu.
  useEffect(() => {
    if (!open || !historyMenu) {
      return;
    }
    const onMouseDown = (event: MouseEvent): void => {
      if (historyPicker.current?.contains(event.target as Node | null) === true) {
        return;
      }
      setHistoryMenu(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [open, historyMenu]);

  if (!open) {
    return (
      <aside className={`${ui.pane} ${styles.chat} ${styles.chatCollapsed}`}>
        <div className={styles.rail}>
          <button
            type="button"
            className={ui.iconBtn}
            onClick={onToggle}
            title={t('expand')}
            aria-label={t('expand')}
          >
            <Icon name="chat" size={15} />
          </button>
          <span className={styles.railLabel}>{t('chat')}</span>
        </div>
      </aside>
    );
  }

  const modelGroups = state.models;
  const selectedModel =
    state.selectedModel === null
      ? null
      : (modelGroups
          .flatMap((group) => group.models.map((model) => ({ group, model })))
          .find((entry) => entry.model.id === state.selectedModel) ?? null);
  const currentModelName =
    selectedModel === null
      ? state.selectedModel === null
        ? undefined
        : modelDisplayName(state.selectedModel)
      : modelLabel(selectedModel.model, selectedModel.group.name);
  const modelTitle =
    selectedModel === null
      ? (state.selectedModel ?? undefined)
      : `${selectedModel.group.name} · ${selectedModel.model.id}`;

  return (
    <aside className={`${ui.pane} ${styles.chat}`}>
      <div className={styles.head}>
        <div className={styles.grow}>
          <div className={styles.agent}>
            <Icon name="sparkle" size={15} />
            <span className={styles.agentTitle}>{t('agent')}</span>
            <div className={styles.modelPicker}>
              <button
                type="button"
                className={styles.agentSelect}
                disabled={state.unavailable || !state.hasModel}
                onClick={() => setModelMenu((value) => !value)}
                aria-label={t('chatModel')}
                aria-haspopup="listbox"
                aria-expanded={modelMenu}
                title={modelTitle}
                data-testid="chat-model"
              >
                <span className={styles.modelName}>{currentModelName ?? t('chatModelNone')}</span>
                <Icon name="chevron" size={12} />
              </button>
              {modelMenu && state.hasModel ? (
                <div className={styles.modelMenu} role="listbox" aria-label={t('chatModel')}>
                  {modelGroups.length === 0 ? (
                    <div className={styles.modelEmpty}>{t('chatModelNone')}</div>
                  ) : (
                    modelGroups.map((group) => (
                      <div key={group.id} className={styles.modelGroup}>
                        <div className={styles.modelGroupName}>{group.name}</div>
                        {group.models.map((model) => (
                          <button
                            key={model.id}
                            type="button"
                            role="option"
                            aria-selected={model.id === state.selectedModel}
                            className={`${styles.modelOption} ${
                              model.id === state.selectedModel ? styles.modelOptionActive : ''
                            }`}
                            onClick={() => {
                              store.selectModel(model.id);
                              setModelMenu(false);
                            }}
                          >
                            {model.name}
                          </button>
                        ))}
                      </div>
                    ))
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </div>

        {state.sessionId === null ? null : (
          <span className={styles.connected} title={t('chatConnected')}>
            <span className={styles.connectedDot} />
          </span>
        )}

        {state.unavailable ? null : (
          <div className={styles.historyPicker} ref={historyPicker}>
            <button
              type="button"
              className={ui.iconBtn}
              onClick={() => {
                const next = !historyMenu;
                setHistoryMenu(next);
                if (next) {
                  void store.loadSessions(docId);
                }
              }}
              disabled={docId === null}
              title={t('chatHistory')}
              aria-label={t('chatHistory')}
              aria-haspopup="listbox"
              aria-expanded={historyMenu}
              data-testid="chat-history"
            >
              <Icon name="clock" size={15} />
            </button>
            {historyMenu ? (
              <div className={styles.historyMenu} role="listbox" aria-label={t('chatHistory')}>
                {state.sessionsLoading ? (
                  <div className={styles.historyEmpty}>{t('chatLoading')}</div>
                ) : !state.sessionsLoaded ? null : state.sessions.length === 0 ? (
                  <div className={styles.historyEmpty}>{t('chatSessionsEmpty')}</div>
                ) : (
                  state.sessions.map((session) => {
                    const current = session.sessionId === state.sessionId;
                    return (
                      <button
                        key={session.sessionId}
                        type="button"
                        role="option"
                        aria-selected={current}
                        className={styles.historyOption}
                        disabled={state.status === 'thinking' || state.status === 'starting'}
                        onClick={() => {
                          // X40: the picked session closes the menu even when
                          // the store ignores the click (current session).
                          setHistoryMenu(false);
                          void store.loadSession(session.sessionId, docId);
                        }}
                        data-testid={`chat-session-${session.sessionId}`}
                      >
                        <span className={styles.historyTitle}>
                          {session.title === '' ? t('chatSessionUntitled') : session.title}
                        </span>
                        <span className={styles.historyTime}>
                          {sessionTime(session.updatedAt, lang)}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            ) : null}
          </div>
        )}
        <button
          type="button"
          className={ui.iconBtn}
          onClick={() => void store.newChat(docId)}
          disabled={!canStart || state.status === 'starting' || state.status === 'thinking'}
          title={t('chatNew')}
          aria-label={t('chatNew')}
        >
          <Icon name="plus" size={15} />
        </button>
        <button
          type="button"
          className={`${ui.iconBtn} ${styles.stop}`}
          onClick={() => void store.cancel()}
          disabled={state.status !== 'thinking'}
          title={t('chatCancel')}
          aria-label={t('chatCancel')}
        >
          <Icon name="stop" size={14} />
        </button>
        <button
          type="button"
          className={ui.iconBtn}
          onClick={onToggle}
          title={t('collapse')}
          aria-label={t('collapse')}
        >
          <Icon name="x" size={15} />
        </button>
      </div>

      {state.error === null ? null : (
        <div className={styles.error} role="alert">
          <Icon name="alertCircle" size={13} />
          <span>
            {t(state.error.text)}
            {state.error.detail === null ? '' : `: ${state.error.detail}`}
          </span>
        </div>
      )}

      <div className={styles.messages} data-testid="chat-messages" ref={attach}>
        <div className={styles.messagesContent}>
          {state.unavailable ? (
            <div className={styles.placeholder}>
              <div className={styles.placeholderLogo}>
                <Icon name="sparkle" size={18} />
              </div>
              <div className={styles.placeholderTitle}>{t('chatInProcessTitle')}</div>
              <div className={styles.placeholderText}>{t('chatInProcess')}</div>
            </div>
          ) : !state.hasModel && state.settingsLoaded ? (
            <div className={styles.placeholder} data-testid="chat-connect-model">
              <div className={styles.placeholderLogo}>
                <Icon name="sparkle" size={18} />
              </div>
              <div className={styles.placeholderTitle}>{t('chatNoModelTitle')}</div>
              <div className={styles.placeholderText}>{t('chatNoModelText')}</div>
              <button type="button" className={ui.btnPrimary} onClick={onOpenSettings}>
                <Icon name="settings" size={13} />
                {t('chatConnectModel')}
              </button>
            </div>
          ) : state.items.length === 0 ? (
            <div className={styles.placeholder}>
              <div className={styles.placeholderLogo}>
                <Icon name="sparkle" size={18} />
              </div>
              <div className={styles.placeholderTitle}>{agentName}</div>
              <div className={styles.placeholderText}>{t('chatEmpty')}</div>
            </div>
          ) : (
            turns.map((turn) => {
              const first = turn.items[0];
              const group = turn.group;
              const done = group !== null && reverted.has(group);
              let agentSeen = false;
              return (
                <div key={first?.item.id ?? 0} className={styles.turn}>
                  {turn.items.map(({ item }) => {
                    const showAgentLabel = item.kind === 'agent' && !agentSeen;
                    if (item.kind === 'agent') {
                      agentSeen = true;
                    }
                    return (
                      <MessageItem
                        key={item.id}
                        item={item}
                        index={index}
                        onSelectNode={onSelectNode}
                        agentName={agentName}
                        showAgentLabel={showAgentLabel}
                      />
                    );
                  })}
                  {group === null ? null : (
                    <div className={styles.turnRevert}>
                      <button
                        type="button"
                        className={`${ui.btnGhost} ${styles.turnRevertButton}`}
                        disabled={reverting === group || done}
                        onClick={() => void revertTurn(group)}
                        data-testid={`chat-revert-${group}`}
                      >
                        <Icon name="undo" size={12} />
                        {done ? t('historyReverted') : t('historyRevertTurn')}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {state.status === 'starting' ? (
            <div className={styles.thinking} role="status">
              <span className={styles.dots} />
              {t('chatStarting')}
            </div>
          ) : null}

          {state.status === 'thinking' ? (
            <div className={styles.thinking} role="status">
              <span className={styles.dots} />
              {t('chatThinking')}
            </div>
          ) : null}
        </div>
      </div>

      <div className={styles.foot}>
        {showJump ? (
          <button
            type="button"
            className={styles.jump}
            onClick={() => jumpToBottom()}
            data-testid="chat-jump-bottom"
          >
            {t('chatJumpLatest')}
          </button>
        ) : null}
        <div className={styles.tasks} aria-label={t('quickTasks')}>
          {QUICK_TASKS.map((task) => (
            <button
              key={task.id}
              type="button"
              className={ui.chip}
              disabled={composerDisabled}
              onClick={() => {
                setDraft(quickTaskText(task.id, lang, node));
                void store.startIfNeeded(docId);
              }}
            >
              {t(task.labelKey)}
            </button>
          ))}
        </div>

        <div
          className={`${styles.composer} ${dragActive ? styles.dropActive : ''}`}
          data-testid="chat-composer"
          onDragEnter={onDragEnter}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          {mention !== null && mentionMatches.length > 0 ? (
            <div
              className={styles.mentionMenu}
              role="listbox"
              aria-label={t('chatMentionList')}
              data-testid="chat-mention-menu"
            >
              {mentionMatches.map((row, position) => (
                <button
                  key={row.node.id}
                  type="button"
                  role="option"
                  aria-selected={position === activeMention}
                  className={`${styles.mentionOption} ${
                    position === activeMention ? styles.mentionOptionActive : ''
                  }`}
                  // Keep the textarea focused while the option is picked.
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActiveMention(position)}
                  onClick={() => chooseMention(row)}
                >
                  <span className={styles.mentionOptionLabel}>{nodeLabel(index, row)}</span>
                  <span className={styles.mentionOptionPath}>
                    {row.node.path === '' ? 'pkg' : row.node.path}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
          {attachmentNotice === null ? null : (
            <div
              className={styles.attachNotice}
              role="status"
              aria-live="polite"
              data-testid="chat-attach-notice"
            >
              {t(attachmentNotice.key, attachmentNotice.params)}
            </div>
          )}
          {dragActive ? <div className={styles.attachHint}>{t('chatAttachDrop')}</div> : null}
          {imageWarning ? (
            <div className={styles.imageWarning} role="alert" data-testid="chat-image-warning">
              <span className={styles.imageWarningText}>{t('chatImageHostedWarning')}</span>
              <div className={styles.imageWarningActions}>
                <button type="button" className={ui.btnSmall} onClick={dropPending}>
                  {t('chatImageWarningRemove')}
                </button>
                <button
                  type="button"
                  className={`${ui.btnSmall} ${ui.btnPrimary}`}
                  onClick={sendAnyway}
                  data-testid="chat-image-send-anyway"
                >
                  {t('chatImageWarningSend')}
                </button>
              </div>
            </div>
          ) : null}
          {pending.length === 0 ? null : (
            <div className={styles.attachments} data-testid="chat-attachments">
              {pending.map((attachment) => (
                <div
                  key={attachment.id}
                  className={styles.attachment}
                  title={`${attachment.name} · ${formatAttachmentSize(attachment.size)}`}
                >
                  <img
                    className={styles.attachmentThumb}
                    src={attachment.url}
                    alt={attachment.name}
                    data-testid="chat-attachment-preview"
                  />
                  <button
                    type="button"
                    className={styles.attachmentRemove}
                    onClick={() => removePending(attachment.id)}
                    title={t('chatAttachRemove')}
                    aria-label={t('chatAttachRemove')}
                    data-testid={`chat-attachment-remove-${attachment.id}`}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className={styles.composerRow}>
            <textarea
              value={draft}
              placeholder={t('composerPlaceholder')}
              disabled={composerDisabled}
              onChange={(event) => {
                const value = event.target.value;
                setDraft(value);
                setMention(mentionAt(value, event.target.selectionStart));
                setActiveMention(0);
              }}
              onPaste={pasteFiles}
              onKeyDown={(event) => {
                if (mention !== null && mentionMatches.length > 0) {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setActiveMention((current) => (current + 1) % mentionMatches.length);
                    return;
                  }
                  if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setActiveMention(
                      (current) => (current - 1 + mentionMatches.length) % mentionMatches.length,
                    );
                    return;
                  }
                  if (event.key === 'Enter' || event.key === 'Tab') {
                    const row = mentionMatches[activeMention] ?? mentionMatches[0];
                    if (row !== undefined) {
                      event.preventDefault();
                      chooseMention(row);
                      return;
                    }
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    setMention(null);
                    return;
                  }
                }
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  submit();
                }
              }}
              aria-label={t('composerPlaceholder')}
            />
            <button
              type="button"
              className={styles.send}
              onClick={() => submit()}
              disabled={composerDisabled || attaching || !canSend || imageBlocked}
              title={imageBlocked ? t('chatImageModelOff') : t('send')}
              aria-label={t('send')}
            >
              <Icon name="send" size={14} />
            </button>
          </div>
          <div className={styles.composerTools}>
            <button
              type="button"
              className={styles.attachBtn}
              onClick={() => fileInput.current?.click()}
              disabled={composerDisabled || attaching || pending.length >= MAX_ATTACHMENTS}
              title={t('chatAttach')}
              aria-label={t('chatAttach')}
              data-testid="chat-attach-button"
            >
              <Icon name="paperclip" size={13} />
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple
              hidden
              data-testid="chat-file-input"
              onChange={pickFiles}
            />
            {selectedChip === null ? null : (
              <span
                className={`${ui.chipAccent} ${styles.mention}`}
                data-testid="chat-selected-node"
                title={t('chatMentionSelected')}
              >
                <Icon name="list" size={10} />@{selectedChip}
              </span>
            )}
            {mentions.map((item) => (
              <span
                key={item.path}
                className={`${ui.chipAccent} ${styles.mention}`}
                data-testid="chat-mention-chip"
              >
                <Icon name="list" size={10} />@{item.label}
                <button
                  type="button"
                  className={styles.mentionRemove}
                  onClick={() => removeMention(item.path)}
                  title={t('chatMentionRemove')}
                  aria-label={t('chatMentionRemove')}
                >
                  ×
                </button>
              </span>
            ))}
            <span className={styles.mentionHint}>{t('mention')} · @</span>
          </div>
        </div>
      </div>
      {permission === null ? null : (
        <PermissionDialog
          request={permission}
          agentTitle={agentName}
          onSelect={(optionId) => void store.answerPermission(optionId)}
          onClose={() => void store.denyPermission()}
        />
      )}
    </aside>
  );
}
