/**
 * The editor guide is code, not a file beside the build. `tsc` does not copy
 * markdown, and the packaged `dist` must carry the guide in every build.
 * The MCP `siqraft://guide` resource, the `get_guide` tool and `siqraft guide`
 * all return exactly this text.
 */
export const GUIDE_TEXT = `# Siqraft package guide

This server edits one SIGame \`.siq\` package. Every change goes through an
operation from the core registry; reads go through queries. The package lives
in memory while the server runs. Only the \`save\` tool writes the file.

## Package structure

\`\`\`
package
  rounds[]      (rounds are numbered r1, r2, …)
    themes[]    (themes are numbered t1, t2, … inside a round)
      questions[] (questions are numbered q1, q2, … inside a theme)
\`\`\`

A package has metadata (\`name\`, \`authors\`, \`sources\`, \`difficulty\`, \`tags\`,
\`logo\`, \`language\`), media files in four categories (\`Images\`, \`Audio\`,
\`Video\`, \`Html\`), and \`global\` data with authors and sources.

## Addressing

Every node has both an \`id\` (\`n12\`, stable while the document is open) and a
canonical path:

- package: \`""\` (empty string) or \`pkg\`
- round: \`r1\`
- theme: \`r1.t2\`
- question: \`r1.t2.q3\`

Indices in paths are 1-based, as in SIGame. Indices in tool parameters
(\`index\` in \`round.add\`, \`theme.add\`, \`question.add\`, moves) are **0-based**.
Tool results always return both \`id\` and \`path\` for changed and created nodes.
Prefer \`path\` in follow-up calls: it is human-readable and survives in logs.

## Tools

- \`op_<operation>\` — one mutation from the operations registry. For example
  \`op_round_add\`, \`op_theme_add\`, \`op_question_add\`, \`op_question_setPrice\`,
  \`op_media_add\`, \`op_batch\`. The schema is the operation's own schema.
  Descriptions end with “Changes the open package.”
- \`op_batch\` — applies several operations atomically in order. If one fails,
  nothing changes.
- \`get_guide\` — this guide as a tool result. Same text as the resource
  \`siqraft://guide\`.
- \`get_tree\` — package tree, up to three levels, optionally under one node.
- \`get_node\` — one node in full. For the package it returns metadata only.
- \`search\` — find text in questions, answers, theme names and comments.
- \`get_media\` — media files with sizes and the nodes that use them.
- \`get_stats\` — price, type, media and text statistics.
- \`get_package_info\` — package metadata and counts.
- \`validate\` — all validator issues with stable codes, English messages and
  document paths. Errors block \`save\`.
- \`save\` — writes the \`.siq\` file. Validation errors stop the write unless
  \`force\` is true.

Every mutation returns \`structuredContent\`:

\`\`\`json
{ "changed": [{ "path": "r1.t1.q1", "id": "n8" }], "created": { "path": "r1.t1.q1", "id": "n8" }, "issues": [] }
\`\`\`

\`issues\` contains only **new** errors introduced by that call, so you see
immediately what broke. \`created\` is absent when the operation creates nothing.

Business-rule failures come back as a tool result with \`isError: true\` and a
\`code\`, for example \`op.invalidParams\`, \`media.notFound\`, \`node.notFound\`.
Protocol failures (unknown tool, malformed request) are JSON-RPC errors.

## Media

\`op_media_add\` takes a \`path\` to a file instead of bytes. The server reads the
file and stores it. Rules:

- Categories: \`Images\` (jpg, jpeg, png, gif, webp, avif), \`Audio\` (mp3, opus),
  \`Video\` (mp4), \`Html\` (html).
- Recommended maxima: images 1 MB, audio 5 MB, video 10 MB, html 10 MB.
- Names are sanitized and uniquified inside the category; the stored name is
  returned in \`created\`.
- Use \`op_media_remove\` carefully: it refuses while a node references the file
  unless \`force\` is true, and forced removal leaves dangling references for the
  validator.

## Question types and parameters

Default question type is the empty string \`""\` (normal question). Other types:

- \`stake\` — the player chooses the stake.
- \`stakeAll\` — the player stakes everything.
- \`secret\` — a secret question with a hidden price.
- \`secretPublicPrice\` — secret question with an open price.
- \`secretNoQuestion\` — secret question without question text.
- \`noRisk\` — wrong answers do not lose points.
- \`forAll\` — every player answers.

\`op_question_setType\` takes only \`type\`. Type-specific parameters are set with
\`op_question_setTypeParams\`: \`theme\`, \`price\`, \`selectionMode\`,
\`completionMode\`, \`stakeVisibility\`. Read that tool's schema and the current
question with \`get_node\` before changing a special question.
\`op_question_setContent\` and \`op_question_setAnswers\` change text and answers.
\`op_question_setPrice\` changes the price.

## Writing good questions for “Svoya Igra”

- Standard round prices usually run from 100 to 500 and grow with difficulty:
  easier questions cost less, harder ones more.
- Do not repeat a price inside one theme; \`get_stats\` shows duplicates.
- One question, one right answer. Put alternative spellings into the right
  answers list only if they are truly equivalent.
- Avoid ambiguity: the answer must be checkable from the question text alone.
- Every factual claim needs a source; add it to \`info.sources\` of the question
  or the package.
- Keep question text short enough to read on screen (validator warns above
  about 350 characters).
- Empty slots (\`price\` -1) are allowed in the model but are not played.

## Recommended workflow

1. Call \`get_guide\` (or read the resource \`siqraft://guide\`) once for the rules.
2. Call \`get_tree\` (or read the resource \`siqraft://package/tree\`) to see ids
   and paths.
3. Call \`get_node\` for the node you are about to change.
4. Apply one \`op_*\` call, or a small \`op_batch\`. Read \`issues\` in the response.
5. Call \`validate\` when the change is done.
6. Call \`save\` only when the user asks to write the file. Without \`save\`,
   changes stay in memory and are lost when the server stops.

The file is never written implicitly. In a live UI session there is no \`save\`
tool at all: the user owns the file.

## Prompts

Prepared task templates: \`generate_theme\`, \`check_facts\`, \`find_duplicates\`,
\`balance_prices\`, \`import_from_text\`. They describe a task; you still make the
changes through the tools above.
`;
