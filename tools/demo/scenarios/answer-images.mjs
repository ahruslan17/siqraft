/**
 * UC3: the agent finds a picture on the web for every answer of the selected
 * theme and puts it into the answer content (what SIGame shows after the
 * answer).
 *
 * The seed is the five landmarks of `seed-prague.json`; every answer is a
 * concrete building or place, so a matching photo exists on the web. The theme
 * is selected before the prompt, so the chat knows the scope. The finale walks
 * the five questions and stops on the first one with its answer picture in the
 * editor.
 */
export default {
  name: 'answer-images',
  seed: 'seed-prague.json',
  packageName: 'Квиз про Прагу',
  gif: 'docs/media/usecases/answer-images.gif',
  artifacts: 'Artifacts/UC3',
  videoName: 'answer-images.mp4',
  // Five searches, page fetches and downloads take several minutes; compress
  // that wait ~90x so the GIF stays inside 12–20 s. Typing and the finale stay
  // at normal speed.
  speed: 90,
  fps: 12,
  maxGifBytes: 3_000_000,
  maxGifSeconds: 20,
  timeoutMs: 900_000,
  cardsForFrame: 3,
  prompt:
    'Найди в интернете картинки для ответов этой темы и вставь их после ответа — по одной в «Содержимое ответа» каждого вопроса',

  async setup(ctx) {
    // The theme owns all five questions; the prompt refers to «этой темы».
    await ctx.clickTestId('tree-theme-r1.t1');
    await ctx.sleep(800);
  },

  async progress(ctx) {
    // Live document check: every question of the theme has exactly one image
    // in its answer content.
    const result = await ctx.query({
      query: 'node.get',
      params: { node: { path: 'r1.t1' } },
    });
    const questions = result?.node?.questions ?? [];
    return (
      questions.length === 5 &&
      questions.every((question) => {
        const answer = question.params?.find((param) => param.name === 'answer');
        if (answer?.kind !== 'content') return false;
        const images = answer.items.filter((item) => item.type === 'image' && item.isRef);
        return images.length === 1;
      })
    );
  },

  async finale(ctx) {
    // The answer content editor prefixes its media previews with
    // `answer-content-media-` (the question body uses `content-media-`).
    const answerImage = () =>
      ctx.page
        .locator('[data-testid="editor-pane"] img[data-testid^="answer-content-media-"]')
        .first();

    // A quick pass over all five questions shows that every answer got its own
    // picture; the first question then stays open for the saved final frame.
    // Short dwells keep the normal-speed finale inside the GIF budget.
    for (let index = 1; index <= 5; index += 1) {
      await ctx.clickTestId(`tree-question-r1.t1.q${index}`);
      await ctx.sleep(180);
      await answerImage().scrollIntoViewIfNeeded();
      await ctx.sleep(120);
      if (index === 1) await ctx.frame('06-final');
    }

    await ctx.clickTestId('tree-question-r1.t1.q1');
    await ctx.sleep(200);
    await answerImage().scrollIntoViewIfNeeded();
    // Wait for the blob to decode so the frame shows the picture, not a loader.
    await ctx.page
      .waitForFunction(
        () =>
          [...document.querySelectorAll('img[data-testid^="answer-content-media-"]')].some(
            (image) => image.complete && image.naturalWidth > 0,
          ),
        undefined,
        { timeout: 10_000 },
      )
      .catch(() => {});
    await ctx.sleep(300);
    const editor = await ctx.editorText();
    ctx.log(`editor after pass: ${editor.slice(0, 100).replace(/\n/g, ' | ')}`);

    await ctx.saveDocument();
    await ctx.frame('07-saved');
    await ctx.sleep(2000);
  },
};
