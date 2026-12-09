import {
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  Doc,
  writePackage,
  type CreatedRef,
} from '@siqraft/core';

/**
 * X18: a package whose first question shows text, an image and a sound in the
 * `answer` content parameter (what SIGame reveals after the answer). The second
 * question has no answer content, so the compact empty state is reachable
 * without another fixture.
 */

export const ANSWER_IMAGE = 'answer-prague.png';
export const ANSWER_AUDIO = 'answer-vltava.mp3';
export const EMPTY_QUESTION_TEXT = 'Какой мост в Праге украшают тридцать статуй?';

// 96×64 gradient PNG: large enough for a readable answer preview.
const IMAGE_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAYAAADlNHIOAAAZ50lEQVR42u3c4UsCgOPf+f0l+w9GREQRERFRRESE0znnPOd0nuc8z+k5zznn6ZyTCCkiIkKMkIiIQkIiooiIiCgi+n+615N72O/p3YPvg9c/8Hk///yzf/7P/8XvP/x/55/9Y4R/BPhHgP/Xv1jv/k4wyRTTzDDLHPMssMgSy6ywyhrrbLDJFgGChAgTIUqMOAmSpEiTIUuOPAWKlChToUqNOg2atGjTocs2O/TYZY99DjjkiGP6DDjhlCFnnHPBJVdcM+KGMbfccc8DjzzxzAuvvPHOB5988c0PfwfY+J+/E0wyxTQzzDLHPAssssQyK6yyxjobbLJFgCAhwkSIEiNOgiQp0mTIkiNPgSIlylSoUqNOgyYt2nToss0OPXbZY58DDjnimD4DTjhlyBnnXHDJFdeMuGHMLXfc88AjTzzzwitvvPPBJ19888PfATY7vxNMMsU0M8wyxzwLLLLEMiusssY6G2yyRYAgIcJEiBIjToIkKdJkyJIjT4EiJcpUqFKjToMmLdp06LLNDj122WOfAw454pg+A044ZcgZ51xwyRXXjLhhzC133PPAI08888Irb7zzwSdffPPD3wG2/sfvBJNMMc0Ms8wxzwKLLLHMCqussc4Gm2wRIEiIMBGixIiTIEmKNBmy5MhToEiJMhWq1KjToEmLNh26bLNDj1322OeAQ444ps+AE04ZcsY5F1xyxTUjbhhzyx33PPDIE8+88Mob73zwyRff/PB3gED7d4JJpphmhlnmmGeBRZZYZoVV1lhng022CBAkRJgIUWLESZAkRZoMWXLkKVCkRJkKVWrUadCkRZsOXbbZoccue+xzwCFHHNNnwAmnDDnjnAsuueKaETeMueWOex545IlnXnjljXc++OSLb374O0Dwv/9OMMkU08wwyxzzLLDIEsussMoa62ywyRYBgoQIEyFKjDgJkqRIkyFLjjwFipQoU6FKjToNmrRo06HLNjv02GWPfQ445Ihj+gw44ZQhZ5xzwSVXXDPihjG33HHPA4888cwLr7zxzgeffPHND38HCLV+J5hkimlmmGWOeRZYZIllVlhljXU22GSLAEFChIkQJUacBElSpMmQJUeeAkVKlKlQpUadBk1atOnQZZsdeuyyxz4HHHLEMX0GnHDKkDPOueCSK64ZccOYW+6454FHnnjmhVfeeOeDT7745oe/A4SbvxNMMsU0M8wyxzwLLLLEMiusssY6G2yyRYAgIcJEiBIjToIkKdJkyJIjT4EiJcpUqFKjToMmLdp06LLNDj122WOfAw454pg+A044ZcgZ51xwyRXXjLhhzC133PPAI08888Irb7zzwSdffPPD3wEi//fvBJNMMc0Ms8wxzwKLLLHMCqussc4Gm2wRIEiIMBGixIiTIEmKNBmy5MhToEiJMhWq1KjToEmLNh26bLNDj1322OeAQ444ps+AE04ZcsY5F1xyxTUjbhhzyx33PPDIE8+88Mob73zwyRff/PB3gGjjd4JJpphmhlnmmGeBRZZYZoVV1lhng022CBAkRJgIUWLESZAkRZoMWXLkKVCkRJkKVWrUadCkRZsOXbbZoccue+xzwCFHHNNnwAmnDDnjnAsuueKaETeMueWOex545IlnXnjljXc++OSLb374O0Dsv/1OMMkU08wwyxzzLLDIEsussMoa62ywyRYBgoQIEyFKjDgJkqRIkyFLjjwFipQoU6FKjToNmrRo06HLNjv02GWPfQ445Ihj+gw44ZQhZ5xzwSVXXDPihjG33HHPA4888cwLr7zxzgeffPHND38HiNd/J5hkimlmmGWOeRZYZIllVlhljXU22GSLAEFChIkQJUacBElSpMmQJUeeAkVKlKlQpUadBk1atOnQZZsdeuyyxz4HHHLEMX0GnHDKkDPOueCSK64ZccOYW+6454FHnnjmhVfeeOeDT7745oe/AyT+6+8Ek0wxzQyzzDHPAossscwKq6yxzgabbBEgSIgwEaLEiJMgSYo0GbLkyFOgSIkyFarUqNOgSYs2Hbpss0OPXfbY54BDjjimz4ATThlyxjkXXHLFNSNuGHPLHfc88MgTz7zwyhvvfPDJF9/88HeApABMMsU0M8wyxzwLLLLEMiusssY6G2yyRYAgIcJEiBIjToIkKdJkyJIjT4EiJcpUqFKjToMmLdp06LLNDj122WOfAw454pg+A044ZcgZ51xwyRXXjLhhzC133PPAI08888Irb7zzwSdffPOT/KcCpGq/E0wyxTQzzDLHPAssssQyK6yyxjobbLJFgCAhwkSIEiNOgiQp0mTIkiNPgSIlylSoUqNOgyYt2nToss0OPXbZY58DDjnimD4DTjhlyBnnXHDJFdeMuGHMLXfc88AjTzzzwitvvPPBJ19888PfAdL/5XeCSaaYZoZZ5phngUWWWGaFVdZYZ4NNtggQJESYCFFixEmQJEWaDFly5ClQpESZClVq1GnQpEWbDl222aHHLnvsc8AhRxzTZ8AJpww545wLLrnimhE3jLnljnseeOSJZ1545Y13Pvjki29++DtApvo7wSRTTDPDLHPMs8AiSyyzwiprrLPBJlsECBIiTIQoMeIkSJIiTYYsOfIUKFKiTIUqNeo0aNKiTYcu2+zQY5c99jngkCOO6TPghFOGnHHOBZdccc2IG8bccsc9DzzyxDMvvPLGOx988sU3P/wdIPt//U4wyRTTzDDLHPMssMgSy6ywyhrrbLDJFgGChAgTIUqMOAmSpEiTIUuOPAWKlChToUqNOg2atGjTocs2O/TYZY99DjjkiGP6DDjhlCFnnHPBJVdcM+KGMbfccc8DjzzxzAuvvPHOB5988c0PfwfIVX4nmGSKaWaYZY55FlhkiWVWWGWNdTbYZIsAQUKEiRAlRpwESVKkyZAlR54CRUqUqVClRp0GTVq06dBlmx167LLHPgcccsQxfQaccMqQM8654JIrrhlxw5hb7rjngUeeeOaFV95454NPvvjmh78D5P/z7wSTTDHNDLPMMc8CiyyxzAqrrLHOBptsESBIiDARosSIkyBJijQZsuTIU6BIiTIVqtSo06BJizYdumyzQ49d9tjngEOOOKbPgBNOGXLGORdccsU1I24Yc8sd9zzwyBPPvPDKG+988MkX3/zwd4BC+XeCSaaYZoZZ5phngUWWWGaFVdZYZ4NNtggQJESYCFFixEmQJEWaDFly5ClQpESZClVq1GnQpEWbDl222aHHLnvsc8AhRxzTZ8AJpww545wLLrnimhE3jLnljnseeOSJZ1545Y13Pvjki29++DtA8f/8nWCSKaaZYZY55llgkSWWWWGVNdbZYJMtAgQJESZClBhxEiRJkSZDlhx5ChQpUaZClRp1GjRp0aZDl2126LHLHvsccMgRx/QZcMIpQ84454JLrrhmxA1jbrnjngceeeKZF155450PPvnimx/+DlAq/U4wyRTTzDDLHPMssMgSy6ywyhrrbLDJFgGChAgTIUqMOAmSpEiTIUuOPAWKlChToUqNOg2atGjTocs2O/TYZY99DjjkiGP6DDjhlCFnnHPBJVdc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';

// 0.4 s 440 Hz mono MP3 (the page must decode it to show <audio> controls).
const AUDIO_BASE64 =
  'SUQzBAAAAAAAIlRTU0UAAAAOAAADTGF2ZjYyLjMuMTAwAAAAAAAAAAAAAAD/83DAAAAAAAAAAAAASW5mbwAAAA8AAAASAAAIDwAjIyMjIzAwMDAwMD09PT09SkpKSkpKV1dXV1dkZGRkZGRxcXFxcX5+fn5+fouLi4uLmJiYmJiYpaWlpaWlsrKysrK/v7+/v7/MzMzMzNnZ2dnZ2ebm5ubm8vLy8vLy//////8AAAAATGF2YzYyLjExAAAAAAAAAAAAAAAAJAPMAAAAAAAACA96yDksAAAAAAAAAAAAAAAAAP/zQMQAEzBihD9PGAAL1tu2CHmmaZpmmh7mwIYQcQsB3AIwDsFWOM62d48ePHjwEATB8Hwf5zg/4YlPfynn+U8/ynv6OCAPg+8HwcBAMKDAPg/LgQEOD79HvYJIASDDCYK0VAPkyEyq//NCxA4X6WZwC5yAAFYw9f1ADQhSJh4ZM7BvcQGHxAEjIeBBnkTLChZKFhoWg/ikhKQhb8ho5oypNf45wyxMkVID/5kXi8Yl0upf/5eLyJdLoNBX/gqIgqCoiPHf/0I6tKazGha67JIA//NAxAoUcFosVd4AABGBKBYYF4ohg2h5GH6CwYXI8hlhkrH/CuyZcBFpEOYYCoBhgagfBAF5gEABl3mlsl5VX7Lf3yX/qbT9f//V+nV/uV1/0/ZNojeyKqP/etwUYw0q0WtJhGAKABb/80LEExHASiRU5/RAakMNCBqkeBN7IqK2FmuYqi16Hu1NULvo/4up/8qpi2vV5Xy9tDmLSx9ird1hKil34t2vm/3q7NLZMCJDOgqADF/TACgAMwEMA4OcjOLTuQgONUImgwqWCAiipXf/80DEKBVxVhAA/spk0/R7Xpe6vv1yDiNZ+7fTrhqL8RXKCb4G9KlLKXkl129iVO1KST0Df122DKb3Pv1jqZYUZCWWFgDROMAFAADANgDc4hA3COeBw4qTNb6TT+Yr1OWXcyijamZV6f/zQsQtEUBOFADv9kBWNyeryMdv6raVOnLqvxoThNmycxB/V5SAARpY03FdAqYGomjKnZWKYBIBh+0tqhuSkXmnb+ArQExS7fv9fT/6z23ZV//1fktf67lf1VSP9FWAAlYCWjimkDjKmf/zQMREDghKLbQ/siRVbWHIrGAJADpp5hM8CgKFCJtZFO29sqov5nyWzf/5L/e+KLqV9e3+LavoZuXQ73N8W0IRkxEpG8oJMu45TJhqKpgCYBAaciUogYCeQNbaKz14VpPgWZ17NW1d//NCxGYPaE4llEc+ID/RH3f6G2f7tbv+4h9f//7k1YCqiIZP1vVWAjMmLUxYcisYAkASmmmFfgDMoHNrFp0ezcp0vXWtH2L9K26Jr+mLVJ6/Vs+r16NOzAn17mae9Txd/6xrPCaV/xf5//NAxIQOSEokdAc+BEBLImAQgHhsWZ5CesQHDVrQLPWBXbk9ib3U0vyVf6qnbPF/d/6rPHpQWnEel9WqQ3Inhnon1YE/96qt2MC4CQS4KKxgAYAEYBQAnm3YJFB+iIYWVhdaQ3wZlVP/80LEpQ+gRiT05/RA1/90f//X40d/QgRi/r3N1/s8kv8U1fQwrO3z1VVnrRSq7+WM0vkwQULmMADABC0pgBQAeYB2A6HGosXZ0pABi1Cpkr9URCv+muyNR111exa6a6DO9/d/v7GHVXr/80DEwhAQShwq5/RAntQvd+8UXkpxNidyUnN+aewyAk2N+nl1WIoPO7ymV5GCIBbJgAQAKWmMALADjAOAHs4qJnUOiJQMVIUsugW+DMuiLo3r+j7N2/M6p6N376WRMeicubIFWKQ9+P/zQsTcEUj+GAr+hGT0IdIwB6dClrO1GFpHtuekarte5C+GFLQOQHL/3NLxMEfCyDABQAIsyYAUAImAcgQBw9rXGc+TAIpQ2ZbA14EVz2dq9ujUtWnkTRLtoP35/X1VGUe+9l8/CR+gy//zQMTyFSFWEAD+xGQc4QuPvVewV3yx5wSMiBT8ikDbldzTNrGpoWtxSptRD8vWgXsMA4BgCAFmD8J6YEwTJiWiImNcQ0Y2Am5/vZyGNaFIYygphhbA5GC8AoYFoHJMA2hzBwCbWIcp//NCxPgWgVoQIP7EZDmefQ4t/RCoQMFwvPlHFy5up5S3+LaEfdWv9Pkuy69qlOrbQ5Vqsx6EeW0VoEYbFYrFojBIaBgAIYUMK2vJ/jRAcupFzjCCP/AZw/gkMGDgn+A3MAAwDCBXQ+UQ//NAxPoX4Z4QKP7EZK8AI4NmwxmMsRLw2wZgnC2UhcwoIhvjKDgEFxKYyY5o5qTo/E6EENDYmCcHPMiaIsYl0uq/jnk+QQ0QSLhoRdaJkTRFjEul3/y+bmiFSCBfTTNGKiIKgrFj3+//80LE9RpYliQNXhgA+e//7oY/1ExBTUUzLjEwMSAoYmVMQU1FMy4xMDEgKGJldGEgMymqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqr/80DE5yR58nx/m5gAqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqv/zQsSjAAADSAHAAACqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqg==';

function decode(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

/** Raw image bytes, reused when the test adds another picture to the answer. */
export function answerImageBytes(): Uint8Array {
  return decode(IMAGE_BASE64);
}

function createdId(created: CreatedRef | undefined): string {
  if (created === undefined || !('id' in created)) {
    throw new Error('The fixture operation did not return a created node');
  }
  return created.id;
}

/** `.siq` bytes with answer media on the first question. */
export function answerMediaPackageBytes(): Uint8Array {
  const nextId = createIdGenerator();
  const doc = new Doc(createEmptyPackage(nextId, 'Ответ с медиа'), coreRegistry, {
    newId: nextId,
  });
  const meta = { author: 'user' as const };
  const round = createdId(
    doc.apply({ op: 'round.add', params: { name: 'Раунд 1' } }, meta).created,
  );
  const theme = createdId(
    doc.apply({ op: 'theme.add', params: { round: { id: round }, name: 'Прага' } }, meta).created,
  );

  doc.apply(
    {
      op: 'media.add',
      params: { category: 'Images', name: ANSWER_IMAGE, data: decode(IMAGE_BASE64) },
    },
    meta,
  );
  doc.apply(
    {
      op: 'media.add',
      params: { category: 'Audio', name: ANSWER_AUDIO, data: decode(AUDIO_BASE64) },
    },
    meta,
  );

  const question = createdId(
    doc.apply(
      {
        op: 'question.add',
        params: {
          theme: { id: theme },
          price: 300,
          text: 'Какой пражский замок считается крупнейшим в мире по площади?',
          answers: ['Пражский Град'],
        },
      },
      meta,
    ).created,
  );
  doc.apply(
    {
      op: 'question.setContent',
      params: {
        question: { id: question },
        items: [
          { type: 'text', value: 'Какой пражский замок считается крупнейшим в мире по площади?' },
        ],
      },
    },
    meta,
  );
  doc.apply(
    {
      op: 'question.setAnswerContent',
      params: {
        question: { id: question },
        items: [
          { type: 'text', value: 'Пражский Град' },
          { type: 'image', value: ANSWER_IMAGE },
          { type: 'audio', value: ANSWER_AUDIO },
        ],
      },
    },
    meta,
  );

  doc.apply(
    {
      op: 'question.add',
      params: {
        theme: { id: theme },
        price: 400,
        text: EMPTY_QUESTION_TEXT,
        answers: ['Карлов мост'],
      },
    },
    meta,
  );

  return writePackage(doc.pkg);
}
