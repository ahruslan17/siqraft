import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { OpCall, Question } from '@siqraft/core';

import type { UiBackend } from '../backend/types.js';
import { NodeEditorPlaceholder } from '../components/NodeEditorPlaceholder.js';
import { findQuestionContext, questionBreadcrumb } from '../lib/breadcrumb.js';
import type { DocStore } from '../store/store.js';
import { selectedNode } from '../store/store.js';
import { QuestionEditor } from './QuestionEditor.js';
import { StructureEditor } from './StructureEditor.js';
import styles from './EditorPane.module.css';

interface LoadedQuestion {
  readonly question: Question;
  readonly seq: number;
}

export interface EditorPaneProps {
  readonly store: DocStore;
  readonly backend: UiBackend;
}

/**
 * The centre pane: the question editor for question nodes and the package,
 * round and theme editors (D08) for structure nodes. This is the only place
 * App connects the editor to the document store.
 */
export function EditorPane({ store, backend }: EditorPaneProps) {
  const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store]);
  const getState = useCallback(() => store.getState(), [store]);
  const state = useSyncExternalStore(subscribe, getState);
  const selected = selectedNode(state);
  const context =
    state.snapshot !== null && state.selectedId !== null
      ? findQuestionContext(state.snapshot, state.selectedId)
      : null;
  const [loaded, setLoaded] = useState<LoadedQuestion | null>(null);

  useEffect(() => {
    if (state.docId === null || state.selectedId === null) {
      setLoaded(null);
      return;
    }
    let cancelled = false;
    const seq = state.seq;
    void store
      .nodeGet(state.selectedId)
      .then((result) => {
        if (cancelled || result === null || result.kind !== 'question') {
          return;
        }
        setLoaded({ question: result.node, seq });
      })
      .catch(() => {
        // The mirrored snapshot below still provides the node.
      });
    return () => {
      cancelled = true;
    };
  }, [store, state.docId, state.selectedId, state.seq]);

  if (selected !== null && selected.kind !== 'question') {
    if (state.snapshot === null) {
      return <NodeEditorPlaceholder node={selected} />;
    }
    return (
      <StructureEditor
        store={store}
        backend={backend}
        docId={state.docId ?? ''}
        pkg={state.snapshot}
        selected={selected}
      />
    );
  }

  const question =
    loaded !== null && loaded.seq === state.seq ? loaded.question : context?.question;
  if (question === null || question === undefined || context === null) {
    return <NodeEditorPlaceholder node={selected} />;
  }

  const issues = state.issues.filter(
    (issue) =>
      issue.nodeId === state.selectedId ||
      (issue.nodeId === undefined && context.path !== '' && issue.path === context.path),
  );

  const agentMark = state.agentMarks.get(question.id) ?? null;

  const onApply = (call: OpCall, group?: string): Promise<boolean> => store.apply(call, group);

  return (
    <div className={styles.pane}>
      <QuestionEditor
        key={question.id}
        question={question}
        breadcrumb={questionBreadcrumb(context)}
        issues={issues}
        backend={backend}
        docId={state.docId ?? ''}
        agentChanged={agentMark !== null}
        agentChangedAt={agentMark?.at ?? null}
        agentChangedBy={agentMark?.by ?? null}
        onVerify={() => store.verifyAgentChanges(question.id)}
        onApply={onApply}
      />
    </div>
  );
}
