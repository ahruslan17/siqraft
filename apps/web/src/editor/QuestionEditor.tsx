import { QUESTION_TYPES, type Author, type Issue, type OpCall, type Question } from '@siqraft/core';

import type { UiBackend } from '../backend/types.js';
import { Icon } from '../components/Icon.js';
import { agentName } from '../history/model.js';
import { useT, type MessageKey } from '../i18n/index.js';
import ui from '../styles/ui.module.css';
import { AnswerList } from './AnswerList.js';
import { AnswerOptions } from './AnswerOptions.js';
import { CommitField } from './CommitField.js';
import { ContentEditor } from './ContentEditor.js';
import {
  answerContentItems,
  answerOptionsOf,
  answerTypeOf,
  questionContentItems,
  splitList,
  type AnswerType,
} from './helpers.js';
import { TypeParams } from './type-params/TypeParams.js';
import styles from './QuestionEditor.module.css';

export interface QuestionEditorProps {
  readonly question: Question;
  readonly breadcrumb: string;
  readonly issues: readonly Issue[];
  readonly backend: UiBackend;
  readonly docId: string;
  readonly agentChanged: boolean;
  readonly agentChangedAt: Date | null;
  readonly agentChangedBy: Author | null;
  readonly onVerify: () => void;
  readonly onApply: (call: OpCall, group?: string) => Promise<boolean>;
}

const QUESTION_TYPE_KEY: Record<string, MessageKey> = {
  '': 'typeNormal',
  stake: 'typeStake',
  stakeAll: 'typeStakeAll',
  secret: 'typeSecret',
  secretPublicPrice: 'typeSecretPublicPrice',
  secretNoQuestion: 'typeSecretNoQuestion',
  noRisk: 'typeNoRisk',
  forAll: 'typeForAll',
};

const ANSWER_TYPE_KEY: Record<AnswerType, MessageKey> = {
  text: 'answerTypeText',
  select: 'answerTypeSelect',
  number: 'answerTypeNumber',
  point: 'answerTypePoint',
};

/** The centre pane for one question: price, type, content, answers and info. */
export function QuestionEditor({
  question,
  breadcrumb,
  issues,
  backend,
  docId,
  agentChanged,
  agentChangedAt,
  agentChangedBy,
  onVerify,
  onApply,
}: QuestionEditorProps) {
  const { t, issueText, lang } = useT();
  const ref = { id: question.id };
  const group = (field: string): string => `q:${question.id}:${field}`;
  const agentTime =
    agentChangedAt === null
      ? null
      : agentChangedAt.toLocaleTimeString(lang === 'ru' ? 'ru-RU' : 'en-US', {
          hour: '2-digit',
          minute: '2-digit',
        });
  const agentLabel = agentChangedBy === null ? null : agentName(agentChangedBy);

  const content = questionContentItems(question);
  const answerContent = answerContentItems(question);
  const answerType = answerTypeOf(question);
  const options = answerOptionsOf(question);

  const setPrice = (value: string): void => {
    if (value === String(question.price)) {
      return;
    }
    const price = Number.parseInt(value, 10);
    if (!Number.isFinite(price) || price < -1) {
      return;
    }
    void onApply({ op: 'question.setPrice', params: { question: ref, price } }, group('price'));
  };

  const setType = (type: string): void => {
    if (type === question.type) {
      return;
    }
    void onApply({ op: 'question.setType', params: { question: ref, type } }, group('type'));
  };

  const setAnswerType = (type: AnswerType): void => {
    void onApply(
      { op: 'question.setAnswerType', params: { question: ref, answerType: type } },
      group('answerType'),
    );
  };

  const setOptions = (values: string[]): void => {
    void onApply(
      {
        op: 'question.setAnswerType',
        params: { question: ref, answerType: 'select', options: values },
      },
      group('answerOptions'),
    );
  };

  const setInfo = (
    field: 'comments' | 'showmanComments' | 'sources' | 'authors',
    value: string,
  ): void => {
    const patch =
      field === 'comments' || field === 'showmanComments'
        ? { [field]: value }
        : { [field]: splitList(value) };
    void onApply(
      { op: 'question.setInfo', params: { node: ref, ...patch } },
      group(`info:${field}`),
    );
  };

  return (
    <main className={styles.main} data-testid="question-editor">
      <div className={styles.head}>
        <div className={styles.title}>
          <Icon name="list" size={14} />
          {t('kindQuestion')}
          <span className={styles.dim}>{breadcrumb}</span>
          {agentChanged ? (
            <span className={styles.agentBadge} data-testid="question-agent-badge">
              {t('agentBadge')}
            </span>
          ) : null}
        </div>
        {agentChanged ? (
          <div className={styles.headActions}>
            <button
              type="button"
              className={ui.btnSmall}
              onClick={onVerify}
              title={t('agentVerifyTitle')}
              data-testid="agent-verify"
            >
              <Icon name="check" size={12} />
              {t('agentVerify')}
            </button>
          </div>
        ) : null}
      </div>

      <div className={styles.body}>
        {issues.length > 0 ? (
          <div className={styles.issues} data-testid="question-issues">
            <div className={styles.issuesHead}>{t('questionIssues')}</div>
            <ul className={styles.issueList}>
              {issues.map((issue, index) => (
                <li
                  key={`${issue.code}-${index}`}
                  className={
                    issue.severity === 'error'
                      ? `${styles.issue} ${styles.issueError}`
                      : `${styles.issue} ${styles.issueWarning}`
                  }
                >
                  <Icon name={issue.severity === 'error' ? 'alertCircle' : 'info'} size={12} />
                  <span>{issueText(issue)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className={ui.card}>
          <div className={styles.metabar}>
            <div className={styles.metabarField}>
              <label htmlFor="question-price">{t('price')}</label>
              <div className={styles.priceField}>
                <CommitField
                  value={String(question.price)}
                  type="number"
                  min={-1}
                  onCommit={setPrice}
                  inputClassName={styles.input}
                  id="question-price"
                  testId="question-price"
                  ariaLabel={t('price')}
                />
              </div>
            </div>
            <div className={styles.metabarField}>
              <label htmlFor="question-type">{t('questionType')}</label>
              <select
                id="question-type"
                className={styles.select}
                value={question.type}
                data-testid="question-type"
                onChange={(event) => setType(event.target.value)}
              >
                {QUESTION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(QUESTION_TYPE_KEY[type] ?? 'typeNormal')}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.metabarField}>
              <label htmlFor="answer-type">{t('answerType')}</label>
              <select
                id="answer-type"
                className={styles.select}
                value={answerType}
                data-testid="answer-type"
                onChange={(event) => setAnswerType(event.target.value as AnswerType)}
              >
                {(Object.keys(ANSWER_TYPE_KEY) as AnswerType[]).map((type) => (
                  <option key={type} value={type}>
                    {t(ANSWER_TYPE_KEY[type])}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <TypeParams question={question} issues={issues} onApply={onApply} />

        <ContentEditor
          param="question"
          questionId={question.id}
          items={content}
          backend={backend}
          docId={docId}
          onApply={onApply}
        />

        <div className={styles.grid2}>
          <AnswerList
            side="right"
            values={question.right}
            onCommit={(right) => {
              void onApply(
                { op: 'question.setAnswers', params: { question: ref, right } },
                group('answers:right'),
              );
            }}
          />
          <AnswerList
            side="wrong"
            values={question.wrong}
            onCommit={(wrong) => {
              void onApply(
                {
                  op: 'question.setAnswers',
                  params: { question: ref, right: question.right, wrong },
                },
                group('answers:wrong'),
              );
            }}
          />
        </div>

        {answerType === 'select' ? <AnswerOptions values={options} onCommit={setOptions} /> : null}

        <ContentEditor
          param="answer"
          questionId={question.id}
          items={answerContent}
          backend={backend}
          docId={docId}
          onApply={onApply}
          compactWhenEmpty
        />

        <div className={ui.card}>
          <div className={ui.cardHead}>
            {t('comment')} · {t('sources')} · {t('authors')}
          </div>
          <div className={ui.cardBody}>
            <div className={styles.grid3}>
              <div className={styles.field}>
                <label htmlFor="question-comment">{t('comment')}</label>
                <CommitField
                  value={question.info.comments}
                  multiline
                  autoGrow
                  rows={2}
                  onCommit={(value) => setInfo('comments', value)}
                  inputClassName={`${styles.textarea} ${styles.textareaGrow}`}
                  id="question-comment"
                  testId="question-comment"
                  ariaLabel={t('comment')}
                />
                <div className={styles.fieldHint}>{t('commentHint')}</div>
              </div>
              <div className={styles.field}>
                <label htmlFor="question-sources">{t('sources')}</label>
                <CommitField
                  value={question.info.sources.join(', ')}
                  onCommit={(value) => setInfo('sources', value)}
                  inputClassName={styles.input}
                  id="question-sources"
                  testId="question-sources"
                  ariaLabel={t('sources')}
                />
              </div>
              <div className={styles.field}>
                <label htmlFor="question-authors">{t('authors')}</label>
                <CommitField
                  value={question.info.authors.join(', ')}
                  onCommit={(value) => setInfo('authors', value)}
                  inputClassName={styles.input}
                  id="question-authors"
                  testId="question-authors"
                  ariaLabel={t('authors')}
                />
              </div>
            </div>
            <div className={`${styles.field} ${styles.fieldWide}`}>
              <label htmlFor="question-showman-comment">{t('showmanComment')}</label>
              <CommitField
                value={question.info.showmanComments}
                multiline
                autoGrow
                rows={2}
                onCommit={(value) => setInfo('showmanComments', value)}
                inputClassName={`${styles.textarea} ${styles.textareaGrow}`}
                id="question-showman-comment"
                testId="question-showman-comment"
                ariaLabel={t('showmanComment')}
              />
              <div className={styles.fieldHint}>{t('showmanCommentHint')}</div>
            </div>
          </div>
        </div>

        {agentChanged ? (
          <div className={styles.agentNotice} role="note" data-testid="agent-notice">
            <Icon name="sparkle" size={13} />
            <span>
              {agentTime === null || agentLabel === null
                ? t('agentUnverifiedBy', { name: agentLabel ?? t('agent') })
                : t('agentUnverified', { time: agentTime, name: agentLabel })}
            </span>
          </div>
        ) : null}
      </div>
    </main>
  );
}
