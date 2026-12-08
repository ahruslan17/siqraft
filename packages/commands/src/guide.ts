/**
 * The editor guide is code, not a file beside the build. `tsc` does not copy
 * markdown, and the packaged `dist` must carry the guide in every build.
 * The MCP `siqraft://guide` resource, the `get_guide` tool, `siqraft guide`
 * and every MCP command help return exactly this text.
 */
export const GUIDE_TEXT = `# Siqraft package guide

This server edits one SIGame \`.siq\` package through the same command registry
as the \`siqraft\` CLI. Each command has a CLI name (\`question set-price\`) and
an MCP tool name (\`question_set_price\`). Reads are side-effect free; mutations
answer with \`changed\` and \`created\` nodes as \`{id, path}\`.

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
- round: \`r1\`; the final round also answers to \`final\`
- theme: \`r1.t2\`
- question: \`r1.t2.q3\`

Paths are 1-based, as in SIGame. Positions in parameters (\`at\` in
\`round_add\`, \`theme_add\`, \`question_add\`, moves) are also **1-based**.
Tool results always return both \`id\` and \`path\` for changed and created nodes.
Prefer \`path\` in follow-up calls: it is human-readable and survives in logs.

## Tools

Every command from the registry is available here under its snake_case name.
The most useful ones:

- \`get_guide\` (and \`guide\`) — this text. The resource \`siqraft://guide\`
  returns the same text.
- \`help\` — command list and parameter schemas; pass a command name for one.
- \`tree\` — package tree, up to three levels, optionally under one node.
- \`show\` — one node in full by path or \`#id\`.
- \`search\` — find text in questions, answers, theme names and comments.
- \`info\`, \`stats\` — package metadata, counts, price and type statistics.
- \`media_list\`, \`media_add\`, \`media_rename\`, \`media_remove\`, \`media_get\` —
  media files. \`media_add\` takes a local path or an http(s) URL as \`source\`.
- \`round_add\`, \`round_rename\`, \`round_move\`, \`round_remove\`, \`round_set_type\`,
  \`round_set_info\` — rounds.
- \`theme_add\`, \`theme_rename\`, \`theme_move\`, \`theme_duplicate\`, \`theme_remove\`,
  \`theme_set_info\` — themes.
- \`question_add\`, \`question_duplicate\`, \`question_move\`, \`question_remove\` —
  questions.
- \`question_set_price\`, \`question_set_type\`, \`question_set_text\`,
  \`question_set_content\`, \`question_set_answer_content\`,
  \`question_set_answers\`, \`question_set_answer_type\`, \`question_set_info\` —
  question fields.
- \`package_set\`, \`package_set_info\` — package metadata.
- \`apply\` — a native \`steps\` array (the CLI also takes a JSON script file or
  \`--steps '<json>'\`), atomic: one failure changes nothing. Name a created node
  with \`as\` and refer to it later as \`$name\` (for example \`$theme\` or
  \`$theme.q1\`).

  \`\`\`json
  [{ "cmd": "theme_add", "args": { "round": "r1", "name": "Блиц" }, "as": "theme" },
   { "cmd": "question_add", "args": { "theme": "$theme", "price": 100, "text": "…", "answers": ["…"] } }]
  \`\`\`
- \`history\`, \`undo\`, \`redo\`, \`revert\` — the journal of a live document.
  In file mode these answer \`history.fileMode\`.
- \`validate\` — every validator issue with a stable code, message and document
  path. Errors block \`save\`.
- \`save\` — write the document. In a live session the app asks the user to
  confirm; pass \`allowErrors\` only with that consent.

The raw \`op\` command is CLI-only and is not an MCP tool.

Every mutation returns \`structuredContent\`:

\`\`\`json
{ "changed": [{ "path": "r1.t1.q1", "id": "n8" }], "created": { "path": "r1.t1.q1", "id": "n8" }, "issues": [] }
\`\`\`

\`issues\` contains only **new** problems introduced by that call, so you see
immediately what broke. \`created\` is absent when nothing was created.
\`apply\` adds a \`steps\` array in request order.

Failures come back as a tool result with \`isError: true\` and a body
\`{code, message, hint, see}\`. The \`hint\` says what to do next; \`see\` names
the help command. For a missing node the error also lists the nearest existing
paths. Protocol failures (unknown tool, malformed request) are JSON-RPC errors.

## Content items

\`question_set_content\` and \`question_set_answer_content\` take native
\`items\` in document order:

\`\`\`json
[{ "type": "text", "value": "Look at the picture." },
 { "type": "image", "value": "picture.png" },
 { "type": "image", "value": "https://example.com/pic.png", "external": true }]
\`\`\`

- Types: \`text\`, \`image\`, \`audio\`, \`video\`, \`html\`.
- \`external: true\` means the value is a URL; otherwise a non-text value must
  name a media file that already exists in the package.
- An empty list removes the content.

## Media

Media rules:

- Categories: \`Images\` (jpg, jpeg, png, gif, webp, avif), \`Audio\` (mp3, opus),
  \`Video\` (mp4), \`Html\` (html).
- Recommended maxima: images 1 MB, audio 5 MB, video 10 MB, html 10 MB.
- Names are sanitized and uniquified inside the category; the stored name is
  returned in \`created\`.
- \`media_remove\` refuses while a node references the file unless \`force\` is
  true, and forced removal leaves dangling references for the validator.

## Question types and parameters

The default type is \`simple\` (normal question). Other human names:

- \`stake\` — the player chooses the stake.
- \`stake-all\` — the player stakes everything.
- \`secret\` — a secret question with a hidden price.
- \`secret-public-price\` — secret question with an open price.
- \`secret-no-question\` — secret question without question text.
- \`no-risk\` — wrong answers do not lose points.
- \`for-all\` — every player answers.

In the final round each theme has exactly **one** question, as in SIGame; extra
questions are not played and \`validate\` reports \`final.extraQuestions\`.

\`question_set_type\` takes the human name plus its parameters: \`themeName\`,
\`min\`/\`max\`/\`step\`, \`selectionMode\`, \`completionMode\`,
\`stakeVisibility\`. Read the current question with \`show\` first.
\`question_set_content\` and \`question_set_answers\` change text and answers;
\`question_set_price\` changes the price.

## Writing good questions for “Svoya Igra”

- Standard round prices usually run from 100 to 500 and grow with difficulty:
  easier questions cost less, harder ones more.
- Do not repeat a price inside one theme; \`stats\` shows duplicates.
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
2. Call \`tree\` (or read the resource \`siqraft://package/tree\`) to see ids and
   paths.
3. Call \`show\` for the node you are about to change.
4. Apply one command, or one \`apply\` call with inline \`steps\` for a batch of
   edits. Read \`changed\`, \`created\`, \`steps\` and \`issues\` in the response.
5. Use \`history\` and \`revert\` to inspect or roll back a live document.
6. Call \`validate\` when the change is done.
7. Call \`save\` only when the user asks to write the file.

In file mode every mutation writes the file atomically, as in the CLI. In a
live session the document belongs to the user; the app asks for permission
before \`save\`.

## Prompts

Prepared task templates: \`generate_theme\`, \`check_facts\`, \`find_duplicates\`,
\`balance_prices\`, \`import_from_text\`. They describe a task; you still make the
changes through the tools above.
`;
