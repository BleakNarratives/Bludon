export interface CommandRequest {
  readonly command: string;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly signal?: AbortSignal | undefined;
  readonly timeoutSeconds?: number | undefined;
  readonly onOutput: (chunk: Buffer) => void;
  /**
   * Runs before the command starts. The handle can find the command again after a restart,
   * so the caller saves it here. When this throws, the command never starts.
   */
  readonly onReady: (handle: string) => void;
}

export interface Sandbox {
  /** The name in the config. */
  readonly name: string;
  /**
   * Runs a command and gives its exit code.
   * Rejects with the message `aborted` or `timeout:<seconds>`, which Pi shows to the agent.
   */
  readonly run: (request: CommandRequest) => Promise<number>;
  /** Stops a command from an earlier process. Gives false when nothing of it runs any more. */
  readonly stop: (handle: string) => Promise<boolean>;
}
