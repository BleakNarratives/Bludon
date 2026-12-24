/** The old place of a session has work that is nowhere else, so the session did not move. */
export class WorkLeftError extends Error {
  public override readonly name = 'WorkLeftError';
  /** Some of the files. Empty when the work is in commits, or when Udon cannot say it. */
  public readonly files: readonly string[];

  public constructor(files: readonly string[]) {
    super('The sandbox has work that is nowhere else, so the session stays there.');
    this.files = files;
  }
}
