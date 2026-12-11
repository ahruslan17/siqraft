import {
  coreRegistry,
  createEmptyPackage,
  createIdGenerator,
  Doc,
  writePackage,
  type CreatedRef,
  type Package,
} from '@siqraft/core';

/**
 * Demo package for UI screenshots. It mirrors the D00 mockup: three rounds,
 * five-question themes with prices 100–500, a final round and one image
 * question. The package is assembled through the public core ops and written
 * with `writePackage`, so later UI tickets can reuse it without a binary
 * fixture.
 */

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAABACAIAAABqVuVZAAAU9ElEQVR42u3Ux5LjwJaY4fs4s77rWd+11noIem/Kt/cOpmEapkGy4D0IQ1f0hCHIJxpmSkvNRgqpp0MV8QFbJP44J/9RQM4F5FRETiUkLyN5BTlWoRqS1ZGsgaRNJG0BSRtJOkjcReIecuhDV8j+GtnfILtbZHcHbO+R7QOyeYFsXiLrV9BrZPUGWb1Flu+Q5Xvg6QPy9BFZfEIWn5H5F+grMvuGzL4j0x/IFAEmKDLBkAhHop9ISEAkElBIQCP+L8RngDGLjDnE4xHvN+IK0ABxhogzQuxHxBYBS0IsGTEVxFQRQ4N0RDcQ3UQ0C9FsQHUQ1UUUD1HGiOxDASKFiBQh4gQR/1FAzwX0VERPJTQvo3kFPVahGprV0ayBpk00bQFJG006aNxF4x566ENX6P4a3d+gu1t0dwds79HtA7p5gW5eoutX0Gt09QZdvUWX79Dle+DpA/r0EV18Qhef0fkX6Cs6+4bOvqPTH+gUASYoOsHQCEejn2hIQCQaUGhAo/4v1GeAMYuOOdTjUe836grQAHWGqDNC7UfUFgFLQi0ZNRXUVFFDg3RUN1DdRDUL1WxAdVDVRRUPVcao7EMBKoWoFKHiBL0Ews4F7FTETiUsL2N5BTtWoRqW1bGsgaVNLG0BSRtLOljcxeIeduhDV9j+GtvfYLtbbHcHbO+x7QO2eYFtXmLrV9BrbPUGW73Flu+w5Xvg6QP29BFbfMIWn7H5F+grNvuGzb5j0x/YFAEmKDbBsAjHop9YSEAkFlBYQGP+L8xngDGLjTnM4zHvN+YK0ABzhpgzwuxHzBYBS8IsGTMVzFQxQ4N0TDcw3cQ0C9NsQHUw1cUUD1PGmOxDASaFmBRh4gS7BMLPBfxUxE8lPC/jeQU/VqEantXxrIGnTTxtAUkbTzp43MXjHn7oQ1f4/hrf3+C7W3x3B2zv8e0DvnmBb17i61fQa3z1Bl+9xZfv8OV74OkD/vQRX3zCF5/x+RfoKz77hs++49Mf+BQBJig+wfAIx6OfeEhAJB5QeEDj/i/cZ4Axi4853ONx7zfuCtAAd4a4M8LtR9wWAUvCLRk3FdxUcUODdFw3cN3ENQvXbEB1cNXFFQ9XxrjsQwEuhbgU4eIEvwQizgXiVCROJSIvE3mFOFahGpHViaxBpE0ibQFJm0g6RNwl4h5x6ENXxP6a2N8Qu1tidwds74ntA7F5QWxeEutX0Gti9YZYvSWW74jle+DpA/H0kVh8IhafifkX6Csx+0bMvhPTH8QUASYoMcGICCein0RIQCQRUERAE/4vwmeAMUuMOcLjCe834QrQgHCGhDMi7EfCFgFLIiyZMBXCVAlDg3RCNwjdJDSL0GxAdQjVJRSPUMaE7EMBIYWEFBHihLgEIs8F8lQkTyUyL5N5hTxWoRqZ1cmsQaZNMm0BSZtMOmTcJeMeeehDV+T+mtzfkLtbcncHbO/J7QO5eUFuXpLrV9BrcvWGXL0ll+/I5Xvg6QP59JFcfCIXn8n5F+grOftGzr6T0x/kFAEmKDnByAgno59kSEAkGVBkQJP+L9JngDFLjjnS40nvN+kK0IB0hqQzIu1H0hYBSyItmTQV0lRJQ4N0UjdI3SQ1i9RsQHVI1SUVj1TGpOxDASmFpBSR4oS8BKLOBepUpE4lKi9TeYU6VqEaldWprEGlTSptAUmbSjpU3KXiHnXoQ1fU/pra31C7W2p3B2zvqe0DtXlBbV5S61fQa2r1hlq9pZbvqOV74OkD9fSRWnyiFp+p+RfoKzX7Rs2+U9Mf1BQBJig1wagIp6KfVEhAJBVQVEBT/i/KZ4AxS405yuMp7zflCtCAcoaUM6LsR8oWAUuiLJkyFcpUKUODdEo3KN2kNIvSbEB1KNWlFI9SxpTsQwElhZQUUeKEugSizwX6VKRPJTov03mFPlahGp3V6axBp006bQFJm046dNyl4x596ENX9P6a3t/Qu1t6dwds7+ntA715QW9e0utX0Gt69YZevaWX7+jle+DpA/30kV58ohef6fkX6Cs9+0bPvtPTH/QUASYoPcHoCKejn3RIQCQdUHRA0/4v2meAMUuPOdrjae837QrQgHaGtDOi7UfaFgFLoi2ZNhXaVGlDg3RaN2jdpDWL1mxAdWjVpRWPVsa07EMBLYW0FNHihL4EYs4F5lRkTiUmLzN5hTlWoRqT1ZmswaRNJm0BSZtJOkzcZeIec+hDV8z+mtnfMLtbZncHbO+Z7QOzecFsXjLrV9BrZvWGWb1llu+Y5Xvg6QPz9JFZfGIWn5n5F+grM/vGzL4z0x/MFAEmKDPBmAhnop9MSEAkE1BMQDP+L8ZngDHLjDnG4xnvN+MK0IBxhowzYuxHxhYBS2IsmTEVxlQZQ4N0RjcY3WQ0i9FsQHUY1WUUj1HGjOxDASOFjBQx4oS5BGLPBfZUZE8lNi+zeYU9VqEam9XZrMGmTTZtAUmbTTps3GXjHnvoQ1fs/prd37C7W3Z3B2zv2e0Du3nBbl6y61fQa3b1hl29ZZfv2OV74OkD+/SRXXxiF5/Z+RfoKzv7xs6+s9Mf7BQBJig7wdgIZ6OfbEhAJBtQbECz/i/WZ4Axy4451uNZ7zfrCtCAdYasM2LtR9YWAUtiLZk1FdZUWUODdFY3WN1kNYvVbEB1WNVlFY9VxqzsQwErhawUseKEvQTizgXuVOROJS4vc3mFO1ahGpfVuazBpU0ubQFJm0s6XNzl4h536ENX3P6a299wu1tudwds77ntA7dp/fPfXnLrV9BrbvWGW73llu+45Xvg6QP39JFbfOIWn7n5F+grN/vGzb5z0x/cFAEmKDfBuAjnop9cSEAkF1BcQHP+L85ngDHLjTnO4znvN+cKnHv56IBzhpwz4uxHzhYBS+IsmTMVzlQ5Q4N0Tjc43eQ0i9NsQHU41eUUj1PGnOxDASeFnBRx4oS7BOLPBf5U5E8lPi/zeYU/VqEan9X5rMGnTT5tAUmbTzp83OXjHn/oQ1f8/prf3/C7W353B2zv+e0DDwPx61fQa371hl+95Zfv+OV74OkD//SRX3ziF5/5+RfoKz/7xs++89Mf/BQBJig/wfgI56OffEhAJB9QfEDz/i/eZ4Axy4853uN57zfvCjwMxDtD3hnx9iNvi4Al8ZbMmwpvqryhQTqvG7xu8prFazagOrzq8orHK2Ne9qGAl0Jeinhxwl8CCeeCcCoKp5KQl4W8IhyrUE3I6kLWENKmkLaApC0kHSHuCnFPOPShK2F/LexvhN2tsLsDtvfC9kGAgYT1K+i1sHojrN4Ky3fC8j3w9EF4+igsPgmLz8L8C/RVmH0TZt+F6Q9higATVJhgQoQL0U8hJCBSCCghoAX/l+AzwJgVxpzg8YL3W3AFAQYSnKHgjAT7UbBFwJIESxZMRTBVwdAgXdANQTcFzRI0G1AdQXUFxROUsSD7UCBIoSBFgjgRLoEG58LgVBycSoO8PMgrg2MVqg2y+iBrDNLmIG0BSXuQdAZxdxD3Boc+dDXYXw/2N4Pd7WB3B2zvB9uHAQw0WL+CXg9Wbwart4Plu8HyPfD0YfD0cbD4NFh8Hsy/QF8Hs2+D2ffB9MdgigATdDDBBhE+iH4OQgIiBwE1COiB/2vgM8CYHYy5gccPvN8DVxjAQANnOHBGA/txYIuAJQ0seWAqA1MdGBqkD3RjoJsDzRpoNqA6A9UdKN5AGQ9kHwoGUjiQooE4GVwCDc+F4ak4PJWGeXmYV4bHKlQbZvVh1himzWHaApL2MOkM4+4w7g0PfehquL8e7m+Gu9vh7g7Y3g+3D0MQCPn3f/4/BgINneHQGQ3tx6EtApY0tOShqQxNdWhokD7UjaFuDjVrqNmA6gxVd6h4Q2U8lH0oGErhUIqG4mR4CTQ6F0an4uhUGuXlUV4ZHatQbZTVR1ljlDZHaQtI2qOkM4q7o7g3OvShq9H+erS/Ge1uR7s7YHs/2j6M/lygkTMcOaOR/TiyRcCSRpY8MpWRqY4MDdJHujHSzZFmjTQbUJ2R6o4Ub6SMR7IPBSMpHEnRSJyMLoHEc0E8FcVTSczLYl4Rj1WoJmZ1MWuIaVNMW0DSFpOOGHfFuCce+tCVuL8W9zfi7lbc3QHbe3H7IP65QKIzFJ2RaD+KtghYkmjJoqmIpioaGqSLuiHqpqhZomYDqiOqrqh4ojIWZR8KRCkUpUgUJ+IlkHQuSKeidCpJeVnKK9KxCtWkrC5lDSltSmkLSNpS0pHirhT3pEMfupL219L+RtrdSrs7YHsvbR+kPxdIcoaSM5LsR8kWAUuSLFkyFclUJUODdEk3JN2UNEvSbEB1JNWVFE9SxpLsQ4EkhZIUSeJEugSSzwX5VJRPJTkvy3lFPlahmpzV5awhp005bQFJW046ctyV45586ENX8v5a3t/Iu1t5dwds7+Xtg/znAsnOUHZGsv0o2yJgSbIly6Yim6psaJAu64asm7JmyZoNqI6surLiycpYln0okKVQliJZnMiXQMq5oJyKyqmk5GUlryjHKlRTsrqSNZS0qaQtIGkrSUeJu0rcUw596ErZXyv7G2V3q+zugO29sn1Q/lwgxRkqzkixHxVbBCxJsWTFVBRTVQwN0hXdUHRT0SxFswHVUVRXUTxFGSuyDwWKFCpSpIgT5RJIOxe0U1E7lbS8rOUV7ViFalpW17KGlja1tAUkbS3paHFXi3vaoQ9daftrbX+j7W613R2wvde2D9qfC6Q5Q8253LyP/+N6AWt0GZRLDVPVDA3SNd3QdFPTLE2zAdXRVFdTPE0Za7IPBZoUalKkiRPtEkg/F/RTUT+V9Lys5xX9WIVqelbXs4aeNvW0BSRtPenocVePe/qhD13p+2t9f6PvbvXdHbC917cP+p8LpDtD3Rnp9qNui4Al6dZlny4To4IsgK6Dx9Q1S9dsQHV01dUVT1fGuuxDgS6FuhTp4kS/BDLOBeNUNE4lIy8becU4VqGakdWNrGGkTSNtAUnbSDpG3DXinnHoQ1fG/trY3xi7W2N3B2zvje2D8ecCGc7QcEaG/WjYImBJhiUbpmKYqmFo0CXP5WUammVoNqA6huoaimcoY0P2ocCQQkOKDHFiXAKZ54J5KpqnkpmXzbxiHqtQzczqZtYw06aZtoCkbSYdM+6acc889KErc39t7m/M3a25uwO29+b2wfxzgUxnaDoj0340bRGwJNOSTVMxTfWSBLoMj2HqpqlZpmYDqmOqrql4pjI2ZR8KTCk0pcgUJ+YlkH0u2KeifSrZednOK/axCtXsrG5nDTtt2mkLSNp20rHjrh337EMfurL31/b+xt7d2rs7YHtvbx/sPxfIdoa2M7LtR9sWAUuyLdk2lUsG+38OjG7rhq2btmbZmg2ojq26tuLZytiWfSiwpdCWIluc2JdAzrngnIrOqeTkZSevOMcqVHOyupM1nLTppC0gaTtJx4m7TtxzDn3oytlfO/sbZ3fr7O6A7b2zfXD+XCDHGTrOyLEfHVsELMmxZMdULkPiGBqkO7rh6KajWY5mA6rjqK6jeI4ydmQfChwpdKTIESfOJZB7LrinonsquXnZzSvusQrV3KzuZg03bbppC0jabtJx464b99xDH/rv//rn/9KfCvSfnUdxL1tkaJDu6oarm65muZoNqI6ruq7iucrYlX0ocKXQlSJXnLiXQN654J2K3qnk5WUvr3jHKlTzsrqXNby06aUtIGl7SceLu17c8w596D870H81lwtG9QwN0j3d8HTT0yxPswHV8VTXUzxPGXuyDwWeFHpS5IkT7xLIPxf8U9E/lfy87OcV/1iFan5W97OGnzb9tAUkbT/p+HHXj3v+oQ/9NYF8U/UNDdJ93fB109csX7MB1fFV11c8Xxn7sg8FvhT6UuSLE/8SKDgXglMxOJWCvBzkleBYhWpBVg+yRpA2g7QFJO0g6QRxN4h7waEP/TWBAlMNDA3SA90IdDPQrECzAdUJVDdQvEAZB7IPBYEUBlIUiJPgEig8F8JTMTyVwrwc5pXwWIVqYVYPs0aYNsO0BSTtMOmEcTeMe+GhD/01gUJTDQ0N0kPdCHUz1KxQswHVCVU3VLxQGYeyDwWhFIZSFIqT8BIoOheiUzE6laK8HOWV6FiFalFWj7JGlDajtAUk7SjpRHE3invRoQ/9NYEiU40MDdIj3Yh0M9KsSLMB1YlUN1K8SBlHsg8FkRRGUhSJk+gSaHouTE/F6ak0zcvTvDI9VqHaNKtPs8Y0bU7TFpC0p0lnGnencW966EN/TaCpqU4NDdKnujHVzalmTTUbUJ2p6k4Vb6qMp7IPBVMpnErRVJxML4Fm58LsVJydSrO8PMsrs2MVqs2y+ixrzNLmLG0BSXuWdGZxdxb3Zoc+9NcEmpnqzNAgfaYbM92cadZMswHVmanuTPFmyngm+1Awk8KZFM3EyewSaH4uzE/F+ak0z8vzvDI/VqHaPKvPs8Y8bc7TFpC050lnHnfncW9+6EN/TaC5qc4NDdLnujHXzblmzTUbUJ256s4Vb66M57IPBXMpnEvRXJzML4EW58LiVFycSou8vMgri2MVqi2y+iJrLNLmIm0BSXuRdBZxdxH3Foc+9NcEWpjqwtAgfaEbC91caNZCswHVWajuQvEWyngh+1CwkMKFFC3EyeISaHkuLE/F5am0zMvLvLI8VqHaMqsvs8YybS7TFpC0l0lnGXeXcW956EN/TaClqS4NDdKXurHUzaVmLTUbUJ2l6i4Vb6mMl7IPBUspXErRUpwsL4FW58LqVFydSqu8vMorq2MVqq2y+iprrNLmKm0BSXuVdFZxdxX3Voc+9NcEWpnqytAgfaUbK91cadZKswHVWanuSvFWyngl+1CwksKVFK3EyeoSaH0urE/F9am0zsvrvLI+VqHaOquvs8Y6ba7TFpC010lnHXfXcW996EN/TaC1qa4NDdLXurHWzbVmrTUbUJ216q4Vb62M17IPBWspXEvRWpysL4E258LmVNycSpu8vMkrm2MVqm2y+iZrbNLmJm0BSXuTdDZxdxP3Noc+9NcE2pjqxtAgfaMbG93caNZGswHV2ajuRvE2yngj+1CwkcKNFG3EyUb8x7/+27/+t/0tgf5P/vE50HOg50DPgZ4DPQd6DvQc6DnQc6DnQM+B/qsF+v/Bc6DnQM+BngM9B3oO9BzoOdBzoGfPgZ4D/V/wH2hM/1iS7q8CAAAAAElFTkSuQmCC';
const IMAGE_NAME = 'prague.png';
const UNUSED_NAME = 'zamek.png';
const MISSING_NAME = 'orloj.jpg';

function createdId(created: CreatedRef | undefined): string {
  if (created === undefined || !('id' in created)) {
    throw new Error('The demo package operation did not return a created node');
  }
  return created.id;
}

function decodePng(): Uint8Array {
  return Uint8Array.from(atob(PNG_BASE64), (char) => char.charCodeAt(0));
}

/** The demo image bytes, reused by other e2e fixtures that need real media. */
export function demoImageBytes(): Uint8Array {
  return decodePng();
}

function mediaEntry(name: string): { name: string; size: number; data: () => Uint8Array } {
  const bytes = decodePng();
  return { name, size: bytes.length, data: () => bytes };
}

function withMedia(pkg: Package): Package {
  return {
    ...pkg,
    media: {
      ...pkg.media,
      Images: [mediaEntry(IMAGE_NAME), mediaEntry(UNUSED_NAME)],
    },
  };
}

/** Adds a dangling reference so the media list can show a missing file. */
function withMissingReference(pkg: Package): Package {
  const missingItem = {
    type: 'image',
    value: MISSING_NAME,
    isRef: true,
    placement: 'screen',
    durationMs: 0,
    waitForFinish: true,
  };
  let added = false;

  return {
    ...pkg,
    rounds: pkg.rounds.map((round) => ({
      ...round,
      themes: round.themes.map((theme) => ({
        ...theme,
        questions: theme.questions.map((question) => {
          const hasContent = question.params.some(
            (param) => param.kind === 'content' && param.name === 'question',
          );
          const hasImage = question.params.some(
            (param) =>
              param.kind === 'content' && param.items.some((item) => item.value === IMAGE_NAME),
          );
          if (added || !hasContent || hasImage) {
            return question;
          }
          added = true;
          return {
            ...question,
            params: question.params.map((param) =>
              param.kind === 'content' && param.name === 'question'
                ? { ...param, items: [...param.items, missingItem] }
                : param,
            ),
          };
        }),
      })),
    })),
  };
}

/** `.siq` bytes of the shared demo package. */
export function demoPackageBytes(): Uint8Array {
  return buildDemoPackage(false);
}

/** The demo package plus D07 validation errors and warnings for screenshots. */
export function demoPackageWithIssuesBytes(): Uint8Array {
  return buildDemoPackage(true);
}

function buildDemoPackage(withIssues: boolean): Uint8Array {
  const nextId = createIdGenerator();
  const doc = new Doc(withMedia(createEmptyPackage(nextId, 'Прага и окрестности')), coreRegistry, {
    newId: nextId,
  });
  const meta = { author: 'user' as const };

  const round = (name: string, type?: 'standart' | 'final'): string =>
    createdId(
      doc.apply({ op: 'round.add', params: type === undefined ? { name } : { name, type } }, meta)
        .created,
    );
  const theme = (roundId: string, name: string): string =>
    createdId(
      doc.apply({ op: 'theme.add', params: { round: { id: roundId }, name } }, meta).created,
    );
  const question = (
    themeId: string,
    price: number,
    text: string,
    answers: readonly string[],
    image = false,
  ): string => {
    const id = createdId(
      doc.apply(
        {
          op: 'question.add',
          params: { theme: { id: themeId }, price, text, answers: [...answers] },
        },
        meta,
      ).created,
    );
    if (image) {
      doc.apply(
        {
          op: 'question.setContent',
          params: {
            question: { id },
            items: [
              { type: 'text', value: text },
              { type: 'image', value: IMAGE_NAME },
            ],
          },
        },
        meta,
      );
    }
    return id;
  };

  const roundOne = round('Раунд 1');
  const prague = theme(roundOne, 'Прага');
  question(prague, 100, 'Какой чешский город называют «городом ста шпилей»?', ['Прага']);
  question(prague, 200, 'На какой реке стоит Прага?', ['Влтава']);
  question(prague, 300, 'Как называется главная площадь Праги с астрономическими часами?', [
    'Староместская площадь',
  ]);
  question(prague, 400, 'Сколько пролётов у Карлова моста?', ['16']);
  question(
    prague,
    500,
    'Какой пражский замок считается крупнейшим в мире по площади?',
    ['Пражский град'],
    true,
  );

  const cuisine = theme(roundOne, 'Чешская кухня');
  question(cuisine, 100, 'Какое блюдо из свинины и капусты подают с кнедликами?', [
    'Вепрево колено',
  ]);
  question(cuisine, 200, 'Из чего варят чешский суп «чеснечка»?', ['Из чеснока']);
  question(cuisine, 300, 'Какое чешское пиво варят в Пльзене?', ['Pilsner Urquell']);
  question(cuisine, 400, 'Что такое трдельник?', ['Сладкая спиральная булочка']);
  question(cuisine, 500, 'Какой десерт из яблок и взбитых сливок любят в Чехии?', [
    'Яблочный штрудель',
  ]);

  const cities = theme(roundOne, 'Города Чехии');
  question(cities, 100, 'Какой город известен своими лечебными источниками?', ['Карловы Вары']);
  question(cities, 200, 'В каком городе находится костница из человеческих костей?', [
    'Кутна Гора',
  ]);
  question(cities, 300, 'Какой город называют столицей моравского вина?', ['Микулов']);
  question(cities, 400, 'Где находится знаменитая пивоварня Budvar?', ['Ческе-Будеёвице']);
  question(cities, 500, 'Какой город Чехии стоит на реке Огрже?', ['Лоуни']);
  if (withIssues) {
    doc.apply(
      {
        op: 'media.add',
        params: { category: 'Images', name: 'missing.jpg', data: decodePng() },
      },
      meta,
    );
    const broken = question(cities, 100, 'Какой город Чехии известен пряниками?', ['Пардубице']);
    doc.apply(
      {
        op: 'question.setContent',
        params: {
          question: { id: broken },
          items: [
            { type: 'text', value: 'Какой город Чехии известен пряниками?' },
            { type: 'image', value: 'missing.jpg' },
          ],
        },
      },
      meta,
    );
    doc.apply(
      {
        op: 'media.remove',
        params: { category: 'Images', name: 'missing.jpg', force: true },
      },
      meta,
    );
  }

  const roundTwo = round('Раунд 2');
  const castles = theme(roundTwo, 'Замки и крепости');
  question(castles, 100, 'Какой замок называют «чешским Нойшванштайном»?', ['Глубока-над-Влтавой']);
  question(castles, 200, 'Где находится замок Карлштейн?', ['Под Прагой']);
  question(castles, 300, 'Какой замок внесён в список ЮНЕСКО в Чехии?', ['Литомишль']);
  question(castles, 400, 'Как называется крепость над городом Брно?', ['Шпильберк']);
  question(castles, 500, 'Какой замок построил король Пршемысл Отакар II?', ['Глубока']);

  const language = theme(roundTwo, 'Чешский язык');
  question(language, 100, 'Как по-чешски будет «спасибо»?', ['Děkuji']);
  question(language, 200, 'Что означает чешское слово «pozor»?', ['Внимание']);
  question(language, 300, 'Как по-чешски называется пиво?', ['Pivo']);
  question(language, 400, 'Что значит «dobrý den»?', ['Добрый день']);
  question(language, 500, 'Как переводится «miluji tě»?', ['Я тебя люблю']);

  const music = theme(roundTwo, 'Музыка и кино');
  question(music, 100, 'Кто написал «Славянские танцы»?', ['Антонин Дворжак']);
  question(music, 200, 'Какой чешский композитор написал «Мою родину»?', ['Бедржих Сметана']);
  question(music, 300, 'Какой фильм получил «Оскар» в 1997 году?', ['Коля']);
  question(music, 400, 'Кто исполнил роль Швейка в классическом фильме?', ['Ярослав Гашек']);
  question(music, 500, 'Как называется пражский оперный театр в стиле модерн?', [
    'Государственная опера',
  ]);

  const finalRound = round('Раунд 3', 'final');
  const history = theme(finalRound, 'Финал: история');
  question(history, 0, 'В каком году основан Карлов университет?', ['1348']);
  const culture = theme(finalRound, 'Финал: культура');
  question(culture, 0, 'Кто был первым президентом Чехословакии?', ['Томаш Гарриг Масарик']);
  const finalPrague = theme(finalRound, 'Финал: Прага');
  question(finalPrague, 0, 'Какая улица Праги считается самой узкой?', ['Улица Винарна Чертова']);
  if (withIssues) {
    theme(finalRound, 'Финал: пустая тема');
  }

  return writePackage(withMissingReference(doc.pkg));
}
