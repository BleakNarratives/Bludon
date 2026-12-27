/** The branch of the repository. Nothing when the folder is no repository. */
export async function readBranch(repo: string): Promise<string | undefined> {
  try {
    const git = Bun.spawn(['git', 'branch', '--show-current'], {
      cwd: repo,
      stderr: 'ignore',
      stdin: 'ignore',
      windowsHide: true,
    });
    const output = await git.stdout.text();
    const name = output.trim();
    return name === '' ? undefined : name;
  } catch {
    return undefined;
  }
}
