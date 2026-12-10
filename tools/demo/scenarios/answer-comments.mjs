/**
 * UC2: the agent writes a short historical comment to every answer of the
 * selected theme.
 *
 * The seed has one round «Достопримечательности» with five questions and no
 * comments. The theme is selected before the prompt, so the chat knows the
 * scope and the agent fills all five questions in one editing group. The
 * finale walks the five questions quickly and stops on the first one with the
 * comment visible in the editor.
 */
export default {
  name: 'answer-comments',
  seed: 'seed-prague.json',
  packageName: 'Квиз про Прагу',
  gif: 'docs/media/usecases/answer-comments.gif',
  artifacts: 'Artifacts/UC2',
  videoName: 'answer-comments.mp4',
  // The agent may research every answer on the web; compress that wait hard so
  // the GIF stays inside 12–20 s. The montage keeps typing and the finale at
  // normal speed.
  speed: 12,
  fps: 12,
  maxGifBytes: 3_000_000,
  maxGifSeconds: 20,
  timeoutMs: 420_000,
  cardsForFrame: 3,
  prompt:
    'Добавь ко всем ответам этой темы короткие интересные комментарии с исторической справкой и впиши их в поле «Комментарий», чтобы ответы звучали полнее',

  async setup(ctx) {
    // The theme owns all five questions; the chat prompt refers to «этой темы».
    await ctx.clickTestId('tree-theme-r1.t1');
    await ctx.sleep(800);
  },

  async progress(ctx) {
    // Live document check: every question of the theme has a non-empty comment.
    const result = await ctx.query({
      query: 'node.get',
      params: { node: { path: 'r1.t1' } },
    });
    const questions = result?.node?.questions ?? [];
    return (
      questions.length === 5 &&
      questions.every(
        (question) =>
          typeof question.info?.comments === 'string' && question.info.comments.trim() !== '',
      )
    );
  },

  async finale(ctx) {
    const comment = ctx.page.locator('[data-testid="question-comment"]');
    // A quick pass over all five questions shows that every question got a
    // comment; no per-question pause is long enough to be a separate scene.
    for (let index = 1; index <= 5; index += 1) {
      await ctx.clickTestId(`tree-question-r1.t1.q${index}`);
      await ctx.sleep(260);
      await comment.scrollIntoViewIfNeeded();
      await ctx.sleep(220);
      if (index === 1) await ctx.frame('06-final');
    }

    // Final frame: the first question with its historical comment in view.
    await ctx.clickTestId('tree-question-r1.t1.q1');
    await ctx.sleep(320);
    await comment.scrollIntoViewIfNeeded();
    await ctx.sleep(280);
    const editor = await ctx.editorText();
    ctx.log(`editor after pass: ${editor.slice(0, 100).replace(/\n/g, ' | ')}`);

    await ctx.saveDocument();
    await ctx.frame('07-saved');
    await ctx.sleep(1900);
  },
};
