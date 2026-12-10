/**
 * README demo: a filled Prague quiz, the agent builds a new theme about the
 * Prague metro. Same flow as the original `tools/demo` recording.
 */
export default {
  name: 'readme',
  seed: 'seed-prague.json',
  packageName: 'Квиз про Прагу',
  gif: 'docs/media/demo.gif',
  artifacts: 'Artifacts/DEMO',
  videoName: 'demo.mp4',
  speed: 3,
  fps: 13,
  maxGifBytes: 6_000_000,
  maxGifSeconds: 35,
  timeoutMs: 240_000,
  cardsForFrame: 3,
  prompt: 'Сделай тему про пражское метро на 5 вопросов',

  async setup(ctx) {
    // The cursor picks the round in the tree.
    await ctx.clickTestId('tree-round-r1');
    await ctx.sleep(700);
  },

  async progress(ctx) {
    return (await ctx.treeText()).includes('Пражское метро');
  },

  async finale(ctx) {
    // Open the first question of the generated theme.
    await ctx.clickTestId('tree-question-r1.t2.q1');
    await ctx.sleep(900);
    await ctx.frame('06-final');
    const editor = await ctx.editorText();
    ctx.log(`editor after click: ${editor.slice(0, 60).replace(/\n/g, ' | ')}`);

    await ctx.saveDocument();
    await ctx.scrollChatToEnd();
    await ctx.frame('07-saved');
    await ctx.sleep(2500);
  },
};
