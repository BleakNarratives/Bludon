/** A line that skips a test, in the usual test tools. */
const SKIPS =
  /\b(?:describe|it|test)\.(?:skip|todo)\b|\bx(?:describe|it|test)\(|@(?:pytest\.mark|unittest)\.skip|\bt\.Skip(?:Now|f)?\(|#\[ignore|@(?:Disabled|Ignore)\b/u;
/** A line that starts a test. */
const TESTS =
  /^\s*(?:(?:it|test)(?:\.\w+)*(?:\(|`)|(?:async\s+)?def test_|func Test|#\[(?:\w+::)?test\]|@Test\b)/u;
const CHANGED = /^(?<sign>[+-])\s*\d+ (?<text>.*)$/u;

export interface LostTests {
  readonly removed: readonly string[];
  readonly skipped: readonly string[];
}

/** Finds the tests that a change skips or removes. `lines` have a sign and a number. */
export function findLostTests(lines: readonly string[]): LostTests {
  const [added, gone] = (['+', '-'] as const).map((sign) => readSide(lines, sign));
  const old = new Set(gone);
  const now = new Set(added);
  return {
    // A test that only moved, or got another place in the line, is still there.
    removed: [...old].filter((text) => TESTS.test(text) && !isSkippedIn(text, now)),
    skipped: [...now].filter((text) => SKIPS.test(text) && !old.has(text)),
  };
}

function readSide(lines: readonly string[], sign: '-' | '+'): readonly string[] {
  return lines.flatMap((line) => {
    const found = CHANGED.exec(line)?.groups;
    return found?.['sign'] === sign ? [(found['text'] ?? '').trim()] : [];
  });
}

/** The same test is there with the same name, for example with "skip" now. */
function isSkippedIn(text: string, now: ReadonlySet<string>): boolean {
  const name = /["'`](?<name>[^"'`]+)["'`]/u.exec(text)?.groups?.['name'] ?? text;
  return now.values().some((line) => line.includes(name));
}
