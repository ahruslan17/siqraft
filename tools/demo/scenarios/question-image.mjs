/**
 * UC1: the agent finds a picture on the web for an existing question and puts
 * it into the question content.
 *
 * The seed has one round «Достопримечательности» with five questions; question
 * 200 is about the Charles Bridge. The question is selected before the prompt,
 * so the chat knows the node and the editor shows the result live.
 */
export default {
  name: 'question-image',
  seed: 'seed-prague.json',
  packageName: 'Квиз про Прагу',
  gif: 'docs/media/usecases/question-image.gif',
  artifacts: 'Artifacts/UC1',
  videoName: 'question-image.mp4',
  // A web search plus a download take much longer than a theme generation;
  // compress the wait harder so the GIF stays inside 12–20 s.
  speed: 6,
  fps: 12,
  maxGifBytes: 3_000_000,
  maxGifSeconds: 20,
  timeoutMs: 360_000,
  cardsForFrame: 3,
  prompt:
    'Найди в интернете подходящую картинку к вопросу про Карлов мост и добавь её в содержимое вопроса',

  async setup(ctx) {
    // The question itself: «На каком мосту стоит статуя Яна Непомуцкого…» (200).
    await ctx.clickTestId('tree-question-r1.t1.q2');
    await ctx.sleep(800);
  },

  async progress(ctx) {
    return ctx.editorImageLoaded();
  },

  async finale(ctx) {
    // The question stays selected; scroll its content into view and show the
    // picture in the editor.
    await ctx.clickTestId('tree-question-r1.t1.q2');
    await ctx.sleep(700);
    await ctx.showEditorImage();
    await ctx.frame('06-final');
    const editor = await ctx.editorText();
    ctx.log(`editor after click: ${editor.slice(0, 80).replace(/\n/g, ' | ')}`);

    await ctx.saveDocument();
    await ctx.frame('07-saved');
    await ctx.sleep(2000);
  },
};
