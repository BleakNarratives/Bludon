/** The programs that run in the background of a sandbox: databases and servers. */

/** Outside of the project. A saved state has the logs of its own day, and the next start clears them. */
const LOGS = '$HOME/.local/state/udon/logs';
/** Each program and its children have it, so Udon finds them again after a crash. */
const MARK = 'UDON_PROGRAM';
const START_SECONDS = 120;
const LOG_LINES = 40;

export interface Program {
  readonly name: string;
  readonly run: string;
  /** Ends well when others can use the program. */
  readonly ready: string;
  /** The names of the secrets that it gets. */
  readonly given: readonly string[];
}

/** Tells the agent once what runs already, so that it does not start a second one. */
export function describePrograms(names: readonly string[]): string {
  return `These run in the background: ${names.join(', ')}. The commands are in the recipe, and the logs in ${LOGS}.`;
}

/**
 * Asks the first of a family of programs to end, and it ends its children. A database writes its
 * files then. A program whose parent went without it is the first of its own family.
 */
const STOP = `
  marked() { grep -lz "^${MARK}=$1" /proc/[0-9]*/environ 2> /dev/null | cut -d / -f 3; }
  stop_marked() {
    asked=' '
    for try in $(seq 100); do
      all=$(marked "$1")
      [ -n "$all" ] || return 0
      for id in $all; do
        parent=$(awk '/^PPid:/ { print $2 }' "/proc/$id/status" 2> /dev/null)
        case " $(echo $all) " in *" $parent "*) continue ;; esac
        case "$asked" in *" $id "*) continue ;; esac
        kill "$id" 2> /dev/null
        asked="$asked$id "
      done
      sleep 0.1
    done
    while all=$(marked "$1"); [ -n "$all" ]; do kill -9 $all 2> /dev/null; sleep 0.05; done
  }
`;

export const STOP_PROGRAMS = `${STOP}\nstop_marked ''`;

/**
 * Starts a program when it does not run yet, and waits until it is ready. After a start from saved
 * memory it runs already, and then this only asks. A program from an older recipe ends first.
 */
export function startProgram({ given, name, ready, run }: Program): string {
  const id = new Bun.CryptoHasher('sha256')
    .update(JSON.stringify([run, ready, ...given]))
    .digest('hex');
  return `${STOP}
    is_ready() { timeout 10 bash -c ${quote(ready)} > /dev/null 2>&1 < /dev/null; }
    if is_ready && [ "$(marked ${name}=)" = "$(marked ${name}=${id})" ]; then exit 0; fi
    stop_marked ${name}=
    mkdir -p "${LOGS}" && log="${LOGS}/${name}.log" || exit 1
    ${MARK}=${name}=${id} setsid bash -c ${quote(run)} < /dev/null > "$log" 2>&1 &
    main=$!
    end=$((SECONDS + ${START_SECONDS}))
    reason='It was not ready after ${START_SECONDS} seconds.'
    while [ "$SECONDS" -lt "$end" ]; do
      if is_ready; then exit 0; fi
      # Some programs go to the background by themselves. Their first process ends well.
      if [ -n "$main" ] && ! kill -0 "$main" 2> /dev/null; then
        wait "$main"
        code=$?
        [ "$code" = 0 ] || { reason="It ended with exit code $code."; break; }
        main=
      fi
      sleep 0.1
    done
    stop_marked ${name}=
    tail -n ${LOG_LINES} "$log"
    echo "$reason"
    exit 1
  `;
}

/** A server is ready when it takes connections. */
export function findPort(port: number): string {
  return `exec 3<> /dev/tcp/localhost/${port}`;
}

export function quote(text: string): string {
  return `'${text.replaceAll("'", String.raw`'\''`)}'`;
}
